"""Inspect a Microsoft RocketBox FBX before adapting it for the web runtime."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--frame-progress", type=float, default=0.25)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def main() -> None:
    options = arguments()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.fbx(filepath=str(options.model), use_image_search=True)

    armature = next((obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"), None)
    pose_sample = None
    if armature and armature.animation_data and armature.animation_data.action:
        action = armature.animation_data.action
        first, last = action.frame_range
        bpy.context.scene.frame_set(round(first + (last - first) * options.frame_progress))
        bpy.context.view_layer.update()
        pose_sample = {
            bone_name: [round(value, 5) for value in (armature.matrix_world @ bone.matrix).translation]
            for bone_name in ("Bip01 L Hand", "Bip01 R Hand")
            if (bone := armature.pose.bones.get(bone_name)) is not None
        }

    report: dict[str, object] = {
        "objects": [],
        "actions": [action.name for action in bpy.data.actions],
        "poseSample": pose_sample,
    }
    objects = report["objects"]
    assert isinstance(objects, list)
    for obj in bpy.context.scene.objects:
        entry: dict[str, object] = {
            "name": obj.name,
            "type": obj.type,
            "dimensions": [round(value, 5) for value in obj.dimensions],
        }
        if obj.type == "ARMATURE":
            entry["bones"] = [bone.name for bone in obj.data.bones]
        if obj.type == "MESH":
            entry["vertices"] = len(obj.data.vertices)
            entry["materials"] = [slot.material.name if slot.material else None for slot in obj.material_slots]
            if obj.data.shape_keys:
                entry["shapeKeys"] = [key.name for key in obj.data.shape_keys.key_blocks]
        objects.append(entry)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
