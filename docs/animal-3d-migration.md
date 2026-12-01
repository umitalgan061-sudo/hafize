# Living Rig: real 3D asset migration

The live animal renderer is a single-view 2.5D deformation rig. It cannot reveal hidden anatomy. Do not simulate a full body turn by mirroring or rotating its flat texture.

## Candidate sources (not approved or bundled)

- Tiger: https://vinish.dev/free-3d-models/big-cats — provider describes an orange striped tiger with Idle, Walk, Trot, Run, Sit, Roar, 61,765 triangles and CC BY 4.0.
- Fox: https://vinish.dev/free-3d-models/wolves-and-foxes — provider describes a red fox with Idle, Walk, Trot, Run, Sit, Bark, CC BY 4.0.
- Remaining species: https://paprika3d.com/docs/models/animated-animals — candidate discovery catalog; select realistic, rigged, species-matching assets, not generic dogs or low-poly substitutes. Exact matching assets are not yet verified.

Provider descriptions do not establish actual visual quality. No external files or licenses have been accepted into production by this change.

## Asset acceptance

1. Download the exact GLB from its licensed source; retain author, original URL, license, modification record and SHA-256. Verify redistribution rights and display attribution before enabling it.
2. Run `node scripts/check-animal-glb.ts candidate.glb idle walk` (use `idle fly` for flying species or `idle jump` for frog). The structural check requires embedded texture data, skin attributes, valid joint references and named joint animation channels, and rejects remote buffers/images and oversize files. It is not a full glTF validator or security sandbox; also use the Khronos validator and inspect decoded geometry and textures.
3. Review front, rear, both profiles and three-quarter views of the actual asset. Match approved animal species, orange palette, anatomy, full body, coat/feathers and silhouette. Reject stylized substitutes.
4. Validate the animation clips, contact and root motion, stable scale, no ground penetration, and seamless idle/locomotion transitions. A three-minute choreography can mix verified clips; duration alone is not a quality metric.
5. Use a local, lazy-loaded WebGL glTF renderer with transparent background, per-species action mapping, bounded camera framing and attribution. Keep existing 2.5D rendering as a capability fallback. Measure mobile and desktop frame time before rollout.

Do not mark a species as true 3D until the model itself, runtime and visual checks are complete. This document and preflight do not change the live renderer.
