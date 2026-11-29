"""
Family minivan for the twin, prepared from "Minivan" by Han66st (CC BY 4.0,
https://sketchfab.com/3d-models/minivan-0d8e9b33b6114387b226f2c7d9d696fd), via Objaverse.

The twin replaces every material with its X-ray shader, so this script only names the parts the twin
looks for (glass, headlight, taillight, wheel), drops the textures and puts the car on the floor.
Run: npx fw forge assets-src/minivan.py --out public/models
"""
import sys
from pathlib import Path

import bpy
from forge import *  # noqa: F401,F403
from forge.core import export_glb, import_glb, preview, report, reset

HERE = Path(__file__).resolve().parent
OUT = Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else HERE.parent / "public" / "models"

reset()
parts = import_glb(str(HERE / "minivan-source.glb"))
by_material = {"kaca": "glass", "Material.013": "headlight", "Material.012": "taillight"}
for o in parts:
    mat = o.material_slots[0].material.name if o.material_slots and o.material_slots[0].material else ""
    if o.name.startswith("Cylinder"):
        o.name = "wheel_" + o.name
    elif mat in by_material:
        o.name = by_material[mat]
    else:
        o.name = "body_" + mat.replace(".", "_")
    o.data.materials.clear()
# Front door glass as separate meshes so the twin can roll it down (side-facing glass ahead of the B-pillar).
import bmesh  # noqa: E402

glass = next(o for o in parts if o.name == "glass")
for side, sign in (("left", 1), ("right", -1)):
    bm = bmesh.new()
    bm.from_mesh(glass.data)
    bm.faces.ensure_lookup_table()
    keep = [f for f in bm.faces if f.normal.x * sign > 0.6 and f.calc_center_median().y < -0.2]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep], context="FACES")
    mesh = bpy.data.meshes.new(f"door_window_{side}")
    bm.to_mesh(mesh)
    bm.free()
    win = bpy.data.objects.new(f"door_window_{side}", mesh)
    win.matrix_world = glass.matrix_world.copy()  # unparented: its translation then moves along world up
    glass.users_collection[0].objects.link(win)
    print("window", side, len(mesh.polygons), "faces")
bm = bmesh.new()
bm.from_mesh(glass.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if abs(f.normal.x) > 0.6 and f.calc_center_median().y < -0.2], context="FACES")
bm.to_mesh(glass.data)
bm.free()

for img in list(bpy.data.images):
    bpy.data.images.remove(img)

# Floor at z = 0; the front already faces -Y (glTF +Z), which is what the twin expects.
lo = min((o.matrix_world @ v.co).z for o in parts for v in o.data.vertices)
for root in [o for o in bpy.data.objects if o.parent is None]:
    root.location.z -= lo

print(report("minivan"))
export_glb(str(OUT / "minivan.glb"))
preview(str(OUT.parent.parent / "assets-src" / "minivan-preview.png"))
