"""Render deterministic Mounir regression views from a production blend or GLB."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--blend", type=Path)
    source.add_argument("--glb", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--only",
        action="append",
        help="Render only the named shot; may be supplied more than once.",
    )
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def tracked_rotation(origin: Vector, target: Vector):
    return (target - origin).to_track_quat("-Z", "Y").to_euler()


def setup_studio() -> tuple[bpy.types.Object, bpy.types.Object]:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 420
    scene.render.resolution_y = 560
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = True
    scene.view_settings.look = "AgX - Medium High Contrast"

    camera_data = bpy.data.cameras.new("RegressionCamera")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 2.05
    camera = bpy.data.objects.new("RegressionCamera", camera_data)
    bpy.context.collection.objects.link(camera)
    scene.camera = camera

    target = bpy.data.objects.new("RegressionTarget", None)
    bpy.context.collection.objects.link(target)
    target.location = (0, 0, 0.9)

    for name, location, energy, size in (
        ("RegressionKey", (-2.4, -3.0, 3.7), 1050, 3.0),
        ("RegressionFill", (2.4, -2.0, 2.7), 650, 3.0),
        ("RegressionRim", (0.0, 2.5, 3.1), 950, 2.2),
    ):
        data = bpy.data.lights.new(name, "AREA")
        data.energy = energy
        data.size = size
        light = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(light)
        light.location = location
        light.rotation_euler = tracked_rotation(light.location, target.location)
    return camera, target


def set_action(armature: bpy.types.Object, name: str, progress: float) -> None:
    armature.data.pose_position = "POSE"
    action = bpy.data.actions.get(name)
    if action is None:
        raise RuntimeError(f"Required validation action {name!r} is missing")
    if armature.animation_data is None:
        armature.animation_data_create()
    armature.animation_data.action = action
    first, last = action.frame_range
    bpy.context.scene.frame_set(round(first + (last - first) * progress))
    bpy.context.view_layer.update()


def apply_validation_pose(armature: bpy.types.Object, name: str) -> None:
    """Apply runtime-style additive bones after evaluating the source clip."""
    if name != "arms-raised":
        return
    # The canonical rest pose is a true T-pose. It is the deterministic
    # maximum-shoulder-elevation garment stress pose and avoids guessing local
    # Euler axes for different source rigs.
    armature.data.pose_position = "REST"
    bpy.context.view_layer.update()


def apply_facial_pose(mesh: bpy.types.Object, name: str) -> None:
    """Exercise native RocketBox speech and ARKit morphs in key snapshots."""
    if mesh.data.shape_keys is None:
        raise RuntimeError("Production character has no facial shape keys")
    for key in mesh.data.shape_keys.key_blocks[1:]:
        key.value = 0
    poses = {
        "upper-body": {"mouthSmileLeft": 0.22, "mouthSmileRight": 0.22},
        "thinking": {"browInnerUp": 0.20, "browDownLeft": 0.10},
        "speaking": {"viseme_aa": 0.58},
        "agree": {"mouthSmileLeft": 0.42, "mouthSmileRight": 0.42},
        "success": {
            "mouthSmileLeft": 0.68,
            "mouthSmileRight": 0.68,
            "jawOpen": 0.08,
        },
        "talk": {"viseme_E": 0.52},
    }
    for key_name, value in poses.get(name, {}).items():
        key = mesh.data.shape_keys.key_blocks.get(key_name)
        if key is None:
            raise RuntimeError(f"Required validation morph {key_name!r} is missing")
        key.value = value


def apply_manual_pose(armature: bpy.types.Object, name: str):
    """Apply deterministic IK stress poses to the existing canonical rig."""
    if armature.animation_data is not None:
        armature.animation_data.action = None
    armature.data.pose_position = "POSE"
    for bone in armature.pose.bones:
        bone.matrix_basis.identity()
    created = []
    constraints = []

    def hand_target(bone_name: str, location: tuple[float, float, float]) -> None:
        target = bpy.data.objects.new(f"ValidationTarget_{bone_name}", None)
        bpy.context.collection.objects.link(target)
        target.location = location
        constraint = armature.pose.bones[bone_name].constraints.new("IK")
        constraint.target = target
        constraint.chain_count = 3
        constraint.iterations = 80
        created.append(target)
        constraints.append((armature.pose.bones[bone_name], constraint))

    poses = {
        "raise-left-arm": {"hand_l": (0.28, -0.02, 2.03), "hand_r": (-0.62, -0.02, 0.92)},
        "raise-right-arm": {"hand_l": (0.62, -0.02, 0.92), "hand_r": (-0.28, -0.02, 2.03)},
        "raise-both-arms": {"hand_l": (0.30, -0.02, 2.10), "hand_r": (-0.30, -0.02, 2.10)},
        "arms-forward": {"hand_l": (0.34, -0.62, 1.38), "hand_r": (-0.34, -0.62, 1.38)},
        "cross-arms": {"hand_l": (-0.27, -0.30, 1.28), "hand_r": (0.27, -0.30, 1.22)},
        "elbows-fully-bent": {"hand_l": (0.28, -0.28, 1.48), "hand_r": (-0.28, -0.28, 1.48)},
        "wave": {"hand_l": (0.54, -0.05, 1.88), "hand_r": (-0.62, -0.02, 0.92)},
    }
    if name in poses:
        for bone_name, location in poses[name].items():
            hand_target(bone_name, location)
    elif name == "arms-sideways":
        armature.data.pose_position = "REST"
    elif name in {"turn-left", "turn-right", "torso-rotation", "torso-bending"}:
        bone = armature.pose.bones["spine_02"]
        bone.rotation_mode = "QUATERNION"
        if name == "turn-left":
            bone.rotation_quaternion = Quaternion((0, 1, 0), 0.42)
        elif name == "turn-right":
            bone.rotation_quaternion = Quaternion((0, 1, 0), -0.42)
        elif name == "torso-rotation":
            bone.rotation_quaternion = Quaternion((0, 1, 0), 0.72)
        else:
            bone.rotation_quaternion = Quaternion((1, 0, 0), 0.48)
    bpy.context.view_layer.update()

    def cleanup() -> None:
        for bone, constraint in constraints:
            bone.constraints.remove(constraint)
        for target in created:
            bpy.data.objects.remove(target, do_unlink=True)

    return cleanup


def main() -> None:
    options = arguments()
    if options.blend:
        bpy.ops.wm.open_mainfile(filepath=str(options.blend))
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(options.glb))
    options.output.mkdir(parents=True, exist_ok=True)
    armature = next((obj for obj in bpy.data.objects if obj.type == "ARMATURE"), None)
    if armature is None:
        raise RuntimeError("Production blend has no armature")
    mesh = next(
        (
            obj
            for obj in bpy.data.objects
            if obj.type == "MESH" and obj.data.shape_keys is not None
        ),
        None,
    )
    if mesh is None:
        raise RuntimeError("Production blend has no facial mesh")
    armature.data.pose_position = "POSE"
    camera, target = setup_studio()

    shots = (
        ("front", "Idle_Loop_Armature", 0.25, None, (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("back", "Idle_Loop_Armature", 0.25, None, (0, 4.0, 1.05), (0, 0, 0.90), 2.05),
        ("left", "Idle_Loop_Armature", 0.25, None, (-4.0, 0, 1.05), (0, 0, 0.90), 2.05),
        ("right", "Idle_Loop_Armature", 0.25, None, (4.0, 0, 1.05), (0, 0, 0.90), 2.05),
        ("three-quarter-front", "Idle_Loop_Armature", 0.25, None, (2.7, -3.0, 1.10), (0, 0, 0.92), 2.05),
        ("upper-body", "Idle_Talking_Loop_Armature", 0.45, None, (0, -4.0, 1.36), (0, 0, 1.32), 1.10),
        ("thinking", "Thinking_Armature", 0.65, None, (0, -4.0, 1.36), (0, 0, 1.32), 1.10),
        ("speaking", "Idle_Talking_Loop_Armature", 0.70, None, (0, -4.0, 1.20), (0, 0, 1.05), 1.65),
        ("agree", "Agree_Armature", 0.45, None, (0, -4.0, 1.20), (0, 0, 1.05), 1.65),
        ("sitting", "Sitting_Idle_Loop_Armature", 0.50, None, (0, -4.0, 0.95), (0, 0, 0.78), 1.85),
        ("presentation", "Interact_Armature", 0.55, None, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("success", "Success_Armature", 0.80, None, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("arms-raised", "Interact_Armature", 0.25, None, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("walk", "Walk_Formal_Loop_Armature", 0.45, None, (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("idle", "Idle_Loop_Armature", 0.25, None, (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("turn-left", None, 0.0, "turn-left", (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("turn-right", None, 0.0, "turn-right", (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("stand", "Sitting_Exit_Armature", 0.90, None, (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("raise-left-arm", None, 0.0, "raise-left-arm", (0, -4.0, 1.12), (0, 0, 1.00), 2.20),
        ("raise-right-arm", None, 0.0, "raise-right-arm", (0, -4.0, 1.12), (0, 0, 1.00), 2.20),
        ("raise-both-arms", None, 0.0, "raise-both-arms", (0, -4.0, 1.18), (0, 0, 1.08), 2.35),
        ("cross-arms", None, 0.0, "cross-arms", (0, -4.0, 1.12), (0, 0, 1.00), 1.95),
        ("point", "Interact_Armature", 0.55, None, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("wave", None, 0.0, "wave", (0, -4.0, 1.12), (0, 0, 1.00), 2.10),
        ("talk", "Idle_Talking_Loop_Armature", 0.70, None, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("arms-above-head", None, 0.0, "raise-both-arms", (0, -4.0, 1.18), (0, 0, 1.08), 2.35),
        ("arms-forward", None, 0.0, "arms-forward", (0, -4.0, 1.12), (0, 0, 1.00), 2.05),
        ("arms-sideways", None, 0.0, "arms-sideways", (0, -4.0, 1.12), (0, 0, 1.00), 2.05),
        ("elbows-fully-bent", None, 0.0, "elbows-fully-bent", (0, -4.0, 1.12), (0, 0, 1.00), 1.95),
        ("knees-bent", "Sitting_Enter_Armature", 0.45, None, (0, -4.0, 1.00), (0, 0, 0.82), 1.95),
        ("deep-sitting", "Sitting_Idle_Loop_Armature", 0.50, None, (0, -4.0, 0.95), (0, 0, 0.78), 1.85),
        ("torso-rotation", None, 0.0, "torso-rotation", (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("torso-bending", None, 0.0, "torso-bending", (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
    )
    selected_shots = (
        tuple(shot for shot in shots if shot[0] in options.only)
        if options.only
        else shots
    )
    for name, action, progress, manual_pose, camera_location, target_location, scale in selected_shots:
        cleanup = lambda: None
        if manual_pose is not None:
            cleanup = apply_manual_pose(armature, manual_pose)
        else:
            set_action(armature, action, progress)
            apply_validation_pose(armature, name)
        apply_facial_pose(mesh, name)
        camera.location = camera_location
        target.location = target_location
        camera.rotation_euler = tracked_rotation(camera.location, target.location)
        camera.data.ortho_scale = scale
        bpy.context.scene.render.filepath = str(options.output / f"{name}.png")
        bpy.ops.render.render(write_still=True)
        cleanup()
    print(f"Rendered {len(selected_shots)} validation baselines to {options.output}")


if __name__ == "__main__":
    main()
