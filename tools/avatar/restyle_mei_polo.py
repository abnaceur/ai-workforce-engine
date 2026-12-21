"""Apply Mei's modeled polo details to an existing validated animated GLB."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_mei_1122 import create_logo, create_polo_collar
from build_realistic_mounir import clear_scene


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--blend", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def main() -> None:
    options = arguments()
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(options.input))
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise RuntimeError(f"Expected one armature, found {len(armatures)}")
    armature = armatures[0]

    for obj in list(bpy.context.scene.objects):
        if obj.name.startswith("Mei_1122_Tshirt_Logo") or obj.name.startswith(
            "Mei_1122_Polo_"
        ):
            bpy.data.objects.remove(obj, do_unlink=True)

    details = [create_polo_collar(armature), create_logo(armature)]
    selected = {armature, *details}
    selected.update(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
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
    print(f"Restyled Mei polo: {options.output}")


if __name__ == "__main__":
    main()
