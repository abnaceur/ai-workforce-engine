# Mounir Business Suit

Original suit: `toigo_male_suit_3`

Author: MargaretToigo

Source: <https://static.makehumancommunity.org/assets/assetpacks/suits01.html>

Source repository: <https://github.com/makehumancommunity/makehuman-assets>

License: CC0 1.0 Universal

Original format: MakeHuman clothing (`.mhclo`, `.obj`, `.mhmat`, PNG textures)

Additional existing asset: MakeHuman system `shoes01`, CC0 1.0

The untouched selected suit and shoe files are preserved under `source/`. The
machine-readable hashes and permission gates are recorded in
`metadata/asset.json`.

Modifications:

- fitted the existing suit and shoes to Mounir's proportions;
- converted the existing suit from MakeHuman's A-pose to Mounir's rest pose;
- transferred and corrected weights for Mounir's existing skeleton;
- separated authored loose regions so jacket, shirt, tie, trousers, cuffs, and
  buttons deform correctly;
- corrected sleeve/cuff rest-pose alignment and weights for Mounir's armature;
- converted and resized materials/textures for WebGL;
- masked permanently covered body faces in the derived character;
- exported a complete optimized GLB without replacing Mounir's skeleton,
  animations, head, face meshes, hair, or beard.

No original clothing geometry was created for this implementation.
