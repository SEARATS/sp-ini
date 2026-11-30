"""Read named meshes and thumbnail-sized material maps from a local Unity player."""
import base64
from collections import defaultdict
import io
import json
import math
from pathlib import Path
import sys

# UnityPy eagerly imports its audio exporter, which loads FMOD even for meshes.
# This reader only imports the mesh and image exporters.
from types import ModuleType
sys.modules["UnityPy.export.AudioClipConverter"] = ModuleType("UnityPy.export.AudioClipConverter")

import UnityPy
from PIL import Image
from UnityPy.helpers.MeshHelper import MeshHandler


def xyz(vector):
    return [vector.x, vector.y, vector.z]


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
        self.names = defaultdict(list)
        self.paths = defaultdict(set)
        self.textures = {}
        self.prefabs = {}
        for asset in env.objects:
            if asset.type.name == "GameObject":
                self.prefabs[asset.path_id] = asset
            if asset.type.name in ("Mesh", "Material", "Texture2D"):
                self.names[(asset.type.name, (asset.peek_name() or "").casefold())].append(asset)
                if asset.type.name == "Texture2D":
                    self.textures[asset.path_id] = asset
        managers = UnityPy.load(str(data / "globalgamemanagers"))
        for obj in managers.objects:
            if obj.type.name != "ResourceManager":
                continue
            for name, ptr in obj.read().m_Container:
                if ptr.m_FileID and obj.assets_file.externals[ptr.m_FileID - 1].path.lower().endswith("resources.assets"):
                    self.paths[name.casefold()].add(ptr.m_PathID)

    def find(self, kind, name, scope):
        candidates = self.names.get((kind, name.casefold()), [])
        if len(candidates) != 1:
            ids = self.paths.get(scope.strip("/").casefold(), ())
            candidates = [a for a in candidates if a.path_id in ids]
        return candidates[0].read() if len(candidates) == 1 else None

    def prefab_child(self, scope, name):
        for asset_id in self.paths.get(scope.strip("/").casefold(), ()):
            if asset_id not in self.prefabs:
                continue
            root = obj = self.prefabs[asset_id].read()
            for segment in name.split("/"):
                transform = obj.m_Component[0].component.read()
                children = (c.read().m_GameObject.read() for c in transform.m_Children)
                obj = next((c for c in children if c.m_Name == segment), None)
                if obj is None:
                    break
            if obj is None and root.m_Name == name:
                obj = root
            if obj is not None:
                return obj
        return None

    @staticmethod
    def image(texture, size=384):
        image = texture.image.convert("RGBA")
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        encoded = io.BytesIO()
        image.save(encoded, "PNG")
        return {"name": texture.m_Name, "png": base64.b64encode(encoded.getvalue()).decode("ascii")}

    def read(self, query):
        kind, name = query["kind"], query["name"]
        if kind in ("PrefabMesh", "HasPrefabChild"):
            child = self.prefab_child(query["scope"], name)
            if kind == "HasPrefabChild":
                return child is not None
            for component in child.m_Component if child else ():
                if component.component.type.name in ("MeshFilter", "SkinnedMeshRenderer"):
                    ptr = component.component.read().m_Mesh
                    if ptr.m_PathID:
                        return {"obj": "o " + name + "\n" + ptr.read().export()}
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
        item = self.find(kind, name, query.get("scope", ""))
        if item is None:
            return None
        if kind == "Mesh":
            return {"obj": "o " + item.m_Name + "\n" + item.export()}
        if kind == "Texture2D":
            return self.image(item)
        maps = {}
        for slot, value in item.m_SavedProperties.m_TexEnvs:
            if value.m_Texture.m_PathID and len(maps) < 16:
                texture = value.m_Texture.read()
                if value.m_Texture.type.name == "Texture2D":
                    maps[slot] = self.image(texture)
        return {"shader": item.m_Shader.read().m_ParsedForm.m_Name,
                "floats": dict(item.m_SavedProperties.m_Floats), "maps": maps}


def main():
    if sys.argv[1:] == ["--self-test"]:
        from UnityPy.export import MeshExporter, Texture2DConverter
        return
    archive = StockArchive(Path(sys.argv[1]))
    for line in sys.stdin:
        query = json.loads(line)
        try:
            reply = {"id": query["id"], "value": archive.read(query)}
        except Exception as error:
            reply = {"id": query["id"], "error": str(error)}
        print(json.dumps(reply, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
