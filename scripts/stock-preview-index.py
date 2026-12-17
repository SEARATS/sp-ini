"""Build preview fingerprints for a local Sea Power install. Never write source assets."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "reader"))
from stock_reader import StockArchive, mesh_geometry, preview_rgba, Image

# The same encoder used by the extension. Feed it only tiny thumbnails in memory.
codec = """
import {encode} from 'blurhash';
import {createInterface} from 'node:readline';
for await (const row of createInterface({input:process.stdin})) {
  console.log(encode(Buffer.from(row,'base64'),16,16,4,3));
}
"""


def generate(data, output):
    archive = StockArchive(data)
    result = {"sizes": [(data / f).stat().st_size for f in
                        ["resources.assets", "resources.assets.resS", "globalgamemanagers"]],
              "meshes": {}, "textures": {}, "materials": {}}
    fingerprints = {}
    print(len(archive.scope_roots), "models,", len(archive.textures), "textures", flush=True)
    for count, scope in enumerate(sorted(archive.scope_roots)):
        for node in archive.read(dict(kind="MeshHierarchy", name="*", scope=scope)):
            if not node["drawable"]:
                continue
            name = node["path"] or node["name"]
            obj = archive.mesh_object(scope, name)
            if not obj:
                continue
            source = next((c.component for c in obj.read().m_Component
                           if c.component.type.name in ("MeshFilter", "SkinnedMeshRenderer")), None)
            if not source:
                continue
            mesh = source.read().m_Mesh
            if not mesh.m_PathID or mesh.m_FileID:
                continue
            if mesh.m_PathID not in fingerprints:
                geo = mesh_geometry(mesh.read())
                if not geo:
                    continue
                value = "|".join(geo.get(k, "") for k in ("positions", "uvs", "normals"))
                fingerprints[mesh.m_PathID] = hashlib.sha256(("geometry|" + value).encode()).hexdigest()
            result["meshes"].setdefault(scope, {})[name] = fingerprints[mesh.m_PathID]
        if count % 500 == 0:
            print(count, "models,", len(fingerprints), "unique mesh objects", flush=True)
    print("Indexing textures", flush=True)
    materials = {}
    terrain_shaders = {}
    paths = {}
    for scope, ids in sorted(archive.paths.items()):
        if any(i in archive.prefabs for i in ids):
            continue
        textures = [i for i in ids if i in archive.textures]
        if len(textures) == 1:
            paths.setdefault(textures[0], []).append(scope)
        mats = [i for i in ids if i in archive.materials]
        if len(mats) == 1:
            mat = archive.materials[mats[0]].read()
            slots = dict(mat.m_SavedProperties.m_TexEnvs)
            shader = mat.m_Shader
            if not shader.m_PathID or shader.m_FileID:
                continue
            if shader.m_PathID not in terrain_shaders:
                terrain_shaders[shader.m_PathID] = shader.read().m_ParsedForm.m_Name == "Nils/Terrain/Terrain Decal"
            terrain = terrain_shaders[shader.m_PathID]
            for slot in (("_Texture1",) if terrain else ()) + ("_MainTex", "_BaseMap", "_BaseColorMap"):
                ref = slots.get(slot)
                if ref and ref.m_Texture.m_PathID in archive.textures and not ref.m_Texture.m_FileID:
                    materials.setdefault(ref.m_Texture.m_PathID, []).append(scope)
                    break
    with subprocess.Popen(["node", "--input-type=module", "-e", codec], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, text=True) as encoder:
        for count, pid in enumerate(sorted(paths.keys() | materials.keys())):
            if count % 250 == 0:
                print(count, "of", len(paths.keys() | materials.keys()), "textures", flush=True)
            texture = archive.textures[pid].read()
            if not texture.m_Width or not texture.m_Height:
                continue
            try:
                source = preview_rgba(texture)
            except (ValueError, NotImplementedError, KeyError, TypeError) as exc:
                print(f"Texture {pid} not previewable: {exc}", flush=True)
                continue
            image = source.copy()
            image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            thumb = image.resize((16, 16), Image.Resampling.BOX)
            print(base64.b64encode(thumb.tobytes()).decode(), file=encoder.stdin, flush=True)
            blur = encoder.stdout.readline().strip()
            if not blur:
                raise RuntimeError("BlurHash encoder failed")
            for scope in materials.get(pid, ()):
                result["materials"][scope] = blur
            if pid not in paths:
                continue
            for size in (1024, 384):
                if size == 384:
                    image = source
                    image.thumbnail((size, size), Image.Resampling.LANCZOS)
                key = f"rgba|{image.width}|{image.height}|".encode()
                digest = hashlib.sha256(key + image.tobytes()).hexdigest()
                for scope in paths.get(pid, ()):
                    result["textures"].setdefault(scope, [texture.m_Name, blur]).append(digest)
        encoder.stdin.close()
    import gzip
    temp = output.with_suffix(".tmp")
    temp.write_bytes(gzip.compress(json.dumps(result, separators=(",", ":"), sort_keys=True).encode(), mtime=0))
    temp.replace(output)
    print("Finished", len(result["meshes"]), len(result["textures"]), len(result["materials"]))


if __name__ == "__main__":
    output = Path("dist/stock-preview-index.json.gz")
    output.parent.mkdir(exist_ok=True)
    generate(Path(sys.argv[1]), output)
