"""Build Kai, a young Chinese 1122 worker with a branded navy hoodie."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_black_tshirt import attach_logo, create_logo, solid_material
from build_maghreb_1122 import character_mesh, normalize_vertex_groups, subset_mesh
from build_realistic_mounir import (
    ANIMATIONS,
    add_runtime_root,
    animation_source,
    arguments,
    armature_from,
    clear_scene,
    configure_material,
    import_action,
    import_fbx,
    load_image,
    normalize_shape_keys,
    rename_body_bones,
)


def configure_head(source_root: Path) -> None:
    textures = source_root / "Assets/Avatars/Adults/Male_Adult_09/Textures"
    cache = source_root.parent / "rocketbox-derived/asian-1122-textures"
    material = bpy.data.materials.get("m017_head")
    if material is None:
        raise RuntimeError("Male_Adult_09 head material was not imported")
    configure_material(
        material,
        load_image(textures / "m017_head_color.tga", cache, "Kai_Head_Color", "sRGB", 1024),
        load_image(textures / "m017_head_normal.tga", cache, "Kai_Head_Normal", "Non-Color", 1024),
    )
    opacity_material = bpy.data.materials.get("m017_opacity")
    opacity_path = textures / "m017_opacity_color.tga"
    if opacity_material is not None and opacity_path.is_file():
        image = load_image(opacity_path, cache, "Kai_Hair_Color", "sRGB", 1024)
        opacity_material.use_nodes = True
        opacity_material.blend_method = "HASHED"
        nodes = opacity_material.node_tree.nodes
        nodes.clear()
        output = nodes.new("ShaderNodeOutputMaterial")
        principled = nodes.new("ShaderNodeBsdfPrincipled")
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = image
        principled.inputs["Roughness"].default_value = 0.62
        opacity_material.node_tree.links.new(texture.outputs["Color"], principled.inputs["Base Color"])
        opacity_material.node_tree.links.new(texture.outputs["Alpha"], principled.inputs["Alpha"])
        opacity_material.node_tree.links.new(principled.outputs["BSDF"], output.inputs["Surface"])


def configure_hoodie_body(source_root: Path) -> None:
    textures = source_root / "Assets/Avatars/Adults/Male_Adult_20/Textures"
    cache = source_root.parent / "rocketbox-derived/asian-1122-textures"
    material = bpy.data.materials.get("m027_body")
    if material is None:
        raise RuntimeError("Male_Adult_20 body material was not imported")
    configure_material(
        material,
        load_image(textures / "m027_body_color.tga", cache, "Kai_Body_Color", "sRGB", 1024),
        load_image(textures / "m027_body_normal.tga", cache, "Kai_Body_Normal", "Non-Color", 1024),
    )


def apply_navy_hoodie(mesh: bpy.types.Object) -> int:
    material = solid_material("Kai_1122_Navy_Hoodie", (0.008, 0.018, 0.055, 1), 0.76)
    mesh.data.materials.append(material)
    body_index = next(
        (i for i, slot in enumerate(mesh.material_slots) if slot.material and slot.material.name == "m027_body"),
        None,
    )
    if body_index is None or mesh.data.uv_layers.active is None:
        raise RuntimeError("Male_Adult_20 hoodie body material or UV map is missing")
    uv_data = mesh.data.uv_layers.active
    assigned = 0
    for polygon in mesh.data.polygons:
        if polygon.material_index != body_index:
            continue
        coordinates = [uv_data.data[index].uv for index in polygon.loop_indices]
        u = sum(point.x for point in coordinates) / len(coordinates)
        v = sum(point.y for point in coordinates) / len(coordinates)
        if (0.25 <= u <= 0.75 and 0.05 <= v <= 0.99) or ((u <= 0.34 or u >= 0.66) and 0.20 <= v <= 0.78):
            polygon.material_index = len(mesh.data.materials) - 1
            assigned += 1
    if assigned < 300:
        raise RuntimeError(f"Only {assigned} hoodie faces were recolored")
    return assigned


def main() -> None:
    options = arguments()
    clear_scene()
    body_import = import_fbx(options.source_root / "Assets/Avatars/Adults/Male_Adult_20/Export/Male_Adult_20_facial.fbx")
    armature = armature_from(body_import)
    source_body = character_mesh(body_import)
    head_import = import_fbx(options.source_root / "Assets/Avatars/Adults/Male_Adult_09/Export/Male_Adult_09_facial.fbx")
    source_head = character_mesh(head_import)
    source_head_armature = armature_from(head_import)
    shape_keys = normalize_shape_keys(source_head)
    configure_head(options.source_root)
    configure_hoodie_body(options.source_root)

    body = subset_mesh(source_body, 0, "Kai_1122_Navy_Hoodie", armature, False)
    head = subset_mesh(source_head, 1, "Kai_1122_Head", armature, True)
    for source_object in (source_body, source_head, source_head_armature):
        bpy.data.objects.remove(source_object, do_unlink=True)
    normalize_vertex_groups(body)
    normalize_vertex_groups(head)
    hoodie_faces = apply_navy_hoodie(body)
    logo = create_logo()
    logo.name = "Kai_1122_Hoodie_Logo"
    attach_logo(body, logo)
    body.name = "Kai_1122_Navy_Hoodie"
    head.name = "Kai_1122_Head"
    armature.name = "Armature"
    armature.data.name = "Kai_1122_Rig"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    rename_body_bones(armature)
    normalize_vertex_groups(body)
    normalize_vertex_groups(head)
    add_runtime_root(armature)
    actions = [import_action(animation_source(options.source_root, family, filename), name, armature) for name, (family, filename) in ANIMATIONS.items()]
    armature.animation_data_create()
    armature.animation_data.action = bpy.data.actions["Idle_Loop"]

    for obj in bpy.context.scene.objects:
        obj.select_set(obj in {armature, body, head})
    bpy.context.view_layer.objects.active = armature
    options.blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(options.blend))
    options.output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(options.output), export_format="GLB", use_selection=True, export_animations=True, export_animation_mode="ACTIONS", export_skins=True, export_morph=True, export_morph_normal=False, export_force_sampling=True, export_optimize_animation_size=True, export_image_format="AUTO", export_yup=True, export_apply=False)
    options.report.parent.mkdir(parents=True, exist_ok=True)
    options.report.write_text(json.dumps({"sources": ["Microsoft-Rocketbox/Male_Adult_09_facial head", "Microsoft-Rocketbox/Male_Adult_20_facial hoodie body"], "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9", "license": "MIT", "appearance": "23-year-old Chinese male AI worker", "outfit": "Navy hoodie with 1122 chest branding", "hoodieFacesRecolored": hoodie_faces, "shapeKeys": shape_keys, "animations": [a.name for a in actions]}, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
