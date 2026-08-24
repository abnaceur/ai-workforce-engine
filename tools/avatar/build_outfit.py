"""Deprecated pre-business-outfit builder retained for historical rebuilds.

Use ``build_mounir.py`` for the active complete-suit pipeline.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    apply_makehuman_material,
    apply_neck_skin_material,
    apply_white_shirt_materials,
    bind_automatic_weights,
    bind_semantic_shoe_weights,
    bind_semantic_suit_weights,
    clear_scene,
    extract_candidate,
    find_armature,
    find_body,
    fit_existing_shoes,
    fit_static_garment,
    import_glb,
    import_obj,
    mark_makehuman_sleeves,
    mask_covered_body,
    require_canonical_skeleton,
    save_json,
    separate_white_shirt_outfit,
    temporary_directory,
    validate_scene,
)


def args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--candidate", default="male_casualsuit06")
    parser.add_argument("--shoe-archive", type=Path, required=True)
    parser.add_argument("--shoe", default="shoes01")
    parser.add_argument("--blend", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def main() -> None:
    options = args()
    clear_scene()
    import_glb(options.base)
    armature = find_armature()
    body = find_body()
    require_canonical_skeleton(armature)
    armature.data.pose_position = "REST"
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()

    with temporary_directory("1122-mounir-outfit-") as temporary:
        folder = Path(temporary) / options.candidate
        source_obj = extract_candidate(options.archive, options.candidate, folder)
        imported = import_obj(source_obj)
        garment_meshes = [obj for obj in imported if obj.type == "MESH"]
        if len(garment_meshes) != 1:
            raise RuntimeError(f"Expected one suit mesh, found {len(garment_meshes)}")
        outfit = garment_meshes[0]
        outfit.name = "Outfit_Imported_Source"
        sleeve_vertices = mark_makehuman_sleeves(outfit)
        fit = fit_static_garment(outfit, armature)
        apply_white_shirt_materials(outfit)
        shirt, trousers = separate_white_shirt_outfit(outfit)
        shirt.scale.x *= 1.035
        shirt.scale.y *= 1.060
        bind_automatic_weights(shirt, armature)
        bind_semantic_suit_weights(trousers, armature)

    with temporary_directory("1122-mounir-shoes-") as temporary:
        folder = Path(temporary) / options.shoe
        source_obj = extract_candidate(options.shoe_archive, options.shoe, folder)
        imported = import_obj(source_obj)
        shoe_meshes = [obj for obj in imported if obj.type == "MESH"]
        if len(shoe_meshes) != 1:
            raise RuntimeError(f"Expected one shoe-pair mesh, found {len(shoe_meshes)}")
        shoes = shoe_meshes[0]
        shoes.name = "Outfit_Shoes"
        shoe_fit = fit_existing_shoes(shoes, armature)
        apply_makehuman_material(shoes, folder, "Mounir_Formal_Shoes_01")
        bind_semantic_shoe_weights(shoes, armature)

    masked_faces = mask_covered_body(body, short_sleeves=True)
    neck_skin_faces = apply_neck_skin_material(body)
    armature.data.pose_position = "POSE"
    bpy.context.scene.frame_set(0)
    report = validate_scene(("Outfit_White_Shirt_01", "Outfit_Smart_Trousers_01", "Outfit_Shoes"))
    report.update({
        "sourceAsset": options.candidate,
        "fit": fit,
        "sourceSleeveVertices": sleeve_vertices,
        "neckSkinFaces": neck_skin_faces,
        "shoeSourceAsset": options.shoe,
        "shoeFit": shoe_fit,
        "maskedBodyFaces": masked_faces,
        "license": "CC0-1.0",
    })

    options.blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(options.blend))
    options.output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(options.output),
        export_format="GLB",
        export_animations=True,
        export_skins=True,
        export_morph=True,
        export_yup=True,
        export_apply=False,
    )
    save_json(options.report, report)
    print(report)


if __name__ == "__main__":
    main()
