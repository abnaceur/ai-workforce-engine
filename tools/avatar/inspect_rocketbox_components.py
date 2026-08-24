"""Report loose geometry regions in a RocketBox character FBX."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def main() -> None:
    options = arguments()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(
        filepath=str(options.model),
        use_image_search=True,
        automatic_bone_orientation=False,
    )
    source = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    material_regions = []
    for material_index, material in enumerate(source.data.materials):
        polygons = [
            polygon
            for polygon in source.data.polygons
            if polygon.material_index == material_index
        ]
        vertex_indices = {index for polygon in polygons for index in polygon.vertices}
        coordinates = [
            source.matrix_world @ source.data.vertices[index].co
            for index in vertex_indices
        ]
        material_regions.append(
            {
                "material": material.name if material else None,
                "vertices": len(vertex_indices),
                "triangles": sum(max(0, len(face.vertices) - 2) for face in polygons),
                "min": [round(min(point[axis] for point in coordinates), 5) for axis in range(3)],
                "max": [round(max(point[axis] for point in coordinates), 5) for axis in range(3)],
            }
        )
    while source.data.shape_keys:
        source.shape_key_remove(source.data.shape_keys.key_blocks[-1])
    before = set(bpy.data.objects)
    bpy.ops.object.select_all(action="DESELECT")
    source.select_set(True)
    bpy.context.view_layer.objects.active = source
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.ops.object.mode_set(mode="OBJECT")
    regions = [
        source,
        *(obj for obj in bpy.data.objects if obj not in before and obj.type == "MESH"),
    ]
    report = []
    for region in regions:
        coordinates = [region.matrix_world @ vertex.co for vertex in region.data.vertices]
        report.append(
            {
                "vertices": len(region.data.vertices),
                "triangles": sum(max(0, len(face.vertices) - 2) for face in region.data.polygons),
                "materials": [
                    material.name if material else None
                    for material in region.data.materials
                ],
                "min": [round(min(point[axis] for point in coordinates), 5) for axis in range(3)],
                "max": [round(max(point[axis] for point in coordinates), 5) for axis in range(3)],
            }
        )
    report.sort(key=lambda item: item["triangles"], reverse=True)
    print(json.dumps({"materials": material_regions, "components": report}, indent=2))


if __name__ == "__main__":
    main()
