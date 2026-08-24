# Mounir business outfit validation

Date: 2026-08-16

## Runtime state

- canonical outfit: `assets/avatars/mounir/outfits/business/suit.glb`;
- distribution model: `assets/avatars/mounir/runtime/mounir.glb`;
- default outfit: `business`;
- clothing profile: `1122-clothing-v1`;
- future slots: `upper-body`, `lower-body`, `feet`;
- canonical skins/bones: one / 65;
- animation clips: eight;
- complete-character triangles: 30,075;
- GLB size: 15,368,064 bytes;
- SHA-256: `5649ec002883cf84c97db691434a02b34b86184e7ee07059ee2cf40795fcb4aa`.

`npm run avatar:validate:mounir` verifies license permissions, preserved source
hashes, manifest resolution, identical runtime copies, GLB parsing, required
garment/face nodes, the canonical skin and bones, weights, finite data,
animations, texture dimensions, material/triangle budgets, and the 20 MiB size
gate.

The build produces the required front/back/side/three-quarter views and all
basic and extreme validation poses listed in
`tests/avatar/mounir/validation-cases.json`. Manual review after the final
sleeve/cuff correction passed static, walking, seated, presentation, wave,
raised-arm, crossed-arm, bent-elbow, bent-knee, and torso-motion gates without
exploding vertices or major body penetration.

The source character has no native morph targets and the manifest does not
claim them. Regression checks preserve head, eyes, eyebrows, hair/beard, head
motion, speech jaw fallback, and the A/E/I/O/U/M-B-P/rest viseme protocol path.

## Browser performance

The production Vite build embeds the 15.37 MB outfit GLB and loads it through
the generic outfit manifest. The Avatar Lab reports live FPS and exposes idle,
walk, talk, present, sit, and gesture controls. Headless Chromium with software
WebGL measured 20 FPS in the final CI run and must remain above a 15 FPS
liveness floor. The single-avatar hardware-accelerated desktop target remains
60 FPS and requires measurement on the deployment GPU/browser; it is not
misreported as satisfied by the software-rendered CI environment.
