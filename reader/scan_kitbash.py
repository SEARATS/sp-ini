"""Bake geometry stacks and recognized stock subassemblies: python reader/scan_kitbash.py GAME_DATA."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
import math
from pathlib import Path
import struct

if __package__:
    from .stock_reader import MeshHandler, StockArchive
else:
    from stock_reader import MeshHandler, StockArchive


def triangle_signature(mesh, rotated=False):
    """Compare triangle multisets independent of face order, vertex indices and pivot."""
    handler = MeshHandler(mesh)
    handler.process()
    vertices = handler.m_Vertices
    if rotated:
        vertices = local_frame(vertices)
        if not vertices:
            return None
    low = [min(p[i] for p in vertices) for i in range(3)]
    span = max(max(p[i] for p in vertices) - low[i] for i in range(3))
    if not span:
        return None
    # Snap each axis to 1/128 of the longest dimension. Absolute size is checked separately.
    if rotated:
        points = [struct.pack("<3H", *(round(4096 * (p[i] - low[i]) / span) for i in range(3))) for p in vertices]
    else:
        points = [bytes(round(128 * (p[i] - low[i]) / span) for i in range(3)) for p in vertices]
    faces = sorted(b"".join(sorted((points[a], points[b], points[c])))
                   for group in handler.get_triangles() for a, b, c in group)
    if not faces:
        return None
    digest = sha256(b"".join(faces)).hexdigest()
    return (digest, span) if rotated else digest


def local_frame(points):
    """A right-handed frame from two well-separated directions. Never reflect the mesh."""
    if not points:
        return []
    def dot(a,b):
        return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
    def cross(a,b):
        return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
    def axis(vectors):
        limit = max(dot(p,p) for p in vectors)*.81
        if not limit:
            return None
        v = next(p for p in vectors if dot(p,p)>=limit)
        length = math.sqrt(dot(v,v))
        return tuple(n/length for n in v)
    x,y,z = points[0]
    offsets = [(a-x,b-y,c-z) for a,b,c in points]
    u = axis(offsets)
    w = u and axis([cross(u,p) for p in offsets])
    if not w:
        return []
    v = cross(w,u)
    return [(dot(p,u),dot(p,v),dot(p,w)) for p in offsets]


def close_size(a, b):
    return all(abs(x-y) <= .01 * max(x, y) for x, y in zip(a, b))


def placed_vertex(point, node):
    x, y, z = (v*s for v, s in zip(point, node["scale"]))
    a, b, c, w = node["quaternion"]
    tx, ty, tz = 2*(b*z-c*y), 2*(c*x-a*z), 2*(a*y-b*x)
    px, py, pz = node["position"]
    return (px+x+w*tx+b*tz-c*ty, py+y+w*ty+c*tx-a*tz, pz+z+w*tz+a*ty-b*tx)


def assembly_signature(archive, scope, members):
    nodes = archive.read({"kind":"MeshHierarchy","scope":scope,"name":"*"})
    paths = {node["path"]:i for i,node in enumerate(nodes)}
    groups = []
    for member in members:
        name = member["mesh"]
        obj = archive.mesh_object(scope,name)
        if obj is None or name not in paths:
            return None
        go = obj.read()
        ptr = next((c.component.read().m_Mesh for c in go.m_Component
                    if c.component.type.name in ("MeshFilter","SkinnedMeshRenderer")),None)
        if not ptr:
            return None
        handler = MeshHandler(ptr.read())
        handler.process()
        points = handler.m_Vertices
        idx = paths[name]
        while idx >= 0:
            points = [placed_vertex(p,nodes[idx]) for p in points]
            idx = nodes[idx]["parent"]
        groups.append((member["label"],points,handler.get_triangles()))
    low = [min(p[i] for _,points,_ in groups for p in points) for i in range(3)]
    dims = [max(p[i] for _,points,_ in groups for p in points)-low[i] for i in range(3)]
    span = max(dims)
    if span <= 0:
        return None
    digest = sha256()
    for label,points,submeshes in groups:
        vertices = [bytes(round(128*(p[i]-low[i])/span) for i in range(3)) for p in points]
        faces = sorted(b"".join(sorted(vertices[k] for k in tri)) for tris in submeshes for tri in tris)
        digest.update(label.encode()+b"\\0"+sha256(b"".join(faces)).digest())
    return digest.hexdigest(),dims


def index_assemblies(archive, assemblies):
    crane = "scenery/ammo_storage_temporary/ammo_storage_temporary"
    for scope in (crane,crane+"_pier setup"):
        assemblies[scope] = [{"name":"Pier crane","members":[
            {"mesh":"ammo_storage_temporary_cranes","label":"Crane"},
            {"mesh":"ammo_storage_temporary_trans","label":"Railing"}]}]
    families = defaultdict(list)
    for scope, records in sorted(assemblies.items()):
        for assembly in records:
            result = assembly_signature(archive,scope,assembly["members"])
            if result:
                key,dims = result
                sizes = families[key]
                index = next((i for i,other in enumerate(sizes) if close_size(dims,other)),len(sizes))
                if index == len(sizes):
                    sizes.append(dims)
                assembly["stack"] = key[:24]+"-"+str(index)


def scan(directory):
    archive = StockArchive(directory)
    steps = archive.mesh_inventory(False)
    while True:
        try:
            next(steps)
        except StopIteration as done:
            inventory = done.value
            break
    objects = {obj.path_id: obj for obj in archive.env.objects if obj.type.name == "Mesh"}
    buckets = defaultdict(dict)
    for model in inventory.values():
        for asset, dims, triangles, key in model["shapes"].values():
            file_id, path_id = map(int, asset.split("/"))
            if file_id == 0 and triangles and path_id in objects:
                buckets[triangles][path_id] = (max(dims), dims, key)
    groups = []
    for bucket in buckets.values():
        ordered = sorted(bucket, key=lambda pid: bucket[pid][0])
        candidates = set()
        for i, pid in enumerate(ordered):
            length, dims, _ = bucket[pid]
            for j in range(i+1, len(ordered)):
                other = ordered[j]
                size, other_dims, _ = bucket[other]
                if size-length > .01*size:
                    break
                if close_size(dims, other_dims):
                    candidates.update((pid, other))
        matching = defaultdict(list)
        for pid in sorted(candidates):
            signature = triangle_signature(objects[pid].read())
            if not signature:
                continue
            _, dims, key = bucket[pid]
            families = matching[signature]
            for reference, keys in families:
                if close_size(reference, dims):
                    keys.add(key)
                    break
            else:
                families.append((dims, {key}))
        families = [sorted(keys) for rows in matching.values() for _, keys in rows if len(keys)>1]
        # Axis-aligned bounds change when the same model is baked at a different
        # angle. Compare one representative per original family in a local frame.
        if len(bucket)<2:
            continue
        previous = {key:row for row in families for key in row}
        rotated = defaultdict(list)
        seen = set()
        for pid in sorted(bucket):
            key = bucket[pid][2]
            family = previous.get(key,[key])
            if family[0] in seen:
                continue
            seen.add(family[0])
            result = triangle_signature(objects[pid].read(),rotated=True)
            if not result:
                continue
            signature,span = result
            for length,keys in rotated[signature]:
                if abs(length-span)<=.001*length:
                    if len(keys)==1:
                        families.append(keys)
                    if len(family)>1:
                        families.remove(family)
                    keys.extend(family)
                    break
            else:
                rotated[signature].append((span,family))
        groups.extend(families)
    groups = sorted(sorted(set(keys)) for keys in groups)
    # Only pair matching siblings with a shared component stem, inside the same prefab.
    assemblies = {}
    for scope, model in sorted(inventory.items()):
        names = {n.lower(): n for n in model["shapes"]}
        pairs = []
        for name in sorted(names):
            if name.endswith("_ciws_mount") and name[:-5]+"gun" in names:
                pairs.append({"name":"CIWS", "members":[
                    {"mesh":names[name],"label":"Mount"},{"mesh":names[name[:-5]+"gun"],"label":"Gun"}]})
        if pairs:
            assemblies[scope.lower()] = pairs
    index_assemblies(archive,assemblies)
    return {"groups":groups,"assemblies":assemblies}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game_data", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1]/"src"/"kitbash-stock-index.json")
    args = parser.parse_args()
    result = scan(args.game_data)
    temporary = args.output.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, separators=(",", ":"))+"\n", encoding="utf8")
    temporary.replace(args.output)
    print(f"{len(result['groups'])} mesh stacks, {len(result['assemblies'])} resources with inferred subassemblies.")
