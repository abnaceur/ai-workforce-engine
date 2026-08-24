# Mounir business-suit selection

Date: 2026-08-16

The canonical input was `assets/avatars/mounir/base/mounir-base.glb`: a 1.80 m,
65-bone Quaternius character in a T-pose with eight embedded animations. The
base model, skeleton, animation clips, facial meshes, hair, and beard remain the
reference character.

All shortlisted garments are existing assets from the MakeHuman `suits01`
pack. The pack page, source `.mhclo` headers, repository license, and preserved
license text identify them as CC0. Each candidate was imported and quick-fitted
to the same canonical base before selection. No clothing geometry was created.

| Candidate                         | License |  Fit | Quality | Rigging effort | Result                                                                    |
| --------------------------------- | ------- | ---: | ------: | -------------: | ------------------------------------------------------------------------- |
| `toigo_male_suit_3`               | CC0-1.0 | 8/10 |    9/10 |         Medium | **SELECT** — complete coordinated jacket, shirt, tie, trousers, and cuffs |
| `toigo_male_suit_tie_and_jacket`  | CC0-1.0 | 6/10 |    7/10 |           High | Reject — inferior jacket opening and animated fit                         |
| `toigo_male_double-breasted_suit` | CC0-1.0 | 5/10 |    8/10 |           High | Reject — incompatible sleeve and torso proportions                        |

`toigo_male_suit_3` was selected because it is a complete, restrained business
outfit and required only permitted scale, rest-pose, proportional-fit, material,
and weight corrections. Existing `shoes01` footwear from the CC0 MakeHuman
system asset pack completes the outfit.

Sources:

- <https://static.makehumancommunity.org/assets/assetpacks/suits01.html>
- <https://github.com/makehumancommunity/makehuman-assets>
- <https://creativecommons.org/publicdomain/zero/1.0/>

The untouched selected sources and their hashes are preserved under
`assets/clothing/mounir-business-suit/source/`; machine-readable permissions
are in `metadata/asset.json`.
