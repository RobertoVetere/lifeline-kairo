# @presepe/forge — Blender without a screen

Claude models assets with Python scripts in headless Blender (the official `bpy` module), exports GLB, renders a
4-view preview it can look at, and checks the budget. Nothing to install by hand: `fw forge` sets Blender up the
first time (Python 3.11 + `bpy` 5.0.1 in `~/.cache/presepe/`, ~370 MB, a couple of minutes).

```bash
npx fw forge path/to/asset.py            # → assets-out/<name>.glb, .preview.png, .report.json
npx fw forge path/to/asset.py --out public/models
npx fw forge --setup                     # only install Blender
```

A forge script:

```python
from forge import *
reset()
budget(tris=800, max_size_m=0.5)
seat = box("seat", size=(0.4, 0.4, 0.05), at=(0, 0, 0.42), color="wood")
legs = [cylinder(f"leg{i}", 0.02, 0.42, at=(x, y, 0), sides=8, color="wood_dark")
        for i, (x, y) in enumerate([(-.17, -.17), (.17, -.17), (-.17, .17), (.17, .17)])]
stool = join("stool", seat, *legs)
set_origin_base(stool)
finish("stool")
```

Helpers: `reset`, `budget`, `material`/`PALETTE`, `box`, `cylinder`, `sphere`, `cone`, `extrude_profile`, `join`,
`bevel`, `array`, `mirror`, `boolean`, `flat`, `smooth`, `set_origin_base`, `import_glb`, `decimate`, `report`,
`export_glb`, `preview`, `finish`. Any `bpy` call works too: the helpers are shortcuts, not a cage.

Workflow (see `docs/guides/asset.md`): write the script → `fw forge` → **look at the preview** → fix → repeat → put
the GLB in the game. Organic shapes (characters, creatures): generate with an image-to-3D model (TRELLIS.2,
Hunyuan3D) and bring them in with `import_glb` + `decimate` + palette recolour.
