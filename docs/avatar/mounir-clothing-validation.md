# Mounir clothing state validation

Date: 2026-08-15

Result: **PASS — licensed production outfit active**

## Runtime state

- active model: `assets/avatars/mounir/production/mounir-formal-suit-01.glb`
- active wardrobe entries: 1
- default outfit: `formal-suit-01`
- imported shirt mesh: `Outfit_White_Shirt_01`
- imported trouser mesh: `Outfit_Smart_Trousers_01`
- imported shoe mesh: `Outfit_Shoes`
- clothing profile: `1122-clothing-v1`
- future slots: `upper-body`, `lower-body`, `feet`
- canonical skin bindings: 1, shared by the body and outfit meshes
- canonical bones: 65
- animation clips: 8
- production meshes: 8
- production triangles: 21,765
- production GLB: 12.23 MiB

The shirt/trouser and shoe geometry comes from the MakeHuman system-assets CC0 distribution. The offline adapter separates existing garment regions, fits them to Mounir, binds them to the existing armature, converts materials, masks hidden body faces, and exports a complete character GLB. It creates no garment geometry. The wardrobe is resolved through a generic avatar/outfit contract and the original base GLB remains unchanged.

## Regression coverage

The production GLB is rendered directly for front, back, left, right, three-quarter, idle, thinking, speaking, agreeing, presenting, success, sitting, walking, and canonical arms-raised views. Runtime validation requires all three outfit nodes, the CC0 wardrobe entry, matching default IDs, one canonical skeleton, finite weights/transforms, eight bound clips, and geometry/model budgets.

Manual review of the generated contact sheet found no material garment penetration or missing clothing in the acceptance poses. Deterministic PNG baselines protect these views from later clothing, camera, material, proportion, and animation regressions.
