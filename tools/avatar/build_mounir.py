"""Build Mounir with an adapted existing MakeHuman business suit.

This pipeline never creates garment geometry. It imports the selected CC0 suit
and shoe meshes, adjusts their existing vertices, binds them to Mounir's
canonical armature, masks covered body faces in the derived character, and
exports the runtime GLB.
"""

from __future__ import annotations

import argparse
import sys
from contextlib import contextmanager
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    apply_makehuman_material,
    apply_neck_skin_material,
    bind_business_suit_regions,
    bind_semantic_shoe_weights,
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
    separate_business_suit_regions,
    temporary_directory,
    validate_scene,
)


DEFAULT_SUIT = "toigo_male_suit_3"
DEFAULT_SHOES = "shoes01"


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--suit-archive", type=Path)
    parser.add_argument("--suit-source", type=Path)
    parser.add_argument("--suit", default=DEFAULT_SUIT)
    parser.add_argument("--shoe-archive", type=Path)
    parser.add_argument("--shoe-source", type=Path)
    parser.add_argument("--shoe", default=DEFAULT_SHOES)
    parser.add_argument("--blend", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


@contextmanager
def candidate_source(
    direct: Path | None,
    archive: Path | None,
    candidate: str,
    temporary_prefix: str,
):
    if direct is not None:
        if not direct.is_file():
            raise RuntimeError(f"Preserved source file is missing: {direct}")
        yield direct.parent, direct
        return
    if archive is None:
        raise RuntimeError(f"{candidate} requires a preserved source file or source archive")
    with temporary_directory(temporary_prefix) as temporary:
        folder = Path(temporary) / candidate
        yield folder, extract_candidate(archive, candidate, folder)


def imported_mesh(path: Path, label: str) -> bpy.types.Object:
    meshes = [obj for obj in import_obj(path) if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one {label} mesh, found {len(meshes)}")
    return meshes[0]


def main() -> None:
    options = arguments()
    clear_scene()
    import_glb(options.base)
    armature = find_armature()
    body = find_body()
    require_canonical_skeleton(armature)
    armature.data.pose_position = "REST"
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()

    with candidate_source(
        options.suit_source,
        options.suit_archive,
        options.suit,
        "1122-mounir-business-suit-",
    ) as (folder, suit_source):
        suit = imported_mesh(suit_source, "business suit")
        suit.name = "Outfit_Business_Suit_01"
        sleeve_vertices = mark_makehuman_sleeves(suit)
        suit_fit = fit_static_garment(suit, armature)
        apply_makehuman_material(suit, folder, "Mounir_Business_Suit_01")
        suit_regions = separate_business_suit_regions(suit)
        bind_business_suit_regions(suit_regions, armature)

    with candidate_source(
        options.shoe_source,
        options.shoe_archive,
        options.shoe,
        "1122-mounir-business-shoes-",
    ) as (folder, shoe_source):
        shoes = imported_mesh(shoe_source, "shoe pair")
        shoes.name = "Outfit_Business_Shoes_01"
        shoe_fit = fit_existing_shoes(shoes, armature)
        apply_makehuman_material(shoes, folder, "Mounir_Business_Shoes_01")
        bind_semantic_shoe_weights(shoes, armature)

    masked_faces = mask_covered_body(body)
    neck_skin_faces = apply_neck_skin_material(body)
    armature.data.pose_position = "POSE"
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()

    garment_names = tuple(
        region.name
        for kind in ("jacket", "trousers", "shirt", "tie", "details")
        for region in suit_regions[kind]
    ) + ("Outfit_Business_Shoes_01",)
    report = validate_scene(garment_names)
    report.update(
        {
            "sourceAsset": options.suit,
            "sourceSleeveVertices": sleeve_vertices,
            "suitFit": suit_fit,
            "shoeSourceAsset": options.shoe,
            "shoeFit": shoe_fit,
            "maskedBodyFaces": masked_faces,
            "neckSkinFaces": neck_skin_faces,
            "license": "CC0-1.0",
            "garmentGeometryCreated": False,
        }
    )

    options.blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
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
