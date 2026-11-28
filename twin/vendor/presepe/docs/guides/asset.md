# Add an asset

Claude builds assets itself with **forge** (headless Blender, `packages/forge`): no screen, no manual install.

## Build it with forge (props, architecture, ramps, furniture, vehicles, low-poly anything)
1. Write a forge script (Python, metres, front facing -Y, origin at the base): `from forge import *`, `reset()`,
   `budget(...)`, shapes (`box`, `cylinder`, `extrude_profile`, `boolean`…) or any `bpy` call, then `finish("name")`.
   Example: `packages/forge/examples/quarter_pipe.py`.
2. Run it: `npx fw forge assets-src/<name>.py --out public/models` → `<name>.glb`, `<name>.preview.png`
   (4 views with a 10 cm grid) and `<name>.report.json` (triangles, size, materials, warnings).
   Blender installs itself on the first run (~370 MB, Python 3.11 + the official `bpy` wheel).
3. **Look at the preview** (Read the PNG). Fix and run again until it looks right and the report has no warnings.
4. Keep the script in the game (`assets-src/`): an asset is reproducible and editable by changing a number.

## Bring one in (packs, AI generation)
- Packs (Quaternius, KayKit, Poly Haven… CC0): check the licence for commercial use and record the credit.
- Organic shapes (characters, creatures): an image-to-3D model (TRELLIS.2, Hunyuan3D; e.g. through a Hugging Face
  Space) gives a GLB. Then a forge script: `import_glb(...)`, `decimate(obj, target)`, recolour with `material()`,
  `set_origin_base()`, `finish()`.

## Rules for every asset
- One draw call per model when possible: `join()` meshes, few flat-colour materials from `PALETTE` (or the game's).
- Budget by category (`budget(tris=…)`): small prop ~500, hero prop ~3–5k, character ~5–10k triangles.
- No photographic textures or alpha-tested leaves if they clash with the style or the budget.
- Show Roberto a screenshot in the scene before it ships.
