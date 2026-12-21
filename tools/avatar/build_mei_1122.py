"""Build Mei, a young Chinese 1122 worker with realistic 1122 clothing."""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_black_tshirt import solid_material
from build_realistic_mounir import (
    ANIMATIONS,
    add_runtime_root,
    animation_source,
    armature_from,
    clear_scene,
    import_action,
    import_fbx,
    normalize_shape_keys,
    rename_body_bones,
)
from build_rocketbox_worker import arguments, configure_source_materials


def convert_to_mesh(obj: bpy.types.Object) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    converted = bpy.context.active_object
    converted.select_set(False)
    return converted


def bind_to_chest(obj: bpy.types.Object, armature: bpy.types.Object) -> None:
    """Skin a rigid garment detail to the final canonical chest bone."""
    chest = obj.vertex_groups.new(name="spine_03")
    chest.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    modifier = obj.modifiers.new("Mei_Polo_Armature", "ARMATURE")
    modifier.object = armature
    obj.parent = armature
    obj.matrix_parent_inverse = armature.matrix_world.inverted()


def create_logo(armature: bpy.types.Object) -> bpy.types.Object:
    material = solid_material("Mei_1122_Logo_White", (0.96, 0.98, 1, 1), 0.42)
    curve = bpy.data.curves.new("Mei_1122_Polo_Logo", "FONT")
    curve.body = "1122"
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = 0.043
    curve.extrude = 0.0009
    curve.bevel_depth = 0.00025
    curve.resolution_u = 4
    curve.bevel_resolution = 0
    font = Path("/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf")
    if font.is_file():
        curve.font = bpy.data.fonts.load(str(font))
    logo = bpy.data.objects.new("Mei_1122_Polo_Logo", curve)
    bpy.context.collection.objects.link(logo)
    logo.data.materials.append(material)
    # A compact mark on the upper chest, clear of the collar and placket.
    logo.location = (-0.085, -0.216, 1.355)
    logo.rotation_euler = (math.radians(90), 0, 0)
    logo = convert_to_mesh(logo)
    logo.name = "Mei_1122_Polo_Logo"
    bind_to_chest(logo, armature)
    return logo


def create_polo_collar(armature: bpy.types.Object) -> bpy.types.Object:
    """Add a restrained collar and placket over the authored shirt geometry."""
    collar_material = solid_material(
        "Mei_1122_Polo_Collar",
        (0.012, 0.017, 0.026, 1),
        0.64,
    )
    placket_material = solid_material(
        "Mei_1122_Polo_Placket",
        (0.025, 0.033, 0.046, 1),
        0.58,
    )
    # Front-facing panels hug the existing neckline. The center opening and
    # narrow placket provide the recognizable polo silhouette without replacing
    # the licensed base garment or interfering with facial/neck deformation.
    vertices = [
        (-0.006, -0.215, 1.495),
        (-0.065, -0.207, 1.478),
        (-0.040, -0.218, 1.435),
        (-0.006, -0.220, 1.466),
        (0.006, -0.215, 1.495),
        (0.065, -0.207, 1.478),
        (0.040, -0.218, 1.435),
        (0.006, -0.220, 1.466),
        (-0.009, -0.221, 1.466),
        (0.009, -0.221, 1.466),
        (0.009, -0.220, 1.390),
        (-0.009, -0.220, 1.390),
    ]
    mesh_data = bpy.data.meshes.new("Mei_1122_Polo_Details")
    mesh_data.from_pydata(vertices, [], [(0, 1, 2, 3), (4, 7, 6, 5), (8, 9, 10, 11)])
    mesh_data.materials.append(collar_material)
    mesh_data.materials.append(placket_material)
    mesh_data.polygons[0].material_index = 0
    mesh_data.polygons[1].material_index = 0
    mesh_data.polygons[2].material_index = 1
    detail = bpy.data.objects.new("Mei_1122_Polo_Collar_Placket", mesh_data)
    bpy.context.collection.objects.link(detail)
    bind_to_chest(detail, armature)
    return detail


def main() -> None:
    options = arguments()
    clear_scene()
    directory = options.source_root / "Assets/Avatars/Adults/Female_Adult_08"
    imported = import_fbx(directory / "Export/Female_Adult_08_facial.fbx")
    armature = armature_from(imported)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one character mesh, found {len(meshes)}")
    mesh = meshes[0]
    armature.name = "Armature"
    armature.data.name = "Mei_1122_Rig"
    mesh.name = "Mei_1122_Character"
    mesh.data.name = "Mei_1122_Character"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    shape_keys = normalize_shape_keys(mesh)
    configure_source_materials(options, directory)
    rename_body_bones(armature)
    add_runtime_root(armature)
    # Polo details remain separate geometry so they stay crisp while the base
    # garment keeps RocketBox's photographed albedo and normal detail.
    accessories = [create_polo_collar(armature), create_logo(armature)]
    accessory_names = [obj.name for obj in accessories]
    actions = [
        import_action(animation_source(options.source_root, family, filename), name, armature)
        for name, (family, filename) in ANIMATIONS.items()
    ]
    armature.animation_data_create()
    armature.animation_data.action = bpy.data.actions["Idle_Loop"]

    selected = {armature, mesh, *accessories}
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
                "source": "Microsoft-Rocketbox/Female_Adult_08_facial",
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "appearance": "Young Chinese woman AI worker with long dark hair",
                "outfit": "Texture-authored black 1122 polo with modeled collar and chest logo",
                "accessories": accessory_names,
                "shapeKeys": shape_keys,
                "animations": [action.name for action in actions],
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
