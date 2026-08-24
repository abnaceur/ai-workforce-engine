"""Build the rigged MrH — Raouf avatar from Microsoft RocketBox assets."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_black_tshirt import solid_material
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


SOURCE_CHARACTER = "Male_Adult_17"
TEXTURE_PREFIX = "m022"


def configure_source_materials(source_root: Path) -> None:
    textures = source_root / f"Assets/Avatars/Adults/{SOURCE_CHARACTER}/Textures"
    cache = source_root.parent / "rocketbox-derived/mrh-raouf-textures"
    for region in ("body", "head"):
        color = load_image(
            textures / f"{TEXTURE_PREFIX}_{region}_color.tga",
            cache,
            f"MrH_Raouf_{region.title()}_Color",
            "sRGB",
            1024,
        )
        normal = load_image(
            textures / f"{TEXTURE_PREFIX}_{region}_normal.tga",
            cache,
            f"MrH_Raouf_{region.title()}_Normal",
            "Non-Color",
            1024,
        )
        material = bpy.data.materials.get(f"{TEXTURE_PREFIX}_{region}")
        if material is None:
            raise RuntimeError(f"RocketBox material is missing: {region}")
        configure_material(material, color, normal)


def apply_black_hooded_garment(mesh: bpy.types.Object) -> int:
    material = solid_material(
        "MrH_Raouf_Black_Garment",
        (0.003, 0.003, 0.004, 1),
        0.72,
    )
    mesh.data.materials.append(material)
    garment_index = len(mesh.data.materials) - 1
    body_index = next(
        (
            index
            for index, slot in enumerate(mesh.material_slots)
            if slot.material and slot.material.name == "m022_body"
        ),
        None,
    )
    if body_index is None:
        raise RuntimeError("Raouf source has no RocketBox body material")
    uv_data = mesh.data.uv_layers.active
    if uv_data is None:
        raise RuntimeError("Raouf source has no active UV map")

    assigned = 0
    for polygon in mesh.data.polygons:
        if polygon.material_index != body_index:
            continue
        coordinates = [uv_data.data[index].uv for index in polygon.loop_indices]
        u = sum(point.x for point in coordinates) / len(coordinates)
        v = sum(point.y for point in coordinates) / len(coordinates)
        torso = 0.27 <= u <= 0.73 and 0.06 <= v <= 0.99
        sleeve = (u <= 0.34 or u >= 0.66) and 0.24 <= v <= 0.69
        if torso or sleeve:
            polygon.material_index = garment_index
            assigned += 1
    if assigned < 350:
        raise RuntimeError(f"Only {assigned} hooded-garment faces were recolored")
    return assigned


def embroidery_curve(
    name: str,
    points: list[tuple[float, float, float]],
    material: bpy.types.Material,
) -> bpy.types.Object:
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 1
    curve.bevel_depth = 0.0022
    curve.bevel_resolution = 1
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, coordinate in zip(spline.points, points):
        point.co = (*coordinate, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj


def add_silver_embroidery(mesh: bpy.types.Object) -> int:
    silver = solid_material(
        "MrH_Raouf_Silver_Embroidery",
        (0.42, 0.45, 0.48, 1),
        0.48,
    )
    front_y = -0.212
    patterns: list[list[tuple[float, float, float]]] = [
        [(0, front_y, 0.88), (0, front_y, 1.56)],
        [(-0.018, front_y, 0.90), (-0.018, front_y, 1.54)],
        [(0.018, front_y, 0.90), (0.018, front_y, 1.54)],
    ]
    for side in (-1, 1):
        x = 0.15 * side
        patterns.extend(
            [
                [
                    (x, front_y, 1.43),
                    (x + 0.045 * side, front_y, 1.36),
                    (x, front_y, 1.29),
                    (x - 0.045 * side, front_y, 1.36),
                    (x, front_y, 1.43),
                ],
                [
                    (x, front_y, 1.25),
                    (x + 0.034 * side, front_y, 1.19),
                    (x, front_y, 1.13),
                    (x - 0.034 * side, front_y, 1.19),
                    (x, front_y, 1.25),
                ],
            ]
        )
    objects = [
        embroidery_curve(f"MrH_Raouf_Embroidery_{index}", points, silver)
        for index, points in enumerate(patterns)
    ]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target="MESH")
    converted = [obj for obj in bpy.context.selected_objects if obj.type == "MESH"]
    first_new_vertex = len(mesh.data.vertices)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.join()
    chest = mesh.vertex_groups.get("Bip01 Spine2")
    if chest is None:
        raise RuntimeError("Raouf source has no chest vertex group")
    chest.add(
        list(range(first_new_vertex, len(mesh.data.vertices))),
        1.0,
        "REPLACE",
    )
    return len(converted)


def main() -> None:
    options = arguments()
    clear_scene()
    model = (
        options.source_root
        / f"Assets/Avatars/Adults/{SOURCE_CHARACTER}/Export/{SOURCE_CHARACTER}_facial.fbx"
    )
    imported = import_fbx(model)
    armature = armature_from(imported)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one RocketBox character mesh, found {len(meshes)}")
    mesh = meshes[0]
    armature.name = "Armature"
    armature.data.name = "MrH_Raouf_Rig"
    mesh.name = "MrH_Raouf_Black_Embroidered"
    mesh.data.name = "MrH_Raouf_Black_Embroidered"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    shape_keys = normalize_shape_keys(mesh)
    configure_source_materials(options.source_root)
    garment_faces = apply_black_hooded_garment(mesh)
    embroidery_objects = add_silver_embroidery(mesh)
    rename_body_bones(armature)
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

    selected = {armature, mesh}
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
                "source": "Microsoft-Rocketbox/Male_Adult_17_facial",
                "identityReference": "42 Abu Dhabi team photo of Raouf",
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "appearance": "Raouf-inspired dark-haired male with short beard",
                "outfit": "Black hooded garment with silver embroidery",
                "garmentFacesRecolored": garment_faces,
                "embroideryObjects": embroidery_objects,
                "shapeKeys": shape_keys,
                "animations": [action.name for action in actions],
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Built MrH — Raouf avatar: {options.output}")


if __name__ == "__main__":
    main()
