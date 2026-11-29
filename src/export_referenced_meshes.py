"""Export INI-referenced objects from a .blend in a background Blender process."""
import json
import os
from pathlib import Path
import sys

import bpy


def collect_meshes(names):
    meshes = {}
    for scene in list(bpy.data.scenes):
        bpy.context.window.scene = scene
        graph = bpy.context.evaluated_depsgraph_get()
        for obj in scene.objects:
            if obj.type != "MESH" or obj.name.casefold() not in names or obj in meshes:
                continue
            evaluated = obj.evaluated_get(graph)
            mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=graph)
            for index, slot in enumerate(evaluated.material_slots):
                if index < len(mesh.materials) and slot.material:
                    mesh.materials[index] = slot.material.original
            meshes[obj] = (bpy.data.objects.new("Export mesh", mesh), evaluated.matrix_world.copy(), obj.name)
    return meshes


def make_scene(meshes):
    scene = bpy.data.scenes.new("Referenced meshes")
    bpy.context.window.scene = scene
    # Release the source names in memory so Blender preserves them in the export.
    for source in meshes:
        source.name = "Source mesh"
    for source, (obj, transform, name) in meshes.items():
        scene.collection.objects.link(obj)
        obj.name = name
        ancestor = source.parent
        while ancestor and ancestor not in meshes:
            ancestor = ancestor.parent
        if ancestor:
            parent, parent_world, _ = meshes[ancestor]
            obj.parent = parent
            obj.matrix_parent_inverse = parent_world.inverted_safe()
        obj.matrix_basis = transform
    bpy.context.view_layer.update()
    return scene


def save_blend(scene, target, scratch):
    # Append the filtered objects into a clean startup file to preserve a usable Blender UI.
    library = str(scratch / "objects.blend")
    bpy.ops.file.make_paths_absolute()
    bpy.data.libraries.write(library, set(scene.objects), path_remap="ABSOLUTE")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(library) as (available, imported):
        imported.objects = available.objects
    for obj in imported.objects:
        bpy.context.scene.collection.objects.link(obj)
    bpy.context.preferences.filepaths.save_version = 0
    return bpy.ops.wm.save_as_mainfile(filepath=target, check_existing=False, relative_remap=True)


request_file = Path(sys.argv[sys.argv.index("--") + 1])
request = json.loads(request_file.read_text(encoding="utf-8"))
if not bpy.data.filepath or not os.path.samefile(bpy.data.filepath, request["source"]):
    raise RuntimeError("Could not open the selected Blender file")
meshes = collect_meshes({name.casefold() for name in request["names"]})
if not meshes:
    raise ValueError("No mesh names requested by project INIs matched this Blender file.")
scene = make_scene(meshes)
target = request["target"]
if request["format"] == "blend":
    result = save_blend(scene, target, request_file.parent)
else:
    result = bpy.ops.wm.obj_export(filepath=target, check_existing=False,
                                   global_scale=request["scale"], path_mode="RELATIVE")
if "FINISHED" not in result:
    raise RuntimeError("Blender cancelled the export")
