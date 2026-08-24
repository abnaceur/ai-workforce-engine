# Mounir professional clothing evaluation

Date: 2026-08-16

Status: **selected asset integrated**

The selected source is MargaretToigo's existing MakeHuman
`toigo_male_suit_3`, supplemented by existing MakeHuman `shoes01`. Both are
CC0. See `mounir-suit-selection.md` for the three-candidate comparison and
`assets/clothing/mounir-business-suit/metadata/` for preserved license and
provenance evidence.

The deterministic Blender build adapts existing vertices only. It aligns the
MakeHuman A-pose sleeves with Mounir's T-pose, proportionally fits the garment,
separates the authored loose regions, transfers/corrects weights onto Mounir's
single armature, masks covered body faces in the derived model, and exports GLB.
It does not create or reconstruct garment geometry.

Derived runtime result:

- one canonical 65-bone skin;
- 30,075 triangles for the complete character;
- 21 meshes and seven unique materials;
- 12 embedded textures, each at most 1024 px;
- eight preserved idle/talk/interaction/walk/sitting animations;
- 15.37 MB GLB;
- jacket, shirt, tie, trousers, authored cuffs/buttons, and shoes;
- preserved head, eyes, eyebrows, hair, and beard nodes.

The generated quick-fit working files are disposable; the selected untouched
source, editable `.blend`, optimized GLB, manifests, and 33 validation renders
are repository assets.
