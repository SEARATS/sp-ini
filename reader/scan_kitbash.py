"""Bake geometry stacks and recognized stock subassemblies: python reader/scan_kitbash.py GAME_DATA."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import struct

from stock_reader import MeshHandler, StockArchive


def triangle_signature(mesh):
    """Compare triangle multisets independent of face order, vertex indices and pivot."""
    handler = MeshHandler(mesh)
    handler.process()
    vertices = handler.m_Vertices
    low = [min(p[i] for p in vertices) for i in range(3)]
    span = max(max(p[i] for p in vertices) - low[i] for i in range(3))
    if not span:
        return None
    # Snap each axis to 1/128 of the longest dimension. Absolute size is checked separately.
    points = [bytes(round(128 * (p[i] - low[i]) / span) for i in range(3)) for p in vertices]
    faces = sorted(b"".join(sorted((points[a], points[b], points[c])))
                   for group in handler.get_triangles() for a, b, c in group)
    return sha256(b"".join(faces)).hexdigest() if faces else None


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
        groups.extend(sorted(keys) for families in matching.values() for _, keys in families if len(keys)>1)
    groups.sort()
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
