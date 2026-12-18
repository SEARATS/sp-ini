"""Read named meshes and thumbnail-sized material maps from a local Unity player."""
import base64
import hashlib
from collections import defaultdict
from functools import cached_property
import io
import json
import math
import struct
from queue import Empty, Queue
from threading import Thread
from pathlib import Path
import sys

# UnityPy eagerly imports its audio exporter, which loads FMOD even for meshes.
# This reader only imports the mesh and image exporters.
from types import ModuleType
sys.modules["UnityPy.export.AudioClipConverter"] = ModuleType("UnityPy.export.AudioClipConverter")

import UnityPy
from PIL import Image
from UnityPy.helpers.MeshHelper import MeshHandler


def preview_rgba(texture):
    width, height = texture.m_Width, texture.m_Height
    if not width or not height:
        raise ValueError("Empty texture")
    if texture.m_TextureFormat == 9:  # Unity R16, little-endian on the Windows player
        # Pillow does not support UnityPy's RGB raw decoder for R;16.
        red = Image.frombytes("L", (width, height), bytes(texture.get_image_data()[1:width * height * 2:2]))
        empty = Image.new("L", red.size)
        return Image.merge("RGBA", (red, empty, empty, Image.new("L", red.size, 255))).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    return texture.image.convert("RGBA")


def xyz(vector):
    return [vector.x, vector.y, vector.z]


def mesh_geometry(mesh):
    handler = MeshHandler(mesh)
    handler.process()
    indices = [i for group in handler.get_triangles() for a, b, c in group for i in (c, b, a)]
    if not indices or not handler.m_Vertices:
        return None

    def encode(values, dimensions, mirror=False):
        pack = struct.Struct("<" + "f" * dimensions).pack
        packed = []
        for vector in values:
            coords = [v if math.isfinite(v) else 0 for v in vector[:dimensions]]
            if mirror:
                coords[0] = -coords[0]
            packed.append(pack(*coords))
        return base64.b64encode(b"".join(packed[i] for i in indices)).decode("ascii")

    result = {"positions": encode(handler.m_Vertices, 3, True),
              "uvs": encode(handler.m_UV0, 2) if handler.m_UV0 else
                     base64.b64encode(bytes(len(indices) * 8)).decode("ascii")}
    if handler.m_Normals:
        result["normals"] = encode(handler.m_Normals, 3, True)
    return result


def curve_range(curve):
    # Represent time-varying Unity curves by their mean key values in the preview.
    def mean(keys):
        return sum(key.value for key in keys) / len(keys) if keys else 0
    if curve.minMaxState == 3:
        return [curve.minScalar, curve.scalar]
    if curve.minMaxState in (1, 2):
        high = mean(curve.maxCurve.m_Curve) * curve.scalar
        low = mean(curve.minCurve.m_Curve) * curve.scalar if curve.minMaxState == 2 else high
        return [low, high]
    return [curve.scalar, curve.scalar]


def particle_systems(root):
    systems = []

    def visit(obj, parents, is_root=False):
        components = {c.component.type.name: c.component for c in obj.m_Component}
        transform = components["Transform"].read()
        q = transform.m_LocalRotation
        # Sea Power replaces the root's position and rotation when attaching the prefab.
        chain = parents + [{"position": [0, 0, 0] if is_root else xyz(transform.m_LocalPosition),
                            "rotation": [0, 0, 0, 1] if is_root else [q.x, q.y, q.z, q.w],
                            "scale": xyz(transform.m_LocalScale)}]
        if "ParticleSystem" in components:
            ps = components["ParticleSystem"].read()
            shape, initial, velocity = ps.ShapeModule, ps.InitialModule, ps.VelocityModule
            points = [(0, 0, 0)]
            if shape.enabled and shape.m_Mesh.m_PathID:
                mesh = MeshHandler(shape.m_Mesh.read())
                mesh.process()
                verts = mesh.m_Vertices
                if len(verts):
                    points = verts[::max(1, math.ceil(len(verts)/256))]
            elif shape.enabled and shape.type == 5:  # Box
                points = [(x/2, y/2, z/2) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1)]
            rate = sum(curve_range(ps.EmissionModule.rateOverTime))/2
            if ps.EmissionModule.enabled and rate > 0:
                systems.append({"origins": points, "transforms": chain,
                                "shapePosition": xyz(shape.m_Position) if shape.enabled else [0, 0, 0],
                                "shapeRotation": xyz(shape.m_Rotation) if shape.enabled else [0, 0, 0],
                                "shapeScale": xyz(shape.m_Scale) if shape.enabled else [1, 1, 1],
                                "velocity": [curve_range(getattr(velocity, axis)) for axis in "xyz"] if velocity.enabled else [[0, 0]]*3,
                                "worldVelocity": bool(velocity.inWorldSpace) if velocity.enabled else False,
                                "life": sum(curve_range(initial.startLifetime))/2,
                                "size": sum(curve_range(initial.startSize))/2, "rate": rate})
        for child in transform.m_Children:
            go = child.read().m_GameObject.read()
            if go.m_IsActive:
                visit(go, chain)

    visit(root, [], True)
    return systems


class StockArchive:
    def __init__(self, data):
        env = UnityPy.load(str(data / "resources.assets"))
        self.env = env
        self.names = {}
        self.paths = defaultdict(set)
        self.textures = {}
        self.materials = {}
        self.prefabs = {}
        self.prefab_paths = defaultdict(list)
        self.children = {}
        for asset in env.objects:
            kind = asset.type.name
            if kind == "GameObject":
                self.prefabs[asset.path_id] = asset
            elif kind == "Texture2D":
                self.textures[asset.path_id] = asset
            elif kind == "Material":
                self.materials[asset.path_id] = asset
        managers = UnityPy.load(str(data / "globalgamemanagers"))
        for obj in managers.objects:
            if obj.type.name != "ResourceManager":
                continue
            for name, ptr in obj.read().m_Container:
                if ptr.m_FileID and obj.assets_file.externals[ptr.m_FileID - 1].path.lower().endswith("resources.assets"):
                    self.paths[name.casefold()].add(ptr.m_PathID)
                    if ptr.m_PathID in self.prefabs:
                        self.prefab_paths[ptr.m_PathID].append(name)

    def texture_references(self, material, scope):
        # A serialized name or an embedded texture isn't a Resources.Load path.
        ids = self.paths.get(scope.strip("/").casefold(), ())
        if (any(i in self.prefabs for i in ids) or
                [i for i in ids if i in self.materials] != [material.object_reader.path_id]):
            return None
        if not hasattr(self, "_texture_paths"):
            self._texture_paths = defaultdict(list)
            for path, targets in self.paths.items():
                textures = [i for i in targets if i in self.textures]
                if len(textures) == 1 and not any(i in self.prefabs for i in targets):
                    self._texture_paths[textures[0]].append(path)
        result = {}
        for slot, value in material.m_SavedProperties.m_TexEnvs:
            ptr = value.m_Texture
            if not ptr.m_PathID:
                continue
            paths = self._texture_paths.get(ptr.m_PathID, ())
            if (ptr.m_FileID or len(paths) != 1 or slot in result or
                    (value.m_Scale.x, value.m_Scale.y, value.m_Offset.x, value.m_Offset.y) != (1, 1, 0, 0)):
                return None
            result[slot] = paths[0]
        return result if "_MainTex" in result else None

    @cached_property
    def scope_roots(self):
        result = defaultdict(list)
        for root, scopes in self.prefab_paths.items():
            for scope in scopes:
                result[scope.casefold()].append(root)
        return result

    def roots_for(self, scope):
        # Match inventory order when multiple prefabs publish the same resource.
        return reversed(self.scope_roots.get(scope.strip("/").casefold(), ()))

    @staticmethod
    def transform(obj):
        return next(c.component.read() for c in obj.read().m_Component
                    if c.component.type.name in ("Transform", "RectTransform"))

    def child(self, obj, name):
        if obj.path_id not in self.children:
            kids = {}
            for tr in self.transform(obj).m_Children:
                child = tr.read().m_GameObject
                kids.setdefault(child.read().m_Name, self.prefabs[child.m_PathID])
            self.children[obj.path_id] = kids
        return self.children[obj.path_id].get(name)

    def mesh_object(self, scope, name):
        fallback = None
        for pid in self.roots_for(scope):
            root = self.prefabs.get(pid)
            if root is None:
                continue
            obj = root
            for part in name.split("/"):
                obj = self.child(obj, part)
                if obj is None:
                    break
            if obj is None and root.peek_name() == name:
                obj = root
            if obj is not None:
                if len(self.scope_roots[scope.strip("/").casefold()]) == 1 or self.drawable(obj.read()):
                    return obj
                if fallback is None:
                    fallback = obj
        return fallback

    @staticmethod
    def drawable(go):
        return any(c.component.type.name in ("MeshFilter", "SkinnedMeshRenderer")
                   and c.component.read().m_Mesh.m_PathID for c in go.m_Component)

    # Scoped previews walk prefab IDs directly. Only a reverse lookup needs
    # to read the serialized name of every object in the archive.
    @cached_property
    def object_names(self):
        names = defaultdict(list)
        for obj in self.prefabs.values():
            names[obj.peek_name()].append(obj)
        return names

    def reuse_metadata(self, scope, names):
        """Return comparison keys only. A topology match alone is advisory."""
        result = {}
        for name in names:
            obj = self.mesh_object(scope, name)
            if not obj:
                continue
            # Include non-drawable matches to prevent falling through to
            # another root when the primary prefab shadows a name.
            result[name] = None
            go = obj.read()
            parts = {c.component.type.name: c.component for c in go.m_Component}
            if "MeshFilter" not in parts or "MeshRenderer" not in parts:
                continue
            link = parts["MeshFilter"].read().m_Mesh
            if not link.m_PathID or link.m_FileID:
                continue
            mesh = link.read()
            count = sum(s.indexCount for s in mesh.m_SubMeshes)
            if not count or any(s.topology != 0 for s in mesh.m_SubMeshes):
                continue
            signature = hashlib.sha256(bytes(mesh.m_IndexBuffer))
            signature.update(repr(sorted(round(d, 4) for d in xyz(mesh.m_LocalAABB.m_Extent))).encode())
            topology = signature.hexdigest()
            info = result[name] = dict(topology=topology, triangles=count // 3)
            tr = self.transform(obj)
            if (tr.m_Children or not go.m_IsActive or len(go.m_Component) != 3
                    or "/" in name or self.mesh_object(scope, name + "_d")
                    or self.mesh_object(scope + "_d", name + "_d")):
                continue
            parent = tr.m_Father
            if not parent.m_PathID:
                continue
            siblings = (self.prefabs[c.read().m_GameObject.m_PathID].peek_name()
                        for c in parent.read().m_Children)
            if any(s.lower().startswith((name.lower() + "_lod", name.lower() + "_d_lod")) for s in siblings):
                continue
            # Exclude only the serialized mesh name. This retains all vertex
            # streams, submesh ranges, indices, bounds and streamed data IDs.
            raw = mesh.object_reader.get_raw_data()
            length, = struct.unpack_from("<I", raw)
            if raw[4:4+length] != mesh.m_Name.encode("utf-8"):
                continue
            digest = hashlib.sha256(raw[4+((length+3) & ~3):])
            renderer = parts["MeshRenderer"].read()
            if not renderer.m_Enabled:
                continue
            digest.update(repr([(m.m_FileID, m.m_PathID) for m in renderer.m_Materials]).encode())
            q = tr.m_LocalRotation
            digest.update(repr((go.m_Layer, xyz(tr.m_LocalScale), q.x, q.y, q.z, q.w,
                                renderer.m_CastShadows, renderer.m_ReceiveShadows)).encode())
            info["exact"] = digest.hexdigest()
        return result

    def mesh_owners(self, name):
        parts = name.split("/")
        owners = set()
        for obj in self.object_names.get(parts[-1], ()):
            if len(parts) == 1:
                owners.update(self.prefab_paths.get(obj.path_id, ()))
            for _ in parts:
                parent = self.transform(obj).m_Father
                if not parent.m_PathID:
                    break
                obj = self.prefabs[parent.read().m_GameObject.m_PathID]
            else:
                owners.update(path for path in self.prefab_paths.get(obj.path_id, ())
                              if self.mesh_object(path, name) is not None)
        return sorted(owners)

    def mesh_inventory(self, with_sizes, offset=None):
        """Read local bounds for all meshes and sample low-poly geometry once per asset."""
        result = {}
        sizes = {}
        samples = {}
        measurements = {}
        roots = self.prefab_paths.items()
        if offset is not None:
            if offset < 0 or offset > len(roots):
                raise ValueError("Invalid inventory offset")
            # Pages are independently readable after a restart or partial eviction.
            if not hasattr(self, "_inventory_roots"):
                # The game can publish several prefabs under the same scope.
                # Keep these together in archive order so the last drawable
                # prefab wins exactly as it does in a single whole-file scan.
                owners = defaultdict(set)
                for root, scopes in roots:
                    for scope in scopes:
                        owners[scope].add(root)
                shared = {root for ids in owners.values() if len(ids)>1 for root in ids}
                self._inventory_roots = sorted(roots, key=lambda item: item[0] not in shared)
                self._shared_count = len(shared)
            end = min(max(offset + 192, self._shared_count), len(roots))
            roots = self._inventory_roots[offset:end]
        for root_id, scopes in roots:
            paths = {}
            simple = {}
            shapes = {}
            pending = [(self.prefabs[root_id], "")]
            visited = set()
            while pending:
                obj, prefix = pending.pop()
                if obj.path_id in visited:
                    continue
                visited.add(obj.path_id)
                if len(visited) % 32 == 0:
                    yield
                go = obj.read()
                for component in go.m_Component:
                    ptr = component.component
                    if ptr.type.name in ("MeshFilter", "SkinnedMeshRenderer") and ptr.read().m_Mesh.m_PathID:
                        mesh = ptr.read().m_Mesh
                        key = (mesh.m_FileID, mesh.m_PathID)
                        if key not in samples:
                            sample = None
                            try:
                                data = mesh.read()
                                dims = [2 * abs(v) for v in xyz(data.m_LocalAABB.m_Extent)]
                                count = sum(s.indexCount for s in data.m_SubMeshes)
                                identity = hashlib.blake2b(digest_size=12)
                                identity.update(data.m_Name.encode("utf8"))
                                identity.update(struct.pack("<3f", *dims))
                                identity.update(bytes(data.m_IndexBuffer))
                                measurements[key] = [str(mesh.m_FileID)+"/"+str(mesh.m_PathID), dims,
                                                     count // 3 if all(s.topology == 0 for s in data.m_SubMeshes) else 0,
                                                     identity.hexdigest()]
                                if with_sizes:
                                    sizes[key] = 2 * max(xyz(data.m_LocalAABB.m_Extent))
                                if 0 < count <= 96 and all(s.topology == 0 for s in data.m_SubMeshes):
                                    sample = True
                                    geometry = mesh_geometry(data)
                                    if geometry:
                                        sample = geometry["positions"]
                            except (AttributeError, ValueError, KeyError, IndexError, TypeError, struct.error):
                                pass
                            samples[key] = sample
                        if samples[key]:
                            simple[prefix or go.m_Name] = samples[key]
                        if key in measurements:
                            shapes[prefix or go.m_Name] = measurements[key]
                        paths.setdefault(prefix or go.m_Name, sizes.get(key))
                        break
                transform = next((c.component for c in go.m_Component if c.component.type.name in ("Transform", "RectTransform")), None)
                for link in transform.read().m_Children if transform else ():
                    child = self.prefabs.get(link.read().m_GameObject.m_PathID)
                    if child:
                        pending.append((child, (prefix + "/" if prefix else "") + (child.peek_name() or "")))
            yield
            if paths:
                for scope in scopes:
                    result[scope] = {"root": self.prefabs[root_id].peek_name(), "sizes": paths, "simple": simple, "shapes": shapes}
        if offset is not None:
            return {"models": result, "total": len(self.prefab_paths),
                    "next": end if end < len(self.prefab_paths) else None}
        return result

    def find(self, kind, name, scope):
        ids = self.paths.get(scope.strip("/").casefold(), ())
        # Resource filenames survive renames of the serialized Unity object.
        # A prefab path can also list embedded assets, which aren't standalone resources.
        if kind in ("Material", "Texture2D") and not any(i in self.prefabs for i in ids):
            assets = self.materials if kind == "Material" else self.textures
            scoped = [assets[i] for i in ids if i in assets]
            if len(scoped) == 1:
                return scoped[0].read()
        if kind not in self.names:
            names = defaultdict(list)
            assets = {"Material": self.materials, "Texture2D": self.textures}.get(kind)
            if assets is None:
                return None
            for asset in assets.values():
                names[(asset.peek_name() or "").casefold()].append(asset)
            self.names[kind] = names
        candidates = self.names[kind].get(name.casefold(), [])
        if len(candidates) != 1:
            candidates = [a for a in candidates if a.path_id in ids]
        return candidates[0].read() if len(candidates) == 1 else None

    @staticmethod
    def image(texture, size=384):
        image = preview_rgba(texture)
        if size:
            image.thumbnail((size, size), Image.Resampling.LANCZOS)
        encoded = io.BytesIO()
        image.save(encoded, "PNG")
        return {"name": texture.m_Name, "png": base64.b64encode(encoded.getvalue()).decode("ascii")}

    def read(self, query):
        kind, name = query["kind"], query["name"]
        if kind == "MeshReuse":
            return self.reuse_metadata(query["scope"], json.loads(name))
        if kind == "MeshHierarchy":
            nodes = []
            for pid in self.roots_for(query["scope"]):
                nodes = []
                root = self.prefabs.get(pid)
                if not root:
                    continue
                pending = [(root, "", -1)]
                while pending:
                    obj, path, parent = pending.pop()
                    go = obj.read()
                    tr = self.transform(obj)
                    q = tr.m_LocalRotation
                    idx = len(nodes)
                    drawable = self.drawable(go)
                    nodes.append(dict(path=path, name=go.m_Name, parent=parent, drawable=drawable,
                                      position=xyz(tr.m_LocalPosition), scale=xyz(tr.m_LocalScale),
                                      quaternion=[q.x, q.y, q.z, q.w]))
                    for link in reversed(tr.m_Children):
                        child = self.prefabs.get(link.read().m_GameObject.m_PathID)
                        if child:
                            pending.append((child, (path + "/" if path else "") + child.peek_name(), idx))
                if any(node["drawable"] for node in nodes):
                    break
            return nodes
        if kind == "MeshSurface":
            obj = self.mesh_object(query["scope"], name)
            if obj is None:
                return None
            components = {c.component.type.name: c.component for c in obj.read().m_Component}
            renderer = components.get("MeshRenderer") or components.get("SkinnedMeshRenderer")
            if not renderer:
                return None
            images = []
            shaders = []
            for binding in renderer.read().m_Materials:
                image = None
                settings = None
                if binding.m_PathID:
                    material = binding.read()
                    slots = dict(material.m_SavedProperties.m_TexEnvs)
                    shader = material.m_Shader.read().m_ParsedForm.m_Name
                    settings = {"shader": shader, "floats": dict(material.m_SavedProperties.m_Floats)}
                    terrain_decal = shader == "Nils/Terrain/Terrain Decal"
                    for key in (("_Texture1",) if terrain_decal else ()) + ("_BaseMap", "_BaseColorMap", "_MainTex"):
                        slot = slots.get(key)
                        if slot and slot.m_Texture.m_PathID and slot.m_Texture.type.name == "Texture2D":
                            image = self.image(slot.m_Texture.read())
                            break
                images.append(image)
                shaders.append(settings)
            if not any(images):
                return None
            counts = []
            if len(images) > 1:
                source = components.get("MeshFilter") or renderer
                handler = MeshHandler(source.read().m_Mesh.read())
                handler.process()
                counts = [len(tris) * 3 for tris in handler.get_triangles()]
            return {"images": images, "counts": counts, "shaders": shaders}
        if kind == "MeshOwners":
            return self.mesh_owners(name)
        if kind in ("Mesh", "MeshGeometry", "MeshExists"):
            obj = self.mesh_object(query["scope"], name)
            if kind == "MeshExists":
                return obj is not None
            if obj is not None:
                for c in obj.read().m_Component:
                    if c.component.type.name in ("MeshFilter", "SkinnedMeshRenderer"):
                        mesh = c.component.read().m_Mesh
                        if mesh.m_PathID:
                            if kind == "MeshGeometry":
                                return mesh_geometry(mesh.read())
                            return {"obj": "o " + name + "\n" + mesh.read().export()}
            return None
        if kind == "ParticlePrefab":
            for asset_id in self.paths.get(query["scope"].strip("/").casefold(), ()):
                if asset_id in self.prefabs:
                    return particle_systems(self.prefabs[asset_id].read())
            return None
        if kind == "ResourceTexture":
            ids = self.paths.get(query["scope"].strip("/").casefold(), ())
            for asset_id in ids:
                if asset_id in self.textures:
                    return self.image(self.textures[asset_id].read(), 1024)
            return None
        item = self.find("Material" if kind == "MaterialDiffuse" else kind, name, query.get("scope", ""))
        if item is None:
            return None
        if kind == "Texture2D":
            return self.image(item, 384)
        shader = item.m_Shader.read().m_ParsedForm.m_Name
        color_slots = {"_MainTex", "_BaseMap", "_BaseColorMap"}
        if shader == "Nils/Terrain/Terrain Decal":
            color_slots.add("_Texture1")
        maps = {}
        for slot, value in item.m_SavedProperties.m_TexEnvs:
            if kind == "MaterialDiffuse" and slot not in color_slots:
                continue
            if value.m_Texture.m_PathID and len(maps) < 16:
                texture = value.m_Texture.read()
                if value.m_Texture.type.name == "Texture2D":
                    maps[slot] = self.image(texture, 1024 if slot in color_slots else 384)
        result = {"shader": shader, "floats": dict(item.m_SavedProperties.m_Floats), "maps": maps}
        if kind == "MaterialDiffuse":
            refs = self.texture_references(item, query.get("scope", ""))
            if refs:
                result["references"] = refs
        return result


def main():
    if sys.argv[1:] == ["--self-test"]:
        from UnityPy.export import MeshExporter, Texture2DConverter
        return
    archive = StockArchive(Path(sys.argv[1]))
    # UnityPy objects stay on one thread. Only stdin is read concurrently, so opening
    # an entity can interrupt a library scan between batches without racing the archive.
    requests = Queue()

    def read_requests():
        try:
            for line in sys.stdin:
                requests.put(json.loads(line))
        finally:
            requests.put(None)

    def reply(ticket, **fields):
        print(json.dumps({"id": ticket, **fields}, separators=(",", ":")), flush=True)

    Thread(target=read_requests, daemon=True).start()
    scans = []
    eof = False
    while not eof or scans:
        try:
            query = requests.get(block=not scans)
        except Empty:
            ticket, scan = scans[0]
            try:
                next(scan)
            except StopIteration as result:
                scans.pop(0)
                reply(ticket, value=result.value)
            except Exception as error:
                scans.pop(0)
                reply(ticket, error=str(error))
            continue
        if query is None:
            eof = True
        elif query["kind"] == "MeshInventory":
            scans.append((query["id"], archive.mesh_inventory(query["name"] == "*")))
        elif query["kind"] == "MeshInventoryPage":
            scans.append((query["id"], archive.mesh_inventory(True, int(query["name"]))))
        else:
            try:
                reply(query["id"], value=archive.read(query))
            except Exception as error:
                reply(query["id"], error=str(error))


if __name__ == "__main__":
    main()
