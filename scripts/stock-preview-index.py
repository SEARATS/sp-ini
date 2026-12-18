"""Build preview fingerprints for a local Sea Power install. Never write source assets."""
from collections import Counter
import base64
import gzip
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
  console.log(encode(Buffer.from(row,"base64"),16,16,9,9));
}
"""


def texture_bindings(archive):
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
    return paths, materials


mesh_codec = """
import codec from './scripts/mesh-hint.ts';
const {meshHint}=codec;
import {createInterface} from 'node:readline';
for await (const row of createInterface({input:process.stdin})) {
  const [uses,positions,uvs]=row.split(" ");
  console.log(JSON.stringify(meshHint({positions,uvs},Number(uses)) ?? null));
}
"""


def mesh_index(archive, encoder):
    mesh_ids = {}
    scales = {}
    previews = {}
    pointers = {}
    for count, scope in enumerate(sorted(archive.scope_roots)):
        for node in archive.read(dict(kind="MeshHierarchy", name="*", scope=scope)):
            if not node["drawable"]:
                continue
            name = node["path"] or node["name"]
            obj = archive.mesh_object(scope, name)
            if not obj:
                continue
            components = {c.component.type.name: c.component for c in obj.read().m_Component}
            source = components.get("MeshFilter") or components.get("SkinnedMeshRenderer")
            if not source:
                continue
            mesh = source.read().m_Mesh
            if not mesh.m_PathID or mesh.m_FileID:
                continue
            mesh_ids[scope, name] = mesh.m_PathID
            if node["scale"] != [1, 1, 1]:
                scales.setdefault(scope, {})[name] = node["scale"]
            pointers[mesh.m_PathID] = mesh
        if count % 500 == 0:
            print(count, "models,", len(pointers), "unique mesh objects", flush=True)
    fingerprints = {}
    sources = {}
    for count, (pid, ptr) in enumerate(pointers.items()):
        mesh = ptr.read()
        geo = mesh_geometry(mesh)
        if not geo:
            continue
        value = "|".join(geo.get(k, "") for k in ("positions", "uvs", "normals"))
        fingerprints[pid] = hashlib.sha256(("geometry|" + value).encode()).hexdigest()
        sources.setdefault(fingerprints[pid], ptr)
        if count % 1000 == 0:
            print(count, "meshes", flush=True)
    meshes = {}
    for (scope, name), pid in mesh_ids.items():
        if pid in fingerprints:
            meshes.setdefault(scope, {})[name] = fingerprints[pid]
    # Count every resource path, including aliases of distinct Unity objects.
    # Re-read one object per digest to avoid retaining the game's geometry.
    uses = Counter(key for model in meshes.values() for key in model.values())
    for count, (key, references) in enumerate(uses.items()):
        geo = mesh_geometry(sources[key].read())
        print(references, geo["positions"], geo["uvs"], file=encoder.stdin, flush=True)
        preview = json.loads(encoder.stdout.readline())
        if preview:
            previews[key] = preview
        if count % 1000 == 0:
            print(count, "of", len(uses), "unique previews", flush=True)
    return meshes, previews, scales


def digest(image):
    key = f"rgba|{image.width}|{image.height}|".encode()
    return hashlib.sha256(key + image.tobytes()).hexdigest()


def texture_index(archive, paths, materials):
    texture_rows, material_rows = {}, {}
    ids = sorted(paths.keys() | materials.keys())
    with subprocess.Popen(["node", "--input-type=module", "-e", codec], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, text=True) as encoder:
        for count, pid in enumerate(ids):
            if count % 250 == 0:
                print(count, "of", len(ids), "textures", flush=True)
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
            sample = image.resize((16, 16), Image.Resampling.BOX)
            print(base64.b64encode(sample.tobytes()).decode(), file=encoder.stdin, flush=True)
            blur = encoder.stdout.readline().strip()
            if len(blur) != 166 or not blur.startswith("|"):
                raise RuntimeError(f"Invalid 9x9 BlurHash for texture {pid}")
            large = digest(image)
            for scope in materials.get(pid, ()):
                material_rows[scope] = [blur, large]
            if pid in paths:
                source.thumbnail((384, 384), Image.Resampling.LANCZOS)
                small = digest(source)
                for scope in paths[pid]:
                    texture_rows[scope] = [texture.m_Name, blur, large, small]
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("BlurHash encoder exited unsuccessfully")
    return texture_rows, material_rows


def generate(data, output):
    archive = StockArchive(data)
    sizes = [(data / f).stat().st_size for f in
             ("resources.assets", "resources.assets.resS", "globalgamemanagers")]
    print(len(archive.scope_roots), "models,", len(archive.textures), "textures", flush=True)
    paths, materials = texture_bindings(archive)
    with subprocess.Popen(["node", "--import", "tsx", "--input-type=module", "-e", mesh_codec],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as encoder:
        meshes, previews, scales = mesh_index(archive, encoder)
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("LodHash encoder exited unsuccessfully")
    print(len(previews), "LodHash previews", flush=True)
    textures, hints = texture_index(archive, paths, materials)
    result = {"sizes": sizes, "meshes": meshes, "previews": previews, "scales": scales,
              "textures": textures, "materials": hints}
    temp = output.with_suffix(".tmp")
    temp.write_bytes(gzip.compress(json.dumps(result, separators=(",", ":"), sort_keys=True).encode(), mtime=0))
    temp.replace(output)
    print("Finished", len(result["meshes"]), len(result["textures"]), len(result["materials"]))


if __name__ == "__main__":
    output = Path("dist/stock-preview-index.json.gz")
    output.parent.mkdir(exist_ok=True)
    generate(Path(sys.argv[1]), output)
