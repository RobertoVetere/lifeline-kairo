"""Modelling helpers, export, preview and validation for presepe forge (Blender as a Python module)."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path

import bpy  # must come first: it makes bmesh and mathutils importable
import bmesh
from mathutils import Vector

__all__ = [
    "PALETTE", "reset", "material", "box", "cylinder", "sphere", "cone", "extrude_profile", "join", "bevel",
    "array", "mirror", "boolean", "set_origin_base", "smooth", "flat", "import_glb", "decimate", "budget",
    "export_glb", "preview", "report", "finish",
]

# Shared low-poly palette: name -> sRGB (0–1, as a designer picks it; converted to linear for Blender).
# Games may override by assigning PALETTE[name] = (r, g, b).
PALETTE: dict[str, tuple[float, float, float]] = {
    "wood": (0.55, 0.33, 0.16), "wood_dark": (0.32, 0.18, 0.09), "metal": (0.62, 0.64, 0.68),
    "steel_dark": (0.22, 0.23, 0.26), "concrete": (0.62, 0.61, 0.58), "grass": (0.30, 0.55, 0.22),
    "leaf": (0.20, 0.45, 0.18), "rock": (0.45, 0.43, 0.40), "sand": (0.86, 0.76, 0.52),
    "water": (0.15, 0.45, 0.70), "red": (0.80, 0.16, 0.12), "orange": (0.95, 0.50, 0.10),
    "yellow": (0.98, 0.82, 0.20), "blue": (0.18, 0.35, 0.80), "white": (0.92, 0.92, 0.90),
    "black": (0.05, 0.05, 0.06), "skin": (0.93, 0.70, 0.55), "rubber": (0.12, 0.12, 0.13),
}

_BUDGET = {"tris": 5000, "max_size_m": None}


def _linear(rgb):
    """sRGB (0–1) to linear, the space Blender's colour inputs use."""
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)


def reset() -> None:
    """Empties the scene (factory settings, no default cube). Call it first in every forge script."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _BUDGET.update({"tris": 5000, "max_size_m": None})


def budget(tris: int = 5000, max_size_m: float | None = None) -> None:
    """Sets the asset's budget: triangle limit and (optional) largest dimension in metres. The report warns above it."""
    _BUDGET.update({"tris": tris, "max_size_m": max_size_m})


def material(name: str, color: tuple[float, float, float] | None = None, roughness: float = 0.8,
             metallic: float = 0.0, emission: float = 0.0) -> bpy.types.Material:
    """Returns (or creates) a flat-colour PBR material. `name` may be a PALETTE entry; `color` (sRGB 0–1) overrides it."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    rgb = _linear(color or PALETTE.get(name, (0.8, 0.8, 0.8)))
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    m.diffuse_color = (*rgb, 1)
    return m


def _finish_obj(obj: bpy.types.Object, name: str, color: str | None) -> bpy.types.Object:
    obj.name = name
    if color:
        obj.data.materials.clear()
        obj.data.materials.append(material(color))
    flat(obj)
    return obj


def box(name: str, size=(1.0, 1.0, 1.0), at=(0.0, 0.0, 0.0), color: str | None = None, base: bool = True):
    """Box of `size` metres (x, y, z). With `base`, `at` is the centre of its bottom face."""
    sx, sy, sz = size
    z = at[2] + (sz / 2 if base else 0)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(at[0], at[1], z))
    obj = bpy.context.active_object
    obj.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    return _finish_obj(obj, name, color)


def cylinder(name: str, radius=0.5, depth=1.0, at=(0.0, 0.0, 0.0), sides=12, axis="z", color: str | None = None,
             base: bool = True):
    """Cylinder with `sides` (low-poly: 6–16). `axis` x|y|z. With `base` and axis z, `at` is its bottom centre."""
    rot = {"x": (0, math.pi / 2, 0), "y": (math.pi / 2, 0, 0), "z": (0, 0, 0)}[axis]
    z = at[2] + (depth / 2 if base and axis == "z" else 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius, depth=depth, location=(at[0], at[1], z), rotation=rot)
    obj = bpy.context.active_object
    bpy.ops.object.transform_apply(rotation=True)
    return _finish_obj(obj, name, color)


def sphere(name: str, radius=0.5, at=(0.0, 0.0, 0.0), subdivisions=2, color: str | None = None):
    """Low-poly icosphere (subdivisions 1–3) centred at `at`."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=radius, location=at)
    return _finish_obj(bpy.context.active_object, name, color)


def cone(name: str, radius=0.5, depth=1.0, at=(0.0, 0.0, 0.0), sides=8, radius_top=0.0, color: str | None = None):
    """Cone or frustum standing on `at` (its base centre)."""
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=radius_top, depth=depth,
                                    location=(at[0], at[1], at[2] + depth / 2))
    return _finish_obj(bpy.context.active_object, name, color)


def extrude_profile(name: str, profile: list[tuple[float, float]], width: float, color: str | None = None,
                    axis: str = "x"):
    """Closed 2D profile [(y, z), …] (metres, counter-clockwise) extruded `width` along X, centred on X = 0.
    Ramps, rails, mouldings, letters: anything with a constant section."""
    bm = bmesh.new()
    half = width / 2
    left = [bm.verts.new((-half, y, z)) for y, z in profile]
    right = [bm.verts.new((half, y, z)) for y, z in profile]
    bm.faces.new(left[::-1])
    bm.faces.new(right)
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left[i], left[j], right[j], right[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    if axis != "x":
        obj.rotation_euler[2] = math.pi / 2
        _apply(obj, rotation=True)
    return _finish_obj(obj, name, color)


def _select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def _apply(obj, **kw):
    _select_only([obj])
    bpy.ops.object.transform_apply(**kw)


def join(name: str, *objs):
    """Joins objects into one mesh (keeps their materials). Fewer objects = fewer draw calls."""
    objs = [o for o in objs if o is not None]
    _select_only(objs)
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    return obj


def bevel(obj, width=0.01, segments=1):
    """Bevels edges (applied). One segment keeps the low-poly look while catching light on the edges."""
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width, mod.segments, mod.limit_method = width, segments, "ANGLE"
    _apply_modifier(obj, mod)
    return obj


def array(obj, count=3, offset=(1.0, 0.0, 0.0)):
    """Repeats `obj` `count` times with a constant offset in metres (applied)."""
    mod = obj.modifiers.new("array", "ARRAY")
    mod.count, mod.use_relative_offset, mod.use_constant_offset = count, False, True
    mod.constant_offset_displace = offset
    _apply_modifier(obj, mod)
    return obj


def mirror(obj, axis="x"):
    """Mirrors `obj` across its origin plane on `axis` (applied, merged at the seam)."""
    mod = obj.modifiers.new("mirror", "MIRROR")
    mod.use_axis = [axis == "x", axis == "y", axis == "z"]
    mod.use_clip = True
    _apply_modifier(obj, mod)
    return obj


def boolean(obj, cutter, op="DIFFERENCE"):
    """Boolean (DIFFERENCE, UNION, INTERSECT) with `cutter`, applied; the cutter is deleted."""
    mod = obj.modifiers.new("bool", "BOOLEAN")
    mod.operation, mod.object, mod.solver = op, cutter, "EXACT"
    _apply_modifier(obj, mod)
    bpy.data.objects.remove(cutter, do_unlink=True)
    return obj


def _apply_modifier(obj, mod):
    _select_only([obj])
    bpy.ops.object.modifier_apply(modifier=mod.name)


def flat(obj):
    """Flat shading (the low-poly look)."""
    for p in obj.data.polygons:
        p.use_smooth = False
    return obj


def smooth(obj, angle_deg=35):
    """Smooth shading with sharp edges kept above `angle_deg`."""
    _select_only([obj])
    bpy.ops.object.shade_auto_smooth(angle=math.radians(angle_deg))
    return obj


def set_origin_base(obj):
    """Moves the origin to the centre of the object's bottom (so it sits on the floor when placed at y = 0)."""
    _select_only([obj])
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    cx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2
    cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2
    bpy.context.scene.cursor.location = (cx, cy, min(p.z for p in pts))
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    obj.location = (0, 0, 0)
    return obj


def import_glb(path: str):
    """Imports a GLB/GLTF (a pack model, an AI-generated mesh…) and returns its mesh objects."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [o for o in bpy.data.objects if o not in before and o.type == "MESH"]


def decimate(obj, target_tris: int):
    """Reduces `obj` to about `target_tris` triangles (collapse), e.g. to bring an AI-generated mesh into budget."""
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if tris <= target_tris:
        return obj
    mod = obj.modifiers.new("decimate", "DECIMATE")
    mod.ratio = max(0.001, target_tris / tris)
    _apply_modifier(obj, mod)
    return obj


def _meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]


def _bounds(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def report(name: str) -> dict:
    """Triangles, size, materials and budget warnings of the current scene."""
    objs = _meshes()
    tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    lo, hi = _bounds(objs) if objs else (Vector(), Vector())
    size = [round(hi[i] - lo[i], 4) for i in range(3)]
    mats = sorted({s.material.name for o in objs for s in o.material_slots if s.material})
    warnings = []
    if tris > _BUDGET["tris"]:
        warnings.append(f"{tris} triangles, budget {_BUDGET['tris']}")
    if _BUDGET["max_size_m"] and max(size) > _BUDGET["max_size_m"]:
        warnings.append(f"largest side {max(size):.3f} m, budget {_BUDGET['max_size_m']} m")
    if objs and abs(lo.z) > 0.002:
        warnings.append(f"bottom at z = {lo.z:.3f} m, not on the floor (use set_origin_base or base=True)")
    if len(objs) > 4:
        warnings.append(f"{len(objs)} separate meshes: join() them to save draw calls")
    if len(mats) > 6:
        warnings.append(f"{len(mats)} materials: each one is a draw call")
    return {"name": name, "triangles": tris, "meshes": len(objs), "materials": mats,
            "size_m": {"x": size[0], "y": size[1], "z": size[2]}, "budget": dict(_BUDGET), "warnings": warnings}


def export_glb(path: str) -> str:
    """Exports the visible meshes to a binary glTF (Y up), applying modifiers."""
    path = str(path)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, use_visible=True,
                              export_yup=True)
    return path


def preview(path: str, size: int = 480, samples: int = 12) -> str:
    """Renders a 2×2 sheet with a 10 cm floor grid so the asset can be checked by eye.
    Layout: top row 3/4 view | front view; bottom row side view (from +X) | top view.
    Convention: the asset's front faces -Y (glTF: +Z towards the viewer), up is +Z."""
    objs = _meshes()
    lo, hi = _bounds(objs)
    centre = (lo + hi) / 2
    radius = max((hi - lo).length / 2, 0.05)
    scene = bpy.context.scene
    helpers = []

    # Floor grid every 10 cm (helps read real size)
    grid_half = max(0.3, math.ceil(radius * 1.6 / 0.1) * 0.1)
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=int(grid_half * 20), y_subdivisions=int(grid_half * 20),
                                    size=grid_half * 2, location=(centre.x, centre.y, lo.z - 0.0005))
    grid = bpy.context.active_object
    wire = grid.modifiers.new("wire", "WIREFRAME")
    wire.thickness = 0.0015
    grid.data.materials.append(material("_forge_grid", (0.35, 0.37, 0.40), roughness=1))
    helpers.append(grid)

    bpy.ops.object.light_add(type="SUN", location=(centre.x + 1, centre.y - 1, hi.z + 2))
    sun = bpy.context.active_object
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(35))
    helpers.append(sun)
    world = scene.world or bpy.data.worlds.new("_forge_world")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.78, 0.82, 0.88, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.9

    bpy.ops.object.camera_add()
    cam = bpy.context.active_object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = radius * 2.6
    scene.camera = cam
    helpers.append(cam)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.film_transparent = False

    d = radius * 4
    views = {
        "3/4": ((centre.x + d * 0.7, centre.y - d * 0.7, centre.z + d * 0.5)),
        "front": ((centre.x, centre.y - d, centre.z)),
        "side": ((centre.x + d, centre.y, centre.z)),
        "top": ((centre.x, centre.y, centre.z + d)),
    }
    tiles = []
    tmp = Path(path).with_suffix("")
    for i, (label, loc) in enumerate(views.items()):
        cam.location = loc
        direction = centre - Vector(loc)
        cam.rotation_euler = direction.to_track_quat("-Z", "Y" if label != "top" else "Y").to_euler()
        if label == "top":
            cam.rotation_euler = (0, 0, 0)
        out = f"{tmp}.{i}.png"
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        tiles.append(out)

    # Tile the four renders into one image (numpy ships with bpy)
    import numpy as np
    imgs = []
    for f in tiles:
        im = bpy.data.images.load(f)
        a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)
        imgs.append(a)
        bpy.data.images.remove(im)
        os.remove(f)
    top = np.concatenate([imgs[2], imgs[3]], axis=1)  # image rows go bottom-up in Blender
    bottom = np.concatenate([imgs[0], imgs[1]], axis=1)
    sheet = np.concatenate([top, bottom], axis=0)
    out_img = bpy.data.images.new("_forge_sheet", width=sheet.shape[1], height=sheet.shape[0], alpha=False)
    out_img.pixels = sheet.ravel()
    out_img.filepath_raw = str(path)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)

    for h in helpers:
        bpy.data.objects.remove(h, do_unlink=True)
    return str(path)


def finish(name: str, out_dir: str | None = None, render: bool = True) -> dict:
    """Exports `<name>.glb`, renders `<name>.preview.png` and writes `<name>.report.json` into `out_dir`
    (default: $FORGE_OUT or ./assets-out). Returns the report. Call it at the end of a forge script."""
    out = Path(out_dir or os.environ.get("FORGE_OUT") or "assets-out")
    out.mkdir(parents=True, exist_ok=True)
    rep = report(name)
    rep["glb"] = export_glb(out / f"{name}.glb")
    rep["glb_bytes"] = os.path.getsize(rep["glb"])
    if render:
        rep["preview"] = preview(out / f"{name}.preview.png")
    (out / f"{name}.report.json").write_text(json.dumps(rep, indent=2))
    print("FORGE_REPORT " + json.dumps(rep))
    return rep
