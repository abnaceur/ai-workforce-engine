# Mounir canonical avatar inspection

Date: 2026-08-15

Status: **PASS — safe baseline for outfit integration**

## Model

- File: `assets/avatars/mounir/production/mounir-v0.glb`
- Format: binary glTF 2.0
- Size: 9.5 MiB
- Normalized height: approximately 1.80 m
- Runtime axes: Y up, X horizontal, Z depth
- Meshes: 5
- Vertices: 9,836
- Triangles: 16,653
- Materials: 4
- Embedded textures: 8; body/garment-relevant textures are 1K or smaller, except one 2K hair normal

## Canonical skeleton

The existing Quaternius armature remains authoritative. Clothing must bind to these existing joints and must not introduce a second rendered armature.

Primary hierarchy:

```text
root
└── pelvis
    ├── spine_01
    │   └── spine_02
    │       └── spine_03
    │           ├── neck_01
    │           │   └── Head
    │           ├── clavicle_l → upperarm_l → lowerarm_l → hand_l
    │           └── clavicle_r → upperarm_r → lowerarm_r → hand_r
    ├── thigh_l → calf_l → foot_l → ball_l
    └── thigh_r → calf_r → foot_r → ball_r
```

The skin contains 65 joints including finger chains. The manifest maps the required body subset through `QuaterniusSkeletonAdapter` to `1122-humanoid-v1`.

## Mesh separation

- `SuperHero_Male`: canonical body and visible skin
- `Eyes`: eyes
- `Eyebrows`: brows
- `Hair_SimpleParted`: hair
- `Hair_Beard`: beard

The head, eyes, hair, beard, hands, and canonical body identity must be retained. The existing runtime-generated appearance overlay is temporary and must be removed when the imported garment passes validation.

## Materials

- `MI_Superhero_Male`
- `MI_Eyes`
- two source `MI_Hair_1` materials

Clothing materials will be added as separate garment materials. They must not replace face, eye, hair, or skin materials.

## Animations

- `Idle_Loop` — 2.50 s
- `Idle_Talking_Loop` — 2.93 s
- `Interact` — 2.00 s
- `Walk_Formal_Loop` — 1.33 s

Each clip contains 195 channels. Outfit validation must confirm that these bindings and clip names remain present after export.

## Stage 1 gate

- GLB readable: PASS
- canonical hierarchy present: PASS
- head/hands/feet present: PASS
- skin weights present: PASS
- identity meshes separated: PASS
- four production animations present: PASS
- baseline unit tests: 4/4 PASS

Blender is not installed system-wide at inspection time. The clothing toolchain therefore uses a repository-local portable Blender executable and records its version in validation output.
