# Art sources

The game loads its baked assets from [public/geo](../public/geo/) and [public/maps](../public/maps/). Playing and building the web app require neither Blender nor access to the source terrain archive.

## Open in Blender

| Source | Contents |
| --- | --- |
| [Meridian.blend](Meridian.blend) | Pilot, helmet, articulated gloves and yoke, cockpit instruments, mirrors, harness, power cell, pressure lines, suspension and individual tread shoes |
| [Interceptor.blend](Interceptor.blend) | Rival with its own body shell, lights, supports and upper assembly, displayed on the shared running gear |
| [Hadley.blend](Hadley.blend) | Relay mast, dish, gate, base, panel arrays, survey hardware, fractured rock and basalt kit |
| [DeepSpace.blend](DeepSpace.blend) | Damaged DS–04 antenna, radial truss and panels, transfer gantry, receiver pylons, wreckage, landing pad and launch markers |

The [earlier Meridian study](../proof/meridian-studio.png) is a Blender Cycles inspection render from the first encounter. The [current footage](../proof/expansion/index.html) shows the live WebGL materials and moving rigs. In the game, the physically based material adds dust, chips and abrasion. Charge indicators, the interceptor's lights and relay illumination follow the encounter state.

The Python sources define the models. The commands below **overwrite** the generated blends and GLBs, so preserve hand edits separately. The Blender scenes use metres with +Y forward and +Z up. The web exporter maps forward to −Z and up to +Y.

## Rebuild the geometry

Run from the project root with Blender 5.2.1 and the local npm dependencies installed. Change the executable path if needed.

```sh
mkdir -p .cache public/geo
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
"$BLENDER" --background --factory-startup --python-exit-code 1 --python art/rover.py -- --quick
"$BLENDER" --background --factory-startup --python-exit-code 1 --python art/pursuer.py
"$BLENDER" --background --factory-startup --python-exit-code 1 --python art/outpost.py
"$BLENDER" --background --factory-startup --python-exit-code 1 --python art/deepspace.py
npm run pack:models
"$BLENDER" --background --factory-startup --python-exit-code 1 --python art/check.py
```

Omit `-- --quick` for the two Meridian studio renders in `.cache/`. [mill.py](mill.py) provides the geometry helpers. [export.py](export.py) groups parts by moving assembly and bakes vertex color, roughness, metalness, emissive strength and ambient occlusion into the GLBs. The running gear in `meridian.glb` is instanced on both vehicles at runtime.

[pack.mjs](../scripts/pack.mjs) creates coarser indices for distant rocks, losslessly compresses the buffers and compares every decoded buffer with its original. Unpacked copies go to `.cache/source/`. Wheel, arm, spring, helmet and aerial pivots stay independent. The game's custom material reads the extra `_surface` attribute, so a generic GLB viewer will only show part of the finish.

[check.py](check.py) reopens each saved file, checks for missing image references and verifies the required GLB nodes. The [recorded Blender inspection](../proof/expansion/checks/blender.json) lists source object counts, materials, collections and exported parts.

## Rebuild the terrain

The first 420 metres are authored in [course.py](course.py). [crater.py](crater.py) extends that surface through the dish, the two duel approaches and the final relay. Both are sampled at half-metre intervals for the ground mesh and wheel contact. The routes overlap at the first checkpoint. The separate elevation model is used for the mountain relief. See [data credits and checksums](../public/credits/SOURCES.md).

For a full terrain rebuild, put the original [Apollo 15 GeoTIFF](https://pds.lroc.im-ldi.com/data/LRO-L-LROC-5-RDR-V1.0/LROLRC_2001/DATA/SDP/NAC_DTM/APOLLO15/NAC_DTM_APOLLO15.TIF) in `.cache/hadley.tif`. Use Python with NumPy, SciPy, OpenCV and tifffile. This step regenerates the two route tables in `src/simulation/`, three elevation grids and the WebP textures. It leaves the NASA Earth JPEG untouched.

```sh
mkdir -p .cache public/maps
python3 art/course.py
python3 art/crater.py
python3 art/valley.py
python3 art/regolith.py
python3 art/relief.py
npm test
npm run build
```

Run `python3 art/valley.py --outer` after changing only the crater with `python3 art/crater.py`. This keeps the original floor bake. [relief.py](relief.py) builds the fine-scale relief tile for surface detail near the rover. The runtime paint choices live in [palette.ts](../src/palette.ts). Tagged enamel changes with the selection, while the red tail lights, receiver colours and safety markings retain their purpose.

Keep the low sun consistent between [valley.py](valley.py), [regolith.py](regolith.py) and [sun.ts](../src/render/sun.ts). Moving shadows come from a separate camera following the rover. The larger terrain and microrelief maps assume the same fixed light direction throughout the run.
