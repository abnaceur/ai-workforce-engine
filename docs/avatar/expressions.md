# Avatar Expression Layer

The expression layer adds six restrained, task-oriented semantics above the existing low-level emotion API:

```text
neutral
focused
positive
concerned
listening
thinking
```

`AvatarCommandPayload.expression` travels through the existing renderer-neutral command sink. Worker, task, meeting, and voice events select semantic expressions in `AvatarRuntimeBridge`; backend code still never imports or calls Three.js.

Native face-capable avatars receive small brow, smile, and frown morph weights. Every preset is capped at 0.25 to avoid exaggerated motion. Mounir's current production GLB has no morph targets, so the adapter also applies subtle eyebrow-position and eye-scale fallback motion to its existing face meshes.

Expression morphs never include `jawOpen`, a 1122 viseme name, or a `viseme_*` target. During rendering the expression and emotion layers are combined first, and visemes are applied independently afterward. Ending lip sync clears only mouth targets; changing an expression does not clear speech motion. Speech overlays retain the latest underlying state and expression, then restore both after completion, cancellation, or failure.
