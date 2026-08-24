"""Build a Maghrebi 1122 avatar from compatible Microsoft RocketBox sources.

Male_Adult_17 supplies the dark-haired, bearded head and facial performance.
Male_Adult_16 supplies the authored short-sleeve T-shirt body. Both retain
their original geometry and are rebound to one RocketBox 81-bone armature.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_black_tshirt import (
    apply_black_tshirt,
    attach_logo,
    create_logo,
    solid_material,
)
from build_realistic_mounir import (
    ANIMATIONS,
    SOURCE_BONES,
    add_runtime_root,
    animation_source,
    arguments,
    armature_from,
    clear_scene,
    configure_material,
    configure_materials,
    import_action,
    import_fbx,
    load_image,
    normalize_shape_keys,
    rename_body_bones,
)


def subset_mesh(
    source: bpy.types.Object,
    material_index: int,
    name: str,
    armature: bpy.types.Object,
    keep_shape_keys: bool,
) -> bpy.types.Object:
    polygons = [
        polygon
        for polygon in source.data.polygons
        if polygon.material_index == material_index
    ]
    used = sorted({vertex for polygon in polygons for vertex in polygon.vertices})
    remap = {source_index: target_index for target_index, source_index in enumerate(used)}
    faces = [[remap[index] for index in polygon.vertices] for polygon in polygons]
    mesh_data = bpy.data.meshes.new(name)
    mesh_data.from_pydata(
        [source.data.vertices[index].co.copy() for index in used],
        [],
        faces,
    )
    mesh_data.materials.append(source.data.materials[material_index])
    target = bpy.data.objects.new(name, mesh_data)
    bpy.context.collection.objects.link(target)
    target.matrix_world = source.matrix_world.copy()

    source_uv = source.data.uv_layers.active
    if source_uv is not None:
        target_uv = mesh_data.uv_layers.new(name=source_uv.name)
        for source_polygon, target_polygon in zip(polygons, mesh_data.polygons):
            for source_loop, target_loop in zip(
                source_polygon.loop_indices, target_polygon.loop_indices
            ):
                target_uv.data[target_loop].uv = source_uv.data[source_loop].uv

    for source_group in source.vertex_groups:
        target.vertex_groups.new(name=source_group.name)
    for target_index, source_index in enumerate(used):
        for membership in source.data.vertices[source_index].groups:
            target.vertex_groups[membership.group].add(
                [target_index], membership.weight, "REPLACE"
            )

    if keep_shape_keys and source.data.shape_keys is not None:
        for source_key in source.data.shape_keys.key_blocks:
            target_key = target.shape_key_add(name=source_key.name)
            for target_index, source_index in enumerate(used):
                target_key.data[target_index].co = source_key.data[source_index].co

    modifier = target.modifiers.new("Maghreb1122Armature", "ARMATURE")
    modifier.object = armature
    for polygon in mesh_data.polygons:
        polygon.use_smooth = True
    return target


def normalize_vertex_groups(mesh: bpy.types.Object) -> None:
    for source, target in SOURCE_BONES.items():
        group = mesh.vertex_groups.get(source)
        if group is not None:
            group.name = target


def apply_maghreb_skin(mesh: bpy.types.Object) -> int:
    """Give exposed arms and hands a warm olive tone matching the source head."""
    material = solid_material(
        "Maghreb_1122_Olive_Skin",
        (0.24, 0.105, 0.052, 1),
        0.62,
    )
    mesh.data.materials.append(material)
    skin_index = len(mesh.data.materials) - 1
    assigned = 0
    for polygon in mesh.data.polygons:
        if polygon.material_index != 0:
            continue
        center = sum(
            (mesh.data.vertices[index].co for index in polygon.vertices),
            start=Vector(),
        ) / len(polygon.vertices)
        world = mesh.matrix_world @ center
        if 0.78 <= world.z <= 1.48 and abs(world.x) >= 0.22:
            polygon.material_index = skin_index
            assigned += 1
    if assigned < 150:
        raise RuntimeError(f"Only {assigned} exposed-skin faces were identified")
    return assigned


def configure_maghreb_head(source_root: Path) -> None:
    textures = source_root / "Assets/Avatars/Adults/Male_Adult_17/Textures"
    cache = source_root.parent / "rocketbox-derived/maghreb-1122-textures"
    color = load_image(
        textures / "m022_head_color.tga",
        cache,
        "Maghreb_1122_Head_Color",
        "sRGB",
        1024,
    )
    normal = load_image(
        textures / "m022_head_normal.tga",
        cache,
        "Maghreb_1122_Head_Normal",
        "Non-Color",
        1024,
    )
    material = bpy.data.materials.get("m022_head")
    if material is None:
        raise RuntimeError("Male_Adult_17 head material was not imported")
    configure_material(material, color, normal)


def character_mesh(objects: set[bpy.types.Object]) -> bpy.types.Object:
    matches = [obj for obj in objects if obj.type == "MESH"]
    if len(matches) != 1:
        raise RuntimeError(f"Expected one RocketBox character mesh, found {len(matches)}")
    return matches[0]


def main() -> None:
    options = arguments()
    clear_scene()
    body_import = import_fbx(
        options.source_root
        / "Assets/Avatars/Adults/Male_Adult_16/Export/Male_Adult_16_facial.fbx"
    )
    armature = armature_from(body_import)
    source_body = character_mesh(body_import)
    configure_materials(options.source_root)

    head_import = import_fbx(
        options.source_root
        / "Assets/Avatars/Adults/Male_Adult_17/Export/Male_Adult_17_facial.fbx"
    )
    source_head = character_mesh(head_import)
    source_head_armature = armature_from(head_import)
    shape_keys = normalize_shape_keys(source_head)
    configure_maghreb_head(options.source_root)

    body = subset_mesh(source_body, 0, "Maghreb_1122_Black_Tshirt", armature, False)
    head = subset_mesh(source_head, 1, "Maghreb_1122_Head", armature, True)
    for source_object in (source_body, source_head, source_head_armature):
        bpy.data.objects.remove(source_object, do_unlink=True)

    normalize_vertex_groups(body)
    normalize_vertex_groups(head)
    shirt_faces = apply_black_tshirt(body)
    skin_faces = apply_maghreb_skin(body)
    attach_logo(body, create_logo())
    body.name = "Maghreb_1122_Black_Tshirt"
    body.data.name = "Maghreb_1122_Black_Tshirt"
    head.name = "Maghreb_1122_Head"
    head.data.name = "Maghreb_1122_Head"
    armature.name = "Armature"
    armature.data.name = "Maghreb_1122_Rig"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    rename_body_bones(armature)
    normalize_vertex_groups(body)
    normalize_vertex_groups(head)
    add_runtime_root(armature)

    actions = [
        import_action(
            animation_source(options.source_root, family, filename),
            name,
            armature,
        )
        for name, (family, filename) in ANIMATIONS.items()
    ]
    armature.animation_data_create()
    armature.animation_data.action = bpy.data.actions["Idle_Loop"]

    selected = {armature, body, head}
    for obj in bpy.context.scene.objects:
        obj.select_set(obj in selected)
    bpy.context.view_layer.objects.active = armature
    options.blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(options.blend))

    options.output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(options.output),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_skins=True,
        export_morph=True,
        export_morph_normal=False,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_image_format="AUTO",
        export_yup=True,
        export_apply=False,
    )
    options.report.parent.mkdir(parents=True, exist_ok=True)
    options.report.write_text(
        json.dumps(
            {
                "sources": [
                    "Microsoft-Rocketbox/Male_Adult_17_facial head",
                    "Microsoft-Rocketbox/Male_Adult_16_facial T-shirt body",
                ],
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "appearance": "Dark-haired, bearded Maghrebi male",
                "outfit": "Black short-sleeve T-shirt with white 1122 mark",
                "shirtFacesRecolored": shirt_faces,
                "skinFacesToned": skin_faces,
                "shapeKeys": shape_keys,
                "animations": [action.name for action in actions],
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Built Maghreb 1122 avatar: {options.output}")


if __name__ == "__main__":
    main()
