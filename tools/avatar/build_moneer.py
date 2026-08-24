"""Build the production Moneer avatar from RocketBox Male_Adult_21.

The source is a complete bearded Arab character in a white thobe. This adapter
preserves its authored clothing and appearance while normalizing the rig,
facial morphs, textures, and animations for the 1122 web runtime.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_realistic_mounir import (
    ANIMATIONS,
    add_runtime_root,
    animation_source,
    arguments,
    armature_from,
    clear_scene,
    configure_material,
    import_action,
    import_fbx,
    load_image,
    normalize_shape_keys,
    rename_body_bones,
)


SOURCE_CHARACTER = "Male_Adult_21"
TEXTURE_PREFIX = "m251"


def configure_moneer_materials(source_root: Path) -> None:
    textures = source_root / f"Assets/Avatars/Adults/{SOURCE_CHARACTER}/Textures"
    cache = source_root.parent / "rocketbox-derived/moneer-textures"
    for region in ("body", "head", "keffiyeh"):
        color = load_image(
            textures / f"{TEXTURE_PREFIX}_{region}_color.tga",
            cache,
            f"Moneer_{region.title()}_Color",
            "sRGB",
            1024,
        )
        normal = load_image(
            textures / f"{TEXTURE_PREFIX}_{region}_normal.tga",
            cache,
            f"Moneer_{region.title()}_Normal",
            "Non-Color",
            1024,
        )
        material = bpy.data.materials.get(f"{TEXTURE_PREFIX}_{region}")
        if material is None:
            raise RuntimeError(f"RocketBox material is missing: {region}")
        configure_material(material, color, normal)


def save_report(
    target: Path,
    mesh: bpy.types.Object,
    armature: bpy.types.Object,
    shape_keys: list[str],
    actions: list[bpy.types.Action],
) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(
            {
                "source": f"Microsoft-Rocketbox/{SOURCE_CHARACTER}_facial",
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "sourceGeometryPreserved": True,
                "appearance": "Bearded Arab male in an authored white thobe",
                "outfits": ["white-thobe"],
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
        / f"Assets/Avatars/Adults/{SOURCE_CHARACTER}/Export/{SOURCE_CHARACTER}_facial.fbx"
    )
    imported = import_fbx(model)
    armature = armature_from(imported)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one RocketBox character mesh, found {len(meshes)}")
    mesh = meshes[0]
    armature.name = "Armature"
    armature.data.name = "Moneer_Realistic_Rig"
    mesh.name = "Moneer_White_Thobe"
    mesh.data.name = "Moneer_White_Thobe"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    rename_body_bones(armature)
    add_runtime_root(armature)
    shape_keys = normalize_shape_keys(mesh)
    configure_moneer_materials(options.source_root)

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
    save_report(options.report, mesh, armature, shape_keys, actions)
    print(f"Built Moneer white-thobe avatar: {options.output}")


if __name__ == "__main__":
    main()
