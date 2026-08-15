# Mounir professional clothing evaluation

Date: 2026-08-15

Status: **COMPLETE — selected outfit active in production**

## License gate

The selected shirt/trouser source and shoes came from the official MakeHuman system-assets archive. The catalog and extracted `.mhclo` headers record the assets as CC0. The untouched archive is preserved under the ignored source/original directory and passed ZIP integrity validation.

## Neutral-fit comparison

All candidates were imported as existing OBJ geometry, normalized to Mounir's 1.80 m canonical body, converted from the MakeHuman A-pose to Mounir's rest pose, and rendered from front, side, and back. No clothing geometry was generated.

| Candidate | Format | Triangles | Rig | Appearance | Static fit | Deformation risk | Browser budget | Result |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | --- |
| `toigo_male_suit_tie_and_jacket` | OBJ + UV textures | 19,202 | unrigged / MakeHuman projection | 7/10 | 7/10 | 6/10 | 8/10 | replaced: gray/black presentation |
| `toigo_male_suit_3` | OBJ + UV textures | 16,250 | unrigged / MakeHuman projection | 9/10 | 7/10 | 5/10 | 8/10 | rejected: animated calf openings |
| `toigo_male_double-breasted_suit` | OBJ + UV textures | 10,062 | unrigged / MakeHuman projection | 8/10 | 5/10 | 4/10 | 10/10 | rejected: sleeves collapsed during animation |
| `male_casualsuit04` | OBJ + UV textures | 3,240 | unrigged / MakeHuman projection | 6/10 | 8/10 | 7/10 | 10/10 | rejected: less suitable sleeve shape |
| `male_casualsuit06` | OBJ + UV textures | 7,168 | unrigged / MakeHuman projection | 8/10 | 9/10 | 8/10 | 10/10 | **selected** |

The selected shirt, trousers, and shoes are registered as Mounir's default production outfit. Candidate results remain an audit record for the selection decision.

## Derived production result

- Canonical armatures: 1
- Canonical bones: 65
- Complete character triangles after outfit integration: 21,765
- Shirt/trouser source triangles: 7,168
- Materials: fewer than 10
- GLB animations preserved: idle, talking, interaction/presentation, formal walk, and sitting
- Active garment meshes are `Outfit_White_Shirt_01`, `Outfit_Smart_Trousers_01`, and `Outfit_Shoes`
- Covered body faces are masked only in the derived production file; the untouched Mounir base remains in `assets/avatars/mounir/base/`

The evaluation source renders and machine-readable metrics are generated under `test-results/avatar/clothing-candidates-rest/` and are intentionally not production assets.
