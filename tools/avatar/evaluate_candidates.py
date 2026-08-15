"""Render licensed MakeHuman suit candidates on the canonical Mounir body."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    apply_makehuman_material,
    clear_scene,
    extract_candidate,
    find_armature,
    find_body,
    fit_static_garment,
    import_glb,
    import_obj,
    mesh_metrics,
    require_canonical_skeleton,
    save_json,
    temporary_directory,
    world_bounds,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--candidate", action="append", required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def setup_render(output: Path, view: str) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 520
    scene.render.resolution_y = 680
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.world.color = (0.018, 0.024, 0.042)
    scene.render.filepath = str(output)

    floor = bpy.data.meshes.new("EvaluationFloor")
    floor_obj = bpy.data.objects.new("EvaluationFloor", floor)
    bpy.context.collection.objects.link(floor_obj)
    floor.from_pydata([(-2, -2, 0), (2, -2, 0), (2, 2, 0), (-2, 2, 0)], [], [(0, 1, 2, 3)])
    floor.update()
    floor_material = bpy.data.materials.new("EvaluationFloorMaterial")
    floor_material.diffuse_color = (0.026, 0.035, 0.06, 1)
    floor_obj.data.materials.append(floor_material)

    target = Vector((0, 0, 0.90))
    locations = {
        "front": Vector((0, -4.1, 1.08)),
        "side": Vector((4.1, 0, 1.08)),
        "back": Vector((0, 4.1, 1.08)),
    }
    camera_data = bpy.data.cameras.new("EvaluationCamera")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 2.05
    camera = bpy.data.objects.new("EvaluationCamera", camera_data)
    bpy.context.collection.objects.link(camera)
    camera.location = locations[view]
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera

    for name, location, energy, size in (
        ("Key", (-2.5, -3.0, 3.8), 1100, 3.0),
        ("Fill", (2.5, -2.0, 2.6), 700, 3.5),
        ("Rim", (0.0, 2.6, 3.2), 1000, 2.2),
    ):
        light_data = bpy.data.lights.new(name, "AREA")
        light_data.energy = energy
        light_data.shape = "DISK"
        light_data.size = size
        light = bpy.data.objects.new(name, light_data)
        bpy.context.collection.objects.link(light)
        light.location = location
        light.rotation_euler = (target - light.location).to_track_quat("-Z", "Y").to_euler()


def main() -> None:
    args = parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    results = []
    with temporary_directory("1122-suit-evaluation-") as temporary:
        temp_root = Path(temporary)
        for candidate in args.candidate:
            clear_scene()
            import_glb(args.base)
            armature = find_armature()
            body = find_body()
            require_canonical_skeleton(armature)
            armature.data.pose_position = "REST"
            bpy.context.scene.frame_set(0)
            bpy.context.view_layer.update()
            folder = temp_root / candidate
            obj_path = extract_candidate(args.archive, candidate, folder)
            imported = import_obj(obj_path)
            garments = [obj for obj in imported if obj.type == "MESH"]
            if len(garments) != 1:
                raise RuntimeError(f"{candidate}: expected one garment mesh, found {len(garments)}")
            garment = garments[0]
            garment.name = f"Candidate_{candidate}"
            fit = fit_static_garment(garment, armature)
            apply_makehuman_material(garment, folder, f"CandidateMaterial_{candidate}")
            lower, upper = world_bounds([garment])
            for view in ("front", "side", "back"):
                output = args.output / f"{candidate}-{view}.png"
                setup_render(output, view)
                bpy.ops.render.render(write_still=True)
                # Remove only the evaluation camera/lights/floor before next view.
                for obj in list(bpy.context.scene.objects):
                    if obj.name.startswith(("Evaluation", "Key", "Fill", "Rim")):
                        bpy.data.objects.remove(obj, do_unlink=True)
            results.append({
                "id": candidate,
                "sourceMetrics": mesh_metrics([garment]),
                "fittedBounds": {"min": list(lower), "max": list(upper)},
                "fit": fit,
                "renders": [f"{candidate}-{view}.png" for view in ("front", "side", "back")],
            })
    save_json(args.output / "evaluation.json", {"candidates": results})
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
