"""Brand the existing RocketBox casual T-shirt without replacing its geometry."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--blend", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def solid_material(
    name: str,
    color: tuple[float, float, float, float],
    roughness: float,
) -> bpy.types.Material:
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.diffuse_color = color
    material.use_backface_culling = False
    principled = material.node_tree.nodes.get("Principled BSDF")
    if principled is not None:
        principled.inputs["Base Color"].default_value = color
        principled.inputs["Metallic"].default_value = 0
        principled.inputs["Roughness"].default_value = roughness
    return material


def apply_black_tshirt(mesh: bpy.types.Object) -> int:
    """Recolor only the UV islands belonging to the authored source T-shirt."""
    material = solid_material(
        "Mounir_1122_Black_Tshirt",
        (0.0025, 0.0025, 0.0035, 1),
        0.74,
    )
    mesh.data.materials.append(material)
    shirt_index = len(mesh.data.materials) - 1
    body_index = next(
        (
            index
            for index, slot in enumerate(mesh.material_slots)
            if slot.material and slot.material.name == "m019_body"
        ),
        None,
    )
    if body_index is None:
        raise RuntimeError("Existing casual asset has no RocketBox body material")
    uv_data = mesh.data.uv_layers.active
    if uv_data is None:
        raise RuntimeError("Existing casual asset has no active UV map")

    assigned = 0
    for polygon in mesh.data.polygons:
        if polygon.material_index != body_index:
            continue
        coordinates = [uv_data.data[index].uv for index in polygon.loop_indices]
        u = sum(point.x for point in coordinates) / len(coordinates)
        v = sum(point.y for point in coordinates) / len(coordinates)
        torso = 0.31 <= u <= 0.69 and 0.08 <= v <= 0.98
        sleeve = (u <= 0.31 or u >= 0.69) and 0.35 <= v <= 0.58
        if torso or sleeve:
            polygon.material_index = shirt_index
            assigned += 1
    if assigned < 350:
        raise RuntimeError(f"Only {assigned} existing T-shirt faces were recolored")
    return assigned


def create_logo() -> bpy.types.Object:
    white = solid_material(
        "Mounir_1122_Logo_White",
        (0.96, 0.98, 1, 1),
        0.42,
    )
    curve = bpy.data.curves.new("Mounir_1122_Tshirt_Logo", "FONT")
    curve.body = "1122"
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = 0.055
    curve.extrude = 0.0012
    curve.bevel_depth = 0.00035
    curve.resolution_u = 4
    curve.bevel_resolution = 0
    font_path = Path("/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf")
    if font_path.is_file():
        curve.font = bpy.data.fonts.load(str(font_path))
    logo = bpy.data.objects.new("Mounir_1122_Tshirt_Logo", curve)
    bpy.context.collection.objects.link(logo)
    logo.data.materials.append(white)
    logo.location = (0.145, -0.207, 1.385)
    logo.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = logo
    logo.select_set(True)
    bpy.ops.object.convert(target="MESH")
    logo = bpy.context.active_object
    logo.name = "Mounir_1122_Tshirt_Logo"
    logo.data.name = "Mounir_1122_Tshirt_Logo"
    logo.select_set(False)
    return logo


def attach_logo(mesh: bpy.types.Object, logo: bpy.types.Object) -> None:
    first_new_vertex = len(mesh.data.vertices)
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    logo.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.join()
    chest = mesh.vertex_groups.get("spine_03")
    if chest is None:
        raise RuntimeError("Existing casual asset has no spine_03 vertex group")
    chest.add(
        list(range(first_new_vertex, len(mesh.data.vertices))),
        1.0,
        "REPLACE",
    )


def main() -> None:
    options = arguments()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(options.source))
    meshes = [
        obj
        for obj in bpy.context.scene.objects
        if obj.type == "MESH" and obj.data.shape_keys is not None
    ]
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if len(meshes) != 1 or len(armatures) != 1:
        raise RuntimeError(
            f"Expected one facial mesh and armature, found {len(meshes)} and {len(armatures)}"
        )
    mesh = meshes[0]
    armature = armatures[0]
    shirt_faces = apply_black_tshirt(mesh)
    attach_logo(mesh, create_logo())
    mesh.name = "Mounir_Realistic_1122_Black_Tshirt"
    mesh.data.name = "Mounir_Realistic_1122_Black_Tshirt"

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
                "source": "Microsoft-Rocketbox/Male_Adult_16_facial casual T-shirt",
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "sourceGeometryPreserved": True,
                "shirtFacesRecolored": shirt_faces,
                "brandingAdded": "Mounir_1122_Tshirt_Logo",
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Built black 1122 T-shirt from existing casual asset: {options.output}")


if __name__ == "__main__":
    main()
