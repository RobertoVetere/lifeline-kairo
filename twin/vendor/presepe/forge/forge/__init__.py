"""presepe forge: headless Blender helpers for building game assets from Python scripts.

A forge script is a plain bpy script that imports these helpers:

    from forge import *
    reset()
    body = box("body", size=(0.4, 0.2, 0.1), color="wood")
    ...

`fw forge <script.py>` runs it, then exports `<name>.glb`, renders `<name>.preview.png` (4 views with a 10 cm
grid, for Claude to look at) and writes `<name>.report.json` (triangles, size in metres, materials, warnings).
Units are metres, Z up in Blender (exported as Y up in glTF), the front faces -Y. Origins sit at the base of the
object. Preview layout: 3/4 | front on top, side | top below.
"""
from .core import *  # noqa: F401,F403
