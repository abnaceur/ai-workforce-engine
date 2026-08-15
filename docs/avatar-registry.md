# Avatar Asset Registry

`@1122/avatar-registry` is the persistent backend catalog for worker avatars. It is separate from `@1122/avatar-core`, which remains the browser/runtime controller and HTTP asset loader.

An avatar catalog record has a stable logical ID and one immutable current version. Each version stores its model path, license, capabilities, animation clip names, face and viseme support, complete validated manifest snapshot, content hash, and creation timestamp.

Registration validates unknown input for schema, identifier, numeric version, asset path, source and license fields, boolean capabilities, and animation declarations. Manifest hashes use canonical key ordering. Re-registering identical content is idempotent; changing an existing `(avatarId, version)` or registering an older version is rejected. Per-avatar advisory locking serializes concurrent registration.

`get` and `list` return current versions. `getVersion` and `versions` retain exact historical records for future task-run reproduction. Mounir `0.1` is installed by the idempotent system seed, but repository queries contain no Mounir-specific behavior. Integration tests register a separate research avatar and assign different workers to both records.

Workers reference `avatars.id` through a PostgreSQL foreign key. Worker creation and updates also require the referenced avatar to be active. This prevents a missing, deleted, or fabricated asset ID from entering a worker definition.

The catalog records asset metadata; `HttpAvatarRegistry` and `OutfitManager` resolve the selected manifest and character GLB for rendering. Backend code does not invoke Three.js, and frontend rendering does not query workforce tables.
