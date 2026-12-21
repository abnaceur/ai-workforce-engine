"""Build one production 1122 worker from a facial Microsoft RocketBox source."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_realistic_mounir import (
    ANIMATIONS,
    add_runtime_root,
    animation_source,
    armature_from,
    clear_scene,
    configure_material,
    import_action,
    import_fbx,
    load_image,
    normalize_shape_keys,
    rename_body_bones,
)


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--texture-prefix", required=True)
    parser.add_argument("--avatar-id", required=True)
    parser.add_argument("--display-name", required=True)
    parser.add_argument("--appearance", required=True)
    parser.add_argument("--outfit", required=True)
    parser.add_argument("--blend", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def source_directory(root: Path, source: str) -> Path:
    category = "Professions" if "_Female_" in source and source.startswith("Business_") else "Adults"
    return root / f"Assets/Avatars/{category}/{source}"


def configure_source_materials(options: argparse.Namespace, directory: Path) -> None:
    cache = options.source_root.parent / f"rocketbox-derived/{options.avatar_id}-textures"
    regions = ["body", "head"]
    regions.extend(
        path.name.removeprefix(f"{options.texture_prefix}_").removesuffix("_color.tga")
        for path in sorted((directory / "Textures").glob(f"{options.texture_prefix}_*_color.tga"))
        if path.name
        not in {
            f"{options.texture_prefix}_body_color.tga",
            f"{options.texture_prefix}_head_color.tga",
            f"{options.texture_prefix}_opacity_color.tga",
        }
        and path.with_name(path.name.replace("_color.tga", "_normal.tga")).is_file()
    )
    for region in regions:
        authored_color = (
            options.blend.parent.parent
            / "source"
            / "design"
            / f"{options.texture_prefix}_{region}_color.png"
        )
        color = load_image(
            authored_color
            if authored_color.is_file()
            else directory
            / "Textures"
            / f"{options.texture_prefix}_{region}_color.tga",
            cache,
            f"{options.avatar_id}_{region}_color",
            "sRGB",
            1024,
        )
        normal = load_image(
            directory / "Textures" / f"{options.texture_prefix}_{region}_normal.tga",
            cache,
            f"{options.avatar_id}_{region}_normal",
            "Non-Color",
            1024,
        )
        material = bpy.data.materials.get(f"{options.texture_prefix}_{region}")
        if material is None:
            raise RuntimeError(f"RocketBox material is missing: {region}")
        configure_material(material, color, normal)
        if options.avatar_id == "amara-africa" and region == "head":
            nodes = material.node_tree.nodes
            principled = nodes.get("Principled BSDF")
            color_texture = next(
                node
                for node in nodes
                if node.type == "TEX_IMAGE" and node.image == color
            )
            material.node_tree.links.remove(principled.inputs["Base Color"].links[0])
            tint = nodes.new("ShaderNodeMixRGB")
            tint.name = "Amara_Deep_Brown_Skin_Tint"
            tint.blend_type = "MULTIPLY"
            tint.inputs[0].default_value = 1
            tint.inputs[2].default_value = (0.55, 0.34, 0.24, 1)
            material.node_tree.links.new(color_texture.outputs["Color"], tint.inputs[1])
            material.node_tree.links.new(tint.outputs["Color"], principled.inputs["Base Color"])
    opacity_path = directory / "Textures" / f"{options.texture_prefix}_opacity_color.tga"
    opacity_material = bpy.data.materials.get(f"{options.texture_prefix}_opacity")
    if opacity_path.is_file() and opacity_material is not None:
        image = load_image(
            opacity_path,
            cache,
            f"{options.avatar_id}_opacity_color",
            "sRGB",
            1024,
        )
        opacity_material.use_nodes = True
        opacity_material.blend_method = "HASHED"
        nodes = opacity_material.node_tree.nodes
        nodes.clear()
        output = nodes.new("ShaderNodeOutputMaterial")
        principled = nodes.new("ShaderNodeBsdfPrincipled")
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = image
        principled.inputs["Roughness"].default_value = 0.62
        opacity_material.node_tree.links.new(texture.outputs["Color"], principled.inputs["Base Color"])
        opacity_material.node_tree.links.new(texture.outputs["Alpha"], principled.inputs["Alpha"])
        opacity_material.node_tree.links.new(principled.outputs["BSDF"], output.inputs["Surface"])


def main() -> None:
    options = arguments()
    clear_scene()
    directory = source_directory(options.source_root, options.source)
    imported = import_fbx(directory / "Export" / f"{options.source}_facial.fbx")
    armature = armature_from(imported)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one character mesh, found {len(meshes)}")
    mesh = meshes[0]
    armature.name = "Armature"
    armature.data.name = f"{options.avatar_id}_Rig"
    mesh.name = f"{options.avatar_id}_Character"
    mesh.data.name = f"{options.avatar_id}_Character"

    if armature.animation_data:
        armature.animation_data.action = None
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    shape_keys = normalize_shape_keys(mesh)
    configure_source_materials(options, directory)
    rename_body_bones(armature)
    add_runtime_root(armature)
    actions = [
        import_action(animation_source(options.source_root, family, filename), name, armature)
        for name, (family, filename) in ANIMATIONS.items()
    ]
    armature.animation_data_create()
    armature.animation_data.action = bpy.data.actions["Idle_Loop"]

    for obj in bpy.context.scene.objects:
        obj.select_set(obj in {armature, mesh})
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
    options.report.parent.mkdir(parents=True, exist_ok=True)
    options.report.write_text(
        json.dumps(
            {
                "source": f"Microsoft-Rocketbox/{options.source}_facial",
                "sourceCommit": "0943055db6ec570bcef9f2c8b41c9e5467c808f9",
                "license": "MIT",
                "name": options.display_name,
                "appearance": options.appearance,
                "outfit": options.outfit,
                "shapeKeys": shape_keys,
                "animations": [action.name for action in actions],
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"Built {options.display_name}: {options.output}")


if __name__ == "__main__":
    main()
