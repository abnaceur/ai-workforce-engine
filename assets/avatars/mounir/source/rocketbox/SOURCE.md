# Microsoft RocketBox source

The production Moneer avatar is built from Microsoft's open-source RocketBox
`Male_Adult_21_facial` character and a selected set of RocketBox
motion-capture animations.

- Repository: https://github.com/microsoft/Microsoft-Rocketbox
- Pinned commit: `0943055db6ec570bcef9f2c8b41c9e5467c808f9`
- License: MIT (copyright Microsoft, 2020)
- Selected character: `Assets/Avatars/Adults/Male_Adult_21`
- Source appearance: bearded Arab male in an authored white thobe and keffiyeh
- Current production treatment: the authored white clothing is preserved
- Exposed outfit: `white-thobe` only

The source character geometry, skin weights, full hand rig, facial shapes, and
captured motions are preserved. The build normalizes runtime bone and morph
names, selects 15 speech visemes and 52 ARKit facial shapes, assigns web PBR
materials, downsizes textures to 1024px, and packages 12 semantic animations.
No replacement clothing geometry is generated.

Run `tools/avatar/build_moneer.sh` to rebuild the GLB from the pinned sparse
source. Upstream source binaries stay in the ignored `.tools/rocketbox-repo`
cache and are not vendored.
