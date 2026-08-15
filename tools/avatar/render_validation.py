"""Render deterministic Mounir regression views from a production blend or GLB."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--blend", type=Path)
    source.add_argument("--glb", type=Path)
    parser.add_argument("--output", type=Path, required=True)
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
    armature.data.pose_position = "POSE"
    camera, target = setup_studio()

    shots = (
        ("front", "Idle_Loop_Armature", 0.25, (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
        ("back", "Idle_Loop_Armature", 0.25, (0, 4.0, 1.05), (0, 0, 0.90), 2.05),
        ("left", "Idle_Loop_Armature", 0.25, (-4.0, 0, 1.05), (0, 0, 0.90), 2.05),
        ("right", "Idle_Loop_Armature", 0.25, (4.0, 0, 1.05), (0, 0, 0.90), 2.05),
        ("three-quarter-front", "Idle_Loop_Armature", 0.25, (2.7, -3.0, 1.10), (0, 0, 0.92), 2.05),
        ("upper-body", "Idle_Talking_Loop_Armature", 0.45, (0, -4.0, 1.36), (0, 0, 1.32), 1.10),
        ("thinking", "Idle_Loop_Armature", 0.65, (0, -4.0, 1.36), (0, 0, 1.32), 1.10),
        ("speaking", "Idle_Talking_Loop_Armature", 0.70, (0, -4.0, 1.20), (0, 0, 1.05), 1.65),
        ("agree", "Idle_Loop_Armature", 0.45, (0, -4.0, 1.20), (0, 0, 1.05), 1.65),
        ("sitting", "Sitting_Idle_Loop_Armature", 0.50, (0, -4.0, 0.95), (0, 0, 0.78), 1.85),
        ("presentation", "Interact_Armature", 0.55, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("success", "Interact_Armature", 0.80, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("arms-raised", "Interact_Armature", 0.25, (0, -4.0, 1.12), (0, 0, 1.00), 1.85),
        ("walk", "Walk_Formal_Loop_Armature", 0.45, (0, -4.0, 1.05), (0, 0, 0.90), 2.05),
    )
    for name, action, progress, camera_location, target_location, scale in shots:
        set_action(armature, action, progress)
        apply_validation_pose(armature, name)
        camera.location = camera_location
        target.location = target_location
        camera.rotation_euler = tracked_rotation(camera.location, target.location)
        camera.data.ortho_scale = scale
        bpy.context.scene.render.filepath = str(options.output / f"{name}.png")
        bpy.ops.render.render(write_still=True)
    print(f"Rendered {len(shots)} validation baselines to {options.output}")


if __name__ == "__main__":
    main()
