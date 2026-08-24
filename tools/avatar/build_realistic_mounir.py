"""Build the production 1122 polo Mounir avatar from RocketBox assets.

The selected character is a complete, clothed, MIT-licensed casual avatar.
This adapter keeps the source geometry, rig, captured motion, and facial morphs;
it normalizes names/materials/motion and adds a small branded polo treatment.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

import bpy


SOURCE_BONES = {
    "Bip01 Pelvis": "pelvis",
    "Bip01 Spine": "spine_01",
    "Bip01 Spine1": "spine_02",
    "Bip01 Spine2": "spine_03",
    "Bip01 Neck": "neck_01",
    "Bip01 Head": "Head",
    "Bip01 L Clavicle": "clavicle_l",
    "Bip01 L UpperArm": "upperarm_l",
    "Bip01 L Forearm": "lowerarm_l",
    "Bip01 L Hand": "hand_l",
    "Bip01 R Clavicle": "clavicle_r",
    "Bip01 R UpperArm": "upperarm_r",
    "Bip01 R Forearm": "lowerarm_r",
    "Bip01 R Hand": "hand_r",
    "Bip01 L Thigh": "thigh_l",
    "Bip01 L Calf": "calf_l",
    "Bip01 L Foot": "foot_l",
    "Bip01 R Thigh": "thigh_r",
    "Bip01 R Calf": "calf_r",
    "Bip01 R Foot": "foot_r",
}

VISEMES = {
    "Sil": "sil",
    "PP": "PP",
    "FF": "FF",
    "TH": "TH",
    "DD": "DD",
    "KK": "kk",
    "CH": "CH",
    "SS": "SS",
    "nn": "nn",
    "RR": "RR",
    "aa": "aa",
    "E": "E",
    "I": "ih",
    "O": "oh",
    "U": "ou",
}

ANIMATIONS = {
    "Idle_Loop": ("static", "m_idle_neutral_01.max.fbx"),
    "Listening_Loop": ("static", "m_gestic_listen_neutral_01.max.fbx"),
    "Thinking": ("static", "m_gestic_thoughtful_01.max.fbx"),
    "Idle_Talking_Loop": ("static", "m_gestic_talk_neutral_01.max.fbx"),
    "Interact": ("static", "m_gestic_presentation_right_01.max.fbx"),
    "Agree": ("static", "m_gestic_listen_accept_01.max.fbx"),
    "Disagree": ("static", "m_gestic_listen_deny_01.max.fbx"),
    "Success": ("static", "m_cheer_03.max.fbx"),
    "Sitting_Idle_Loop": ("static", "m_sit_chair_idle_neutral_01.max.fbx"),
    "Walk_Formal_Loop": ("xy", "m_walk_neutral.max.fbx"),
    "Sitting_Enter": ("xyz", "m_sit_down_chair_01.max.fbx"),
    "Sitting_Exit": ("xyz", "m_sit_stand_up_chair_01.max.fbx"),
}


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--blend", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(source: Path) -> set[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(
        filepath=str(source),
        use_anim=True,
        use_image_search=True,
        automatic_bone_orientation=False,
    )
    return set(bpy.data.objects) - before


def armature_from(objects: set[bpy.types.Object]) -> bpy.types.Object:
    armatures = [obj for obj in objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise RuntimeError(f"Expected one RocketBox armature, found {len(armatures)}")
    return armatures[0]


def rename_action_paths(action: bpy.types.Action) -> None:
    for curve in action.fcurves:
        for source, target in SOURCE_BONES.items():
            curve.data_path = curve.data_path.replace(
                f'pose.bones["{source}"]', f'pose.bones["{target}"]'
            )
        curve.group.name = SOURCE_BONES.get(curve.group.name, curve.group.name)


def rename_body_bones(armature: bpy.types.Object) -> None:
    for source, target in SOURCE_BONES.items():
        bone = armature.data.bones.get(source)
        if bone is None:
            raise RuntimeError(f"RocketBox armature is missing {source}")
        bone.name = target


def add_runtime_root(armature: bpy.types.Object) -> None:
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    root = armature.data.edit_bones.new("root")
    root.head = (0, 0, 0)
    root.tail = (0, 0, 0.1)
    root.use_deform = False
    pelvis = armature.data.edit_bones.get("pelvis")
    if pelvis is None:
        raise RuntimeError("Normalized RocketBox armature has no pelvis")
    pelvis.parent = root
    bpy.ops.object.mode_set(mode="OBJECT")


def normalize_shape_keys(mesh: bpy.types.Object) -> list[str]:
    if mesh.data.shape_keys is None:
        raise RuntimeError("RocketBox facial mesh has no shape keys")
    keep = {"Basis"}
    for key in mesh.data.shape_keys.key_blocks:
        viseme = re.match(r"AA_VI_\d+_(.+)", key.name)
        arkit = re.match(r"AK_\d+_(.+)", key.name)
        if viseme:
            name = VISEMES.get(viseme.group(1))
            if name is None:
                raise RuntimeError(f"Unknown RocketBox viseme {key.name}")
            key.name = f"viseme_{name}"
            keep.add(key.name)
        elif arkit:
            source_name = arkit.group(1)
            key.name = source_name[0].lower() + source_name[1:]
            keep.add(key.name)

    for key in reversed(list(mesh.data.shape_keys.key_blocks)[1:]):
        if key.name not in keep:
            mesh.shape_key_remove(key)
    return [key.name for key in mesh.data.shape_keys.key_blocks]


def load_image(
    source: Path,
    cache: Path,
    name: str,
    colorspace: str,
    maximum: int,
) -> bpy.types.Image:
    image = bpy.data.images.load(str(source), check_existing=False)
    image.name = name
    image.colorspace_settings.name = colorspace
    if max(image.size) > maximum:
        scale = maximum / max(image.size)
        image.scale(
            max(1, round(image.size[0] * scale)),
            max(1, round(image.size[1] * scale)),
        )
        cache.mkdir(parents=True, exist_ok=True)
        resized = cache / f"{name}.png"
        image.filepath_raw = str(resized)
        image.file_format = "PNG"
        image.save()
        bpy.data.images.remove(image)
        image = bpy.data.images.load(str(resized), check_existing=False)
        image.name = name
        image.colorspace_settings.name = colorspace
    image.pack()
    return image


def configure_material(
    material: bpy.types.Material,
    color: bpy.types.Image,
    normal: bpy.types.Image,
) -> None:
    material.use_nodes = True
    material.diffuse_color = (1, 1, 1, 1)
    nodes = material.node_tree.nodes
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    principled = nodes.new("ShaderNodeBsdfPrincipled")
    base_texture = nodes.new("ShaderNodeTexImage")
    normal_texture = nodes.new("ShaderNodeTexImage")
    normal_map = nodes.new("ShaderNodeNormalMap")
    base_texture.image = color
    normal_texture.image = normal
    principled.inputs["Roughness"].default_value = 0.58
    principled.inputs["Metallic"].default_value = 0
    principled.inputs["Specular IOR Level"].default_value = 0.32
    material.node_tree.links.new(base_texture.outputs["Color"], principled.inputs["Base Color"])
    material.node_tree.links.new(base_texture.outputs["Alpha"], principled.inputs["Alpha"])
    material.node_tree.links.new(normal_texture.outputs["Color"], normal_map.inputs["Color"])
    material.node_tree.links.new(normal_map.outputs["Normal"], principled.inputs["Normal"])
    material.node_tree.links.new(principled.outputs["BSDF"], output.inputs["Surface"])


def configure_materials(source_root: Path) -> bpy.types.Image:
    textures = source_root / "Assets/Avatars/Adults/Male_Adult_16/Textures"
    cache = source_root.parent / "rocketbox-derived/textures"
    body_color = load_image(
        textures / "m019_body_color.tga",
        cache,
        "Mounir_Body_Color",
        "sRGB",
        1024,
    )
    body_normal = load_image(
        textures / "m019_body_normal.tga",
        cache,
        "Mounir_Body_Normal",
        "Non-Color",
        1024,
    )
    head_color = load_image(
        textures / "m019_head_color.tga",
        cache,
        "Mounir_Head_Color",
        "sRGB",
        1024,
    )
    head_normal = load_image(
        textures / "m019_head_normal.tga",
        cache,
        "Mounir_Head_Normal",
        "Non-Color",
        1024,
    )
    body = bpy.data.materials.get("m019_body")
    head = bpy.data.materials.get("m019_head")
    if body is None or head is None:
        raise RuntimeError("RocketBox body/head materials were not imported")
    configure_material(body, body_color, body_normal)
    configure_material(head, head_color, head_normal)
    return body_normal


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


def configure_polo_material(
    mesh: bpy.types.Object,
    body_normal: bpy.types.Image,
) -> int:
    """Replace the source T-shirt UV islands with a plain navy polo material."""
    material = solid_material(
        "Mounir_1122_Polo_Navy",
        (0.004, 0.016, 0.05, 1),
        0.68,
    )
    nodes = material.node_tree.nodes
    principled = nodes.get("Principled BSDF")
    if principled is not None:
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = body_normal
        normal_map = nodes.new("ShaderNodeNormalMap")
        normal_map.inputs["Strength"].default_value = 0.35
        material.node_tree.links.new(texture.outputs["Color"], normal_map.inputs["Color"])
        material.node_tree.links.new(normal_map.outputs["Normal"], principled.inputs["Normal"])
    mesh.data.materials.append(material)
    polo_index = len(mesh.data.materials) - 1
    uv_data = mesh.data.uv_layers.active
    if uv_data is None:
        raise RuntimeError("RocketBox character has no active UV map")

    assigned = 0
    for polygon in mesh.data.polygons:
        if polygon.material_index != 0:
            continue
        coordinates = [uv_data.data[index].uv for index in polygon.loop_indices]
        u = sum(point.x for point in coordinates) / len(coordinates)
        v = sum(point.y for point in coordinates) / len(coordinates)
        torso = 0.31 <= u <= 0.69 and 0.08 <= v <= 0.98
        sleeve = (u <= 0.31 or u >= 0.69) and 0.35 <= v <= 0.58
        if torso or sleeve:
            polygon.material_index = polo_index
            assigned += 1
    if assigned < 350:
        raise RuntimeError(f"Only {assigned} source T-shirt faces became the polo")
    return assigned


def mesh_object(
    name: str,
    vertices: list[tuple[float, float, float]],
    faces: list[tuple[int, ...]],
    material: bpy.types.Material,
) -> bpy.types.Object:
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.materials.append(material)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return obj


def create_polo_details() -> list[bpy.types.Object]:
    navy = solid_material(
        "Mounir_1122_Polo_Details",
        (0.003, 0.012, 0.04, 1),
        0.7,
    )
    white = solid_material("Mounir_1122_Logo_White", (0.96, 0.98, 1, 1), 0.42)
    collar = mesh_object(
        "Mounir_Polo_Collar",
        [
            (-0.008, -0.168, 1.525),
            (-0.065, -0.158, 1.505),
            (-0.042, -0.176, 1.455),
            (0.0, -0.179, 1.495),
            (0.008, -0.168, 1.525),
            (0.065, -0.158, 1.505),
            (0.042, -0.176, 1.455),
            (-0.010, -0.180, 1.495),
            (0.010, -0.180, 1.495),
            (0.010, -0.181, 1.420),
            (-0.010, -0.181, 1.420),
        ],
        [(0, 1, 2, 3), (4, 3, 6, 5), (7, 8, 9, 10)],
        navy,
    )
    solidify = collar.modifiers.new("Polo collar thickness", "SOLIDIFY")
    solidify.thickness = 0.004
    bpy.context.view_layer.objects.active = collar
    collar.select_set(True)
    bpy.ops.object.modifier_apply(modifier=solidify.name)
    collar.select_set(False)

    curve = bpy.data.curves.new("Mounir_1122_Logo", "FONT")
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
    logo = bpy.data.objects.new("Mounir_1122_Logo", curve)
    bpy.context.collection.objects.link(logo)
    logo.data.materials.append(white)
    logo.location = (0.145, -0.207, 1.385)
    logo.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = logo
    logo.select_set(True)
    bpy.ops.object.convert(target="MESH")
    logo = bpy.context.active_object
    logo.name = "Mounir_1122_Logo"
    logo.data.name = "Mounir_1122_Logo"
    logo.select_set(False)
    return [collar, logo]


def join_polo_details(
    mesh: bpy.types.Object,
    details: list[bpy.types.Object],
) -> list[str]:
    """Join details into the skinned source mesh and weight them to the chest.

    Keeping the details in the source mesh avoids fragile bone-parent transforms
    on FBX armatures with a 0.01 object scale. Blender extends every facial shape
    key with unchanged coordinates for the joined vertices.
    """
    names = [obj.name for obj in details]
    first_new_vertex = len(mesh.data.vertices)
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    for obj in details:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.join()
    chest = mesh.vertex_groups.get("spine_03")
    if chest is None:
        raise RuntimeError("RocketBox character has no spine_03 vertex group")
    chest.add(
        list(range(first_new_vertex, len(mesh.data.vertices))),
        1.0,
        "REPLACE",
    )
    return names


def animation_source(source_root: Path, family: str, filename: str) -> Path:
    folder = {
        "static": "all_animations_max_motextr_static",
        "xy": "all_animations_max_motextr_xy",
        "xyz": "all_animations_max_motextr_xyz",
    }[family]
    return source_root / "Assets/Animations" / folder / filename


def import_action(
    source: Path,
    name: str,
    target_armature: bpy.types.Object,
) -> bpy.types.Action:
    before_actions = set(bpy.data.actions)
    imported = import_fbx(source)
    source_armature = armature_from(imported)
    source_action = (
        source_armature.animation_data.action
        if source_armature.animation_data
        else None
    )
    if source_action is None:
        raise RuntimeError(f"RocketBox animation has no armature action: {source}")

    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    target_armature.animation_data_create()
    target_armature.animation_data.action = action

    constrained = 0
    for source_bone in source_armature.pose.bones:
        target_name = SOURCE_BONES.get(source_bone.name, source_bone.name)
        target_bone = target_armature.pose.bones.get(target_name)
        if target_bone is None:
            continue
        rotation = target_bone.constraints.new("COPY_ROTATION")
        rotation.name = "RocketBox motion retarget"
        rotation.target = source_armature
        rotation.subtarget = source_bone.name
        rotation.target_space = "POSE"
        rotation.owner_space = "POSE"
        rotation.mix_mode = "REPLACE"
        constrained += 1
        if target_name == "pelvis":
            location = target_bone.constraints.new("COPY_LOCATION")
            location.name = "RocketBox root motion retarget"
            location.target = source_armature
            location.subtarget = source_bone.name
            location.target_space = "POSE"
            location.owner_space = "POSE"

    if constrained < 75:
        raise RuntimeError(f"Only {constrained} RocketBox bones could be retargeted")
    first, last = (round(value) for value in source_action.frame_range)
    bpy.context.scene.frame_start = first
    bpy.context.scene.frame_end = last
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    target_armature.select_set(True)
    bpy.context.view_layer.objects.active = target_armature
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.nla.bake(
        frame_start=first,
        frame_end=last,
        only_selected=True,
        visual_keying=True,
        clear_constraints=True,
        use_current_action=True,
        clean_curves=True,
        bake_types={"POSE"},
    )
    bpy.ops.object.mode_set(mode="OBJECT")

    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    for source_data in set(bpy.data.actions) - before_actions:
        if source_data != action:
            bpy.data.actions.remove(source_data)
    return action


def save_report(
    target: Path,
    mesh: bpy.types.Object,
    armature: bpy.types.Object,
    shape_keys: list[str],
    actions: list[bpy.types.Action],
    polo_faces: int,
    branded_objects: list[str],
) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(
            {
                "source": "Microsoft-Rocketbox/Male_Adult_16_facial",
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "geometryCreated": True,
                "sourceGeometryPreserved": True,
                "poloFaces": polo_faces,
                "brandedObjects": branded_objects,
                "vertices": len(mesh.data.vertices),
                "bones": len(armature.data.bones),
                "shapeKeys": shape_keys,
                "animations": {
                    action.name: {
                        "start": action.frame_range[0],
                        "end": action.frame_range[1],
                    }
                    for action in actions
                },
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


def main() -> None:
    options = arguments()
    clear_scene()
    model = (
        options.source_root
        / "Assets/Avatars/Adults/Male_Adult_16/Export/Male_Adult_16_facial.fbx"
    )
    imported = import_fbx(model)
    armature = armature_from(imported)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one RocketBox character mesh, found {len(meshes)}")
    mesh = meshes[0]
    armature.name = "Armature"
    armature.data.name = "Mounir_Realistic_Rig"
    mesh.name = "Mounir_Realistic_1122_Polo"
    mesh.data.name = "Mounir_Realistic_1122_Polo"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    rename_body_bones(armature)
    add_runtime_root(armature)
    shape_keys = normalize_shape_keys(mesh)
    body_normal = configure_materials(options.source_root)
    polo_faces = configure_polo_material(mesh, body_normal)
    branded_objects = join_polo_details(mesh, create_polo_details())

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
    save_report(
        options.report,
        mesh,
        armature,
        shape_keys,
        actions,
        polo_faces,
        branded_objects,
    )
    print(f"Built realistic Mounir: {options.output}")


if __name__ == "__main__":
    main()
