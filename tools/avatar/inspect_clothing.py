"""Inspect connected regions in an existing clothing OBJ without altering it."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import clear_scene, import_obj, mesh_metrics, world_bounds  # noqa: E402


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--obj", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def main() -> None:
    options = arguments()
    clear_scene()
    meshes = [obj for obj in import_obj(options.obj) if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one imported mesh, found {len(meshes)}")
    source = meshes[0]
    before = set(bpy.data.objects)
    bpy.context.view_layer.objects.active = source
    source.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.ops.object.mode_set(mode="OBJECT")
    regions = [source, *[obj for obj in bpy.data.objects if obj not in before and obj.type == "MESH"]]
    report = []
    for index, region in enumerate(regions):
        lower, upper = world_bounds([region])
        report.append(
            {
                "region": index,
                **mesh_metrics([region]),
                "min": [round(value, 5) for value in lower],
                "max": [round(value, 5) for value in upper],
            }
        )
    report.sort(key=lambda item: item["triangles"], reverse=True)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
