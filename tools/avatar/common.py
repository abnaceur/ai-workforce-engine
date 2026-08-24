"""Shared Blender helpers for adapting existing clothing assets to Mounir.

This module intentionally contains no garment generation. It only imports,
transforms, weights, validates, and exports geometry from licensed source files.
"""

from __future__ import annotations

import json
import math
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Iterable

import bpy
import bmesh
from mathutils import Vector


REQUIRED_BONES = (
    "root", "pelvis", "spine_01", "spine_03", "neck_01", "Head",
    "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
    "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
    "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r",
)


def smoothstep(edge0: float, edge1: float, value: float) -> float:
    t = max(0.0, min(1.0, (value - edge0) / max(edge1 - edge0, 1e-6)))
    return t * t * (3.0 - 2.0 * t)


def cli_args() -> list[str]:
    """Return arguments appearing after Blender's ``--`` separator."""
    return sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials,
                       bpy.data.images, bpy.data.actions, bpy.data.cameras,
                       bpy.data.lights):
        for block in list(collection):
            if block.users == 0:
                collection.remove(block)


def import_glb(path: Path) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [obj for obj in bpy.data.objects if obj not in before]


def import_obj(path: Path) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    # MakeHuman OBJ files are Y-up with their front facing -Z. Blender's modern
    # importer converts this into the repository's Z-up authoring space.
    bpy.ops.wm.obj_import(
        filepath=str(path),
        forward_axis="NEGATIVE_Z",
        up_axis="Y",
    )
    return [obj for obj in bpy.data.objects if obj not in before]


def mark_makehuman_sleeves(garment: bpy.types.Object) -> int:
    """Record source A-pose sleeve vertices before proportional fitting.

    The marker is weighting metadata only; it does not add or alter geometry.
    """
    group = garment.vertex_groups.get("1122_SourceSleeve") or garment.vertex_groups.new(name="1122_SourceSleeve")
    indices = []
    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        # Formal MakeHuman suit sleeves end slightly below source Z=2.5. The
        # authored trouser region ends below Z=1.82, so Z=2.0 captures complete
        # sleeves without rotating trouser vertices into the T-pose.
        if abs(world.x) > 1.2 and world.z > 2.0:
            indices.append(vertex.index)
    if indices:
        group.add(indices, 1.0, "REPLACE")
    return len(indices)


def find_armature() -> bpy.types.Object:
    armatures = [obj for obj in bpy.data.objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise RuntimeError(f"Expected one canonical armature, found {len(armatures)}")
    return armatures[0]


def find_body() -> bpy.types.Object:
    matches = [obj for obj in bpy.data.objects if obj.type == "MESH" and "superhero" in obj.name.lower()]
    if len(matches) != 1:
        raise RuntimeError(f"Expected one Mounir body mesh, found {len(matches)}")
    return matches[0]


def world_bounds(objects: Iterable[bpy.types.Object]) -> tuple[Vector, Vector]:
    points: list[Vector] = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        points.extend(obj.matrix_world @ vertex.co for vertex in obj.data.vertices)
    if not points:
        raise RuntimeError("No mesh bounds available")
    return (
        Vector((min(point.x for point in points), min(point.y for point in points), min(point.z for point in points))),
        Vector((max(point.x for point in points), max(point.y for point in points), max(point.z for point in points))),
    )


def mesh_metrics(objects: Iterable[bpy.types.Object]) -> dict[str, int]:
    meshes = [obj for obj in objects if obj.type == "MESH"]
    unique_materials = {
        material
        for obj in meshes
        for material in obj.data.materials
        if material is not None
    }
    return {
        "meshCount": len(meshes),
        "vertices": sum(len(obj.data.vertices) for obj in meshes),
        "triangles": sum(sum(max(0, len(poly.vertices) - 2) for poly in obj.data.polygons) for obj in meshes),
        "materials": len(unique_materials),
    }


def extract_candidate(archive: Path, candidate: str, output_dir: Path) -> Path:
    prefix = f"clothes/{candidate}/"
    output_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as source:
        members = [name for name in source.namelist() if name.startswith(prefix) and not name.endswith("/")]
        if not members:
            raise RuntimeError(f"Candidate {candidate!r} is not present in {archive}")
        for member in members:
            destination = output_dir / Path(member).name
            with source.open(member) as read, destination.open("wb") as write:
                shutil.copyfileobj(read, write)
    obj_files = list(output_dir.glob("*.obj"))
    if len(obj_files) != 1:
        raise RuntimeError(f"Expected one OBJ for {candidate}, found {len(obj_files)}")
    return obj_files[0]


def parse_makehuman_material(folder: Path) -> dict[str, str]:
    materials = list(folder.glob("*.mhmat"))
    result: dict[str, str] = {}
    if not materials:
        return result
    for raw_line in materials[0].read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw_line.strip()
        if not line or line.startswith(("#", "//")):
            continue
        parts = line.split(maxsplit=1)
        if len(parts) == 2:
            result[parts[0]] = parts[1]
    return result


def apply_makehuman_material(garment: bpy.types.Object, folder: Path, name: str) -> None:
    definition = parse_makehuman_material(folder)
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.diffuse_color = (0.035, 0.055, 0.10, 1.0)
    principled = material.node_tree.nodes.get("Principled BSDF")
    if principled is not None:
        principled.inputs["Metallic"].default_value = 0.0
        principled.inputs["Roughness"].default_value = 0.62

    def texture(key: str, colorspace: str):
        filename = definition.get(key)
        if not filename:
            return None
        path = folder / filename
        if not path.exists():
            return None
        image = bpy.data.images.load(str(path), check_existing=True)
        image.colorspace_settings.name = colorspace
        width, height = image.size
        if max(width, height) > 1024:
            scale = 1024 / max(width, height)
            image.scale(round(width * scale), round(height * scale))
        image.pack()
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        return node

    if principled is not None:
        diffuse = texture("diffuseTexture", "sRGB")
        if diffuse is not None:
            material.node_tree.links.new(diffuse.outputs["Color"], principled.inputs["Base Color"])
        normal = texture("normalmapTexture", "Non-Color") or texture("bumpmapTexture", "Non-Color")
        if normal is not None:
            normal_node = material.node_tree.nodes.new("ShaderNodeNormalMap")
            normal_node.inputs["Strength"].default_value = 0.45
            material.node_tree.links.new(normal.outputs["Color"], normal_node.inputs["Color"])
            material.node_tree.links.new(normal_node.outputs["Normal"], principled.inputs["Normal"])
    garment.data.materials.clear()
    garment.data.materials.append(material)


def apply_white_shirt_materials(garment: bpy.types.Object) -> None:
    """Style an imported shirt outfit without altering or generating geometry.

    ``male_casualsuit06`` contains one existing mesh for its shirt and trousers.
    The two source garment regions are separated by their waist-height faces and
    receive runtime PBR materials: a plain white shirt and restrained navy
    trousers. No source logo or previous black torso material is retained.
    """
    shirt = bpy.data.materials.new("Mounir_White_Shirt")
    shirt.use_nodes = True
    shirt.diffuse_color = (0.92, 0.94, 0.96, 1.0)
    shirt_principled = shirt.node_tree.nodes.get("Principled BSDF")
    if shirt_principled is not None:
        shirt_principled.inputs["Base Color"].default_value = (0.92, 0.94, 0.96, 1.0)
        shirt_principled.inputs["Metallic"].default_value = 0.0
        shirt_principled.inputs["Roughness"].default_value = 0.72

    trousers = bpy.data.materials.new("Mounir_Smart_Trousers")
    trousers.use_nodes = True
    trousers.diffuse_color = (0.035, 0.055, 0.085, 1.0)
    trousers_principled = trousers.node_tree.nodes.get("Principled BSDF")
    if trousers_principled is not None:
        trousers_principled.inputs["Base Color"].default_value = (0.035, 0.055, 0.085, 1.0)
        trousers_principled.inputs["Metallic"].default_value = 0.0
        trousers_principled.inputs["Roughness"].default_value = 0.68

    garment.data.materials.clear()
    garment.data.materials.append(shirt)
    garment.data.materials.append(trousers)
    for polygon in garment.data.polygons:
        center = sum(
            (garment.matrix_world @ garment.data.vertices[index].co for index in polygon.vertices),
            Vector(),
        ) / len(polygon.vertices)
        polygon.material_index = 0 if center.z >= 0.91 else 1


def separate_white_shirt_outfit(garment: bpy.types.Object) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Split imported source regions into independently fitted existing meshes."""
    before = set(bpy.data.objects)
    bpy.ops.object.select_all(action="DESELECT")
    garment.select_set(True)
    bpy.context.view_layer.objects.active = garment
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    regions = [garment, *[obj for obj in bpy.data.objects if obj not in before and obj.type == "MESH"]]

    shirt = next((
        obj for obj in regions
        if any(material and material.name == "Mounir_White_Shirt" for material in obj.data.materials)
    ), None)
    trousers = next((
        obj for obj in regions
        if any(material and material.name == "Mounir_Smart_Trousers" for material in obj.data.materials)
    ), None)
    if shirt is None or trousers is None or shirt == trousers:
        raise RuntimeError("Unable to separate the imported shirt and trouser regions")
    shirt.name = "Outfit_White_Shirt_01"
    trousers.name = "Outfit_Smart_Trousers_01"
    return shirt, trousers


def separate_business_suit_regions(garment: bpy.types.Object) -> dict[str, list[bpy.types.Object]]:
    """Separate and classify authored loose regions in a complete suit mesh.

    The selected MakeHuman suit is authored as one OBJ containing disconnected
    jacket, trouser, shirt, tie, cuff, and button regions. Separation preserves
    every source vertex, UV, face, and material; it only allows each existing
    region to receive suitable weights instead of stretching across bones.
    """
    before = set(bpy.data.objects)
    bpy.ops.object.select_all(action="DESELECT")
    garment.select_set(True)
    bpy.context.view_layer.objects.active = garment
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.ops.object.mode_set(mode="OBJECT")
    regions = [garment, *[obj for obj in bpy.data.objects if obj not in before and obj.type == "MESH"]]
    ranked = sorted(
        regions,
        key=lambda obj: sum(max(0, len(poly.vertices) - 2) for poly in obj.data.polygons),
        reverse=True,
    )
    if len(ranked) < 4:
        raise RuntimeError(f"Complete suit must contain jacket, trousers, shirt, and tie; found {len(ranked)} regions")
    # The remaining authored regions are the two sleeve cuffs, their six cuff
    # buttons, and the three central jacket buttons. They are deliberately
    # retained: the cuffs complete the jacket sleeves and are not optional
    # accessories. Binding them separately prevents bone heat from attracting
    # the small loose shells to fingers on Mounir's different rig.
    detail_regions = ranked[4:]
    result = {
        "jacket": [ranked[0]],
        "trousers": [ranked[1]],
        "shirt": [ranked[2]],
        "tie": [ranked[3]],
        "details": detail_regions,
        "removed": [],
    }
    names = {
        "jacket": "Outfit_Business_Jacket_01",
        "trousers": "Outfit_Business_Trousers_01",
        "shirt": "Outfit_Business_Shirt_01",
        "tie": "Outfit_Business_Tie_01",
    }
    for kind, name in names.items():
        result[kind][0].name = name
    for index, detail in enumerate(result["details"], start=1):
        detail.name = f"Outfit_Business_Detail_{index:02d}"
    return result


def canonical_anchor(armature: bpy.types.Object, bone_name: str, tail: bool = False) -> Vector:
    bone = armature.data.bones.get(bone_name)
    if bone is None:
        raise RuntimeError(f"Canonical bone {bone_name!r} is missing")
    return armature.matrix_world @ (bone.tail_local if tail else bone.head_local)


def fit_static_garment(garment: bpy.types.Object, armature: bpy.types.Object) -> dict[str, float]:
    """Perform a neutral, non-destructive proportional fit of imported geometry.

    The MakeHuman source is scaled between the Mounir floor and neck anchors.
    Sleeve reach and depth are adjusted proportionally; no topology is created.
    """
    marker = garment.vertex_groups.get("1122_SourceSleeve")
    source_sleeves = {
        vertex.index
        for vertex in garment.data.vertices
        if marker is not None and any(assignment.group == marker.index for assignment in vertex.groups)
    }
    lower, upper = world_bounds([garment])
    target_bottom = min(canonical_anchor(armature, "foot_l").z, canonical_anchor(armature, "foot_r").z)
    target_top = canonical_anchor(armature, "neck_01").z + 0.012
    uniform = (target_top - target_bottom) / max(upper.z - lower.z, 1e-6)
    garment.scale = (uniform, uniform, uniform)
    bpy.context.view_layer.update()
    lower, upper = world_bounds([garment])
    garment.location.x -= (lower.x + upper.x) * 0.5
    garment.location.y -= (lower.y + upper.y) * 0.5
    garment.location.z += target_bottom - lower.z
    bpy.context.view_layer.update()

    # Convert MakeHuman's approximately 45-degree A-pose sleeves into the
    # Quaternius canonical T-pose. This moves existing source vertices only.
    shoulder_z = (canonical_anchor(armature, "upperarm_l").z + canonical_anchor(armature, "upperarm_r").z) * 0.5
    shoulder_x = 0.22
    inverse = garment.matrix_world.inverted()
    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        # The source suit is authored in a MakeHuman A-pose. Use the source
        # sleeve marker for the entire sleeve, including cuffs below the torso
        # height; a height gate would rotate only the upper sleeve and create a
        # false elbow in the canonical T-pose.
        sleeve_blend = smoothstep(0.16, 0.38, abs(world.x)) if vertex.index in source_sleeves else 0.0
        if sleeve_blend > 0:
            side = 1.0 if world.x > 0 else -1.0
            pivot = Vector((side * shoulder_x, world.y, shoulder_z))
            relative = world - pivot
            # The selected suit's authored arm axis is about 62 degrees below
            # horizontal. Rotate that existing sleeve geometry into Mounir's
            # T-pose so its cuff center lands on the canonical hand joint.
            angle = math.radians(-62.0 * side * sleeve_blend)
            rotated_x = math.cos(angle) * relative.x + math.sin(angle) * relative.z
            rotated_z = -math.sin(angle) * relative.x + math.cos(angle) * relative.z
            world.x = pivot.x + rotated_x
            world.z = pivot.z + rotated_z
            # MakeHuman's arm tubes sit slightly behind the Quaternius arm
            # plane after OBJ axis conversion. Align their centerline before
            # weighting so skin remains inside the jacket during arm motion.
            world.y += 0.20 * sleeve_blend
            world.z -= 0.043 * sleeve_blend
            vertex.co = inverse @ world
    garment.data.update()

    # Proportionally open the torso for Mounir's broader Quaternius build while
    # retaining the original lapels, seams, shirt, tie, and trouser topology.
    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        torso_blend = (
            smoothstep(0.74, 0.92, world.z)
            * (1.0 - smoothstep(1.44, 1.55, world.z))
            * (1.0 - smoothstep(0.27, 0.46, abs(world.x)))
        )
        if torso_blend > 0:
            world.x *= 1.0 + 0.38 * torso_blend
            world.y *= 1.0 + 0.42 * torso_blend
            vertex.co = inverse @ world
    garment.data.update()

    # Fit the existing sleeve tubes around the wider Quaternius arms. The
    # source sleeve seam/UV topology remains unchanged.
    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        sleeve_blend = smoothstep(0.25, 0.44, abs(world.x)) if vertex.index in source_sleeves else 0.0
        if sleeve_blend > 0:
            world.y *= 1.0 + 0.34 * sleeve_blend
            world.z = shoulder_z + (world.z - shoulder_z) * (1.0 + 0.30 * sleeve_blend)
            vertex.co = inverse @ world
    garment.data.update()

    # Fit each existing trouser leg independently around Mounir's thighs and
    # calves. This is a proportional alteration, not generated trouser mesh.
    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        trouser_blend = 1.0 - smoothstep(0.76, 0.96, world.z)
        if trouser_blend > 0:
            world.x *= 1.0 + 0.20 * trouser_blend
            world.y *= 1.0 + 0.38 * trouser_blend
            vertex.co = inverse @ world
    garment.data.update()

    # MakeHuman's source arms are shorter than the Quaternius canonical T-pose.
    # Extend vertices outside the torso while retaining the source tailoring.
    hand_reach = max(abs(canonical_anchor(armature, "hand_l").x), abs(canonical_anchor(armature, "hand_r").x))
    lower, upper = world_bounds([garment])
    current_reach = max(abs(lower.x), abs(upper.x))
    torso_boundary = 0.24
    target_reach = hand_reach - 0.035
    sleeve_factor = max(1.0, (target_reach - torso_boundary) / max(current_reach - torso_boundary, 1e-6))

    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        if vertex.index in source_sleeves and abs(world.x) > torso_boundary:
            world.x = math.copysign(torso_boundary + (abs(world.x) - torso_boundary) * sleeve_factor, world.x)
            vertex.co = inverse @ world
    garment.data.update()
    return {"uniformScale": uniform, "sleeveFactor": sleeve_factor}


def fit_existing_shoes(shoes: bpy.types.Object, armature: bpy.types.Object) -> dict[str, float]:
    """Align an imported MakeHuman shoe pair to Mounir's canonical feet."""
    lower, upper = world_bounds([shoes])
    target_width = 0.54
    uniform = target_width / max(upper.x - lower.x, 1e-6)
    shoes.scale = (uniform, uniform, uniform)
    bpy.context.view_layer.update()
    lower, upper = world_bounds([shoes])
    shoes.location.x -= (lower.x + upper.x) * 0.5
    shoes.location.y -= (lower.y + upper.y) * 0.5 + 0.025
    shoes.location.z -= lower.z
    bpy.context.view_layer.update()
    return {"uniformScale": uniform}


def conform_to_body(garment: bpy.types.Object, body: bpy.types.Object, offset: float = 0.008) -> None:
    """Move penetrating garment vertices to the body surface using Shrinkwrap."""
    modifier = garment.modifiers.new("MounirStaticFit", "SHRINKWRAP")
    modifier.target = body
    modifier.wrap_method = "NEAREST_SURFACEPOINT"
    modifier.wrap_mode = "OUTSIDE_SURFACE"
    modifier.offset = offset
    bpy.context.view_layer.objects.active = garment
    garment.select_set(True)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def transfer_canonical_weights(garment: bpy.types.Object, body: bpy.types.Object,
                               armature: bpy.types.Object) -> None:
    """Bind imported garment geometry to Mounir's existing armature."""
    bpy.context.view_layer.objects.active = garment
    garment.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for group in list(garment.vertex_groups):
        garment.vertex_groups.remove(group)
    for group in body.vertex_groups:
        garment.vertex_groups.new(name=group.name)
    modifier = garment.modifiers.new("MounirWeightTransfer", "DATA_TRANSFER")
    modifier.object = body
    modifier.use_vert_data = True
    modifier.data_types_verts = {"VGROUP_WEIGHTS"}
    modifier.vert_mapping = "POLYINTERP_NEAREST"
    modifier.layers_vgroup_select_src = "ALL"
    modifier.layers_vgroup_select_dst = "NAME"
    modifier.mix_mode = "REPLACE"
    modifier.mix_factor = 1.0
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    armature_modifier = garment.modifiers.new("MounirCanonicalArmature", "ARMATURE")
    armature_modifier.object = armature
    garment.parent = armature
    garment.matrix_parent_inverse = armature.matrix_world.inverted()


def bind_automatic_weights(garment: bpy.types.Object, armature: bpy.types.Object) -> None:
    """Bind fitted source geometry using Blender's continuous bone-heat weights."""
    bpy.ops.object.select_all(action="DESELECT")
    garment.select_set(True)
    bpy.context.view_layer.objects.active = garment
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for group in list(garment.vertex_groups):
        garment.vertex_groups.remove(group)
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.parent_set(type="ARMATURE_AUTO", keep_transform=True)


def _prepare_semantic_binding(garment: bpy.types.Object, armature: bpy.types.Object,
                              group_names: set[str]) -> dict[str, bpy.types.VertexGroup]:
    bpy.context.view_layer.objects.active = garment
    garment.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for group in list(garment.vertex_groups):
        garment.vertex_groups.remove(group)
    groups = {name: garment.vertex_groups.new(name=name) for name in sorted(group_names)}
    modifier = garment.modifiers.new("MounirCanonicalArmature", "ARMATURE")
    modifier.object = armature
    garment.parent = armature
    garment.matrix_parent_inverse = armature.matrix_world.inverted()
    return groups


def bind_business_suit_regions(regions: dict[str, list[bpy.types.Object]], armature: bpy.types.Object) -> None:
    """Bind existing complete-suit regions to Mounir's canonical skeleton."""
    torso_bones = {"pelvis", "spine_01", "spine_02", "spine_03"}
    leg_bones = {"thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r"}

    shoulder_x = max(abs(canonical_anchor(armature, "upperarm_l").x), abs(canonical_anchor(armature, "upperarm_r").x))

    def assign(groups: dict[str, bpy.types.VertexGroup], index: int, values: dict[str, float]) -> None:
        positive = {name: max(0.0, value) for name, value in values.items() if value > 0.0}
        total = sum(positive.values())
        if total <= 0:
            raise RuntimeError("Suit vertex received no canonical weight")
        for name, weight in positive.items():
            groups[name].add([index], weight / total, "REPLACE")

    jacket = regions["jacket"][0]
    # The MakeHuman jacket is continuous across the torso and sleeves, but its
    # proportions differ enough from Mounir that generic bone heat attracts
    # parts of the lower sleeves to torso and hand bones. Use the deterministic
    # canonical-region mapping so both sleeve tubes blend from upperarm to
    # lowerarm and stay attached through sitting and presentation gestures.
    bind_semantic_suit_weights(jacket, armature)

    trousers = regions["trousers"][0]
    groups = _prepare_semantic_binding(trousers, armature, {"pelvis"} | leg_bones)
    for vertex in trousers.data.vertices:
        world = trousers.matrix_world @ vertex.co
        side = "l" if world.x >= 0 else "r"
        hip = smoothstep(0.77, 0.96, world.z)
        knee = smoothstep(0.37, 0.66, world.z)
        ankle = 1.0 - smoothstep(0.13, 0.35, world.z)
        thigh = knee * (1.0 - hip)
        calf = max(0.0, 1.0 - hip - thigh - ankle)
        assign(groups, vertex.index, {
            "pelvis": hip,
            f"thigh_{side}": thigh,
            f"calf_{side}": calf,
            f"foot_{side}": ankle,
        })

    for kind in ("shirt", "tie"):
        region = regions[kind][0]
        groups = _prepare_semantic_binding(region, armature, torso_bones)
        for vertex in region.data.vertices:
            # These authored regions are a shirt front/collar and tie beneath
            # the jacket, not a full independent shirt with sleeves. Keeping
            # each on the chest bone prevents the lapel opening from stretching
            # when the arms move across the torso.
            assign(groups, vertex.index, {"spine_03": 1.0})

    for detail in regions["details"]:
        lower_bound, upper_bound = world_bounds([detail])
        center = (lower_bound + upper_bound) * 0.5
        if abs(center.x) > shoulder_x * 1.2:
            side = "l" if center.x >= 0 else "r"
            groups = _prepare_semantic_binding(detail, armature, {f"lowerarm_{side}"})
            for vertex in detail.data.vertices:
                assign(groups, vertex.index, {f"lowerarm_{side}": 1.0})
        else:
            groups = _prepare_semantic_binding(detail, armature, torso_bones)
            target = "spine_03" if center.z >= 1.30 else "spine_02" if center.z >= 1.08 else "spine_01"
            for vertex in detail.data.vertices:
                assign(groups, vertex.index, {target: 1.0})


def bind_semantic_suit_weights(garment: bpy.types.Object, armature: bpy.types.Object) -> None:
    """Correct the imported suit's weights using canonical humanoid regions."""
    marker = garment.vertex_groups.get("1122_SourceSleeve")
    source_sleeves = {
        vertex.index
        for vertex in garment.data.vertices
        if marker is not None and any(assignment.group == marker.index for assignment in vertex.groups)
    }
    used = {
        "pelvis", "spine_01", "spine_02", "spine_03",
        "upperarm_l", "lowerarm_l", "upperarm_r", "lowerarm_r",
        "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r",
    }
    groups = _prepare_semantic_binding(garment, armature, used)

    def assign(index: int, values: dict[str, float]) -> None:
        total = sum(values.values())
        for name, weight in values.items():
            if weight > 0:
                groups[name].add([index], weight / total, "REPLACE")

    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        side = "l" if world.x >= 0 else "r"
        # Use the source marker only as supporting evidence. MakeHuman's jacket
        # side panels and sleeves share topology, so height and fitted reach are
        # the authoritative separators for stable animation deformation.
        sleeve_region = max(
            smoothstep(0.20, 0.38, abs(world.x)) * smoothstep(0.94, 1.12, world.z),
            smoothstep(0.34, 0.45, abs(world.x)) * smoothstep(0.90, 1.08, world.z),
        )
        sleeve = sleeve_region if vertex.index in source_sleeves or world.z >= 1.02 else 0.0
        if sleeve > 0:
            reach = smoothstep(0.38, 0.60, abs(world.x))
            assign(vertex.index, {
                "spine_03": 1.0 - sleeve,
                f"upperarm_{side}": sleeve * (1.0 - 0.88 * reach),
                f"lowerarm_{side}": sleeve * 0.88 * reach,
            })
        elif world.z < 0.96:
            pelvis_weight = smoothstep(0.76, 0.92, world.z)
            foot_weight = (1.0 - smoothstep(0.10, 0.24, world.z)) * (1.0 - pelvis_weight)
            thigh_weight = smoothstep(0.40, 0.59, world.z) * (1.0 - pelvis_weight)
            calf_weight = max(0.0, 1.0 - pelvis_weight - foot_weight - thigh_weight)
            assign(vertex.index, {
                "pelvis": pelvis_weight,
                f"thigh_{side}": thigh_weight,
                f"calf_{side}": calf_weight,
                f"foot_{side}": foot_weight,
            })
        elif world.z > 1.33:
            assign(vertex.index, {"spine_03": 0.82, "spine_02": 0.18})
        elif world.z > 1.08:
            assign(vertex.index, {"spine_02": 0.72, "spine_03": 0.28})
        else:
            assign(vertex.index, {"spine_01": 0.58, "pelvis": 0.42})


def bind_white_shirt_outfit_weights(garment: bpy.types.Object, armature: bpy.types.Object) -> None:
    """Bind the existing short-sleeve shirt outfit to canonical body regions.

    The shirt is intentionally treated differently from a long-sleeve jacket:
    sleeve vertices follow only their matching upper arm, while the shoulder
    seam blends into the upper spine. This prevents loose source panels from
    being projected to unrelated bones during nearest-surface weight transfer.
    """
    marker = garment.vertex_groups.get("1122_SourceSleeve")
    source_sleeves = {
        vertex.index
        for vertex in garment.data.vertices
        if marker is not None and any(assignment.group == marker.index for assignment in vertex.groups)
    }
    used = {
        "pelvis", "spine_01", "spine_02", "spine_03",
        "upperarm_l", "upperarm_r",
        "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r",
    }
    groups = _prepare_semantic_binding(garment, armature, used)

    def assign(index: int, values: dict[str, float]) -> None:
        total = sum(values.values())
        for name, weight in values.items():
            if weight > 0:
                groups[name].add([index], weight / total, "REPLACE")

    for vertex in garment.data.vertices:
        world = garment.matrix_world @ vertex.co
        side = "l" if world.x >= 0 else "r"
        if world.z >= 0.91:
            if vertex.index in source_sleeves:
                sleeve = smoothstep(0.20, 0.34, abs(world.x))
                assign(vertex.index, {
                    "spine_03": 1.0 - sleeve,
                    f"upperarm_{side}": sleeve,
                })
            elif world.z > 1.34:
                assign(vertex.index, {"spine_03": 0.82, "spine_02": 0.18})
            elif world.z > 1.10:
                assign(vertex.index, {"spine_02": 0.72, "spine_03": 0.28})
            else:
                assign(vertex.index, {"spine_01": 0.58, "pelvis": 0.42})
        else:
            pelvis_weight = smoothstep(0.76, 0.91, world.z)
            foot_weight = (1.0 - smoothstep(0.10, 0.24, world.z)) * (1.0 - pelvis_weight)
            thigh_weight = smoothstep(0.40, 0.59, world.z) * (1.0 - pelvis_weight)
            calf_weight = max(0.0, 1.0 - pelvis_weight - foot_weight - thigh_weight)
            assign(vertex.index, {
                "pelvis": pelvis_weight,
                f"thigh_{side}": thigh_weight,
                f"calf_{side}": calf_weight,
                f"foot_{side}": foot_weight,
            })


def bind_semantic_shoe_weights(shoes: bpy.types.Object, armature: bpy.types.Object) -> None:
    groups = _prepare_semantic_binding(shoes, armature, {"foot_l", "foot_r"})
    for vertex in shoes.data.vertices:
        world = shoes.matrix_world @ vertex.co
        groups["foot_l" if world.x >= 0 else "foot_r"].add([vertex.index], 1.0, "REPLACE")


def mask_covered_body(body: bpy.types.Object, *, short_sleeves: bool = False) -> int:
    """Remove only production body faces fully covered by the outfit.

    The untouched base GLB remains the reversible source of truth. Head, neck,
    wrists, and hands remain visible; torso, legs, and feet beneath garments are
    omitted to prevent z-fighting and animation clipping.
    """
    mesh = body.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    # Keep only the skin required around a professional outfit. The retained
    # neck receives a dedicated skin material after masking so the Quaternius
    # superhero texture cannot bleed through the shirt opening.
    visible_bones = {"Head", "neck_01", "hand_l", "hand_r"}
    if short_sleeves:
        visible_bones.update({"lowerarm_l", "lowerarm_r"})

    def dominant_bone(vertex) -> str:
        source_vertex = mesh.vertices[vertex.index]
        if not source_vertex.groups:
            return ""
        strongest = max(source_vertex.groups, key=lambda assignment: assignment.weight)
        return body.vertex_groups[strongest.group].name

    def is_visible(vertex) -> bool:
        bone = dominant_bone(vertex)
        if bone in {"lowerarm_l", "lowerarm_r"}:
            # Preserve only the distal wrist band. It closes the animated cuff
            # boundary without reintroducing forearm penetration through the
            # jacket's elbow and sleeve surfaces.
            world = body.matrix_world @ vertex.co
            return abs(world.x) >= 0.57
        if short_sleeves and bone in {"upperarm_l", "upperarm_r"}:
            world = body.matrix_world @ vertex.co
            return abs(world.x) >= 0.26
        return bone in visible_bones or bone.startswith(("index_", "middle_", "ring_", "pinky_", "thumb_"))

    covered = [face for face in bm.faces if not all(is_visible(vertex) for vertex in face.verts)]
    count = len(covered)
    bmesh.ops.delete(bm, geom=covered, context="FACES")
    bmesh.ops.delete(bm, geom=[vertex for vertex in bm.verts if not vertex.link_faces], context="VERTS")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    body.name = "Body_VisibleSkin"
    return count


def apply_neck_skin_material(body: bpy.types.Object) -> int:
    """Replace the Quaternius superhero neck texture with visible skin."""
    skin = bpy.data.materials.new("Mounir_Neck_Skin")
    skin.use_nodes = True
    skin.diffuse_color = (0.52, 0.31, 0.22, 1.0)
    principled = skin.node_tree.nodes.get("Principled BSDF")
    if principled is not None:
        principled.inputs["Base Color"].default_value = (0.52, 0.31, 0.22, 1.0)
        principled.inputs["Metallic"].default_value = 0.0
        principled.inputs["Roughness"].default_value = 0.74
    body.data.materials.append(skin)
    material_index = len(body.data.materials) - 1
    changed = 0
    for polygon in body.data.polygons:
        points = [body.matrix_world @ body.data.vertices[index].co for index in polygon.vertices]
        center = sum(points, Vector()) / len(points)
        if 1.46 <= center.z <= 1.64 and abs(center.x) <= 0.14:
            polygon.material_index = material_index
            changed += 1
    return changed


def validate_scene(garment_names: tuple[str, ...]) -> dict[str, object]:
    armature = find_armature()
    require_canonical_skeleton(armature)
    garments = [bpy.data.objects.get(name) for name in garment_names]
    missing = [name for name, obj in zip(garment_names, garments) if obj is None]
    if missing:
        raise RuntimeError("Missing garment meshes: " + ", ".join(missing))
    unweighted = []
    for garment in garments:
        assert garment is not None
        if not garment.vertex_groups or not any(modifier.type == "ARMATURE" for modifier in garment.modifiers):
            unweighted.append(garment.name)
    if unweighted:
        raise RuntimeError("Garments are not bound to the canonical armature: " + ", ".join(unweighted))
    metrics = mesh_metrics([obj for obj in bpy.data.objects if obj.type == "MESH"])
    actions = sorted(action.name for action in bpy.data.actions)
    return {
        **metrics,
        "armatures": len([obj for obj in bpy.data.objects if obj.type == "ARMATURE"]),
        "bones": len(armature.data.bones),
        "garments": list(garment_names),
        "actions": actions,
        "triangleBudgetPass": metrics["triangles"] < 100_000,
    }


def require_canonical_skeleton(armature: bpy.types.Object) -> None:
    missing = [name for name in REQUIRED_BONES if armature.data.bones.get(name) is None]
    if missing:
        raise RuntimeError("Missing canonical bones: " + ", ".join(missing))


def save_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def temporary_directory(prefix: str = "1122-avatar-"):
    return tempfile.TemporaryDirectory(prefix=prefix)
