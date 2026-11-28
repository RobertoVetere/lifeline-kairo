"""Example forge script: a small quarter pipe with a metal coping (metres)."""
import math

from forge import *

reset()
budget(tris=500, max_size_m=1.0)
W, H, D = 0.6, 0.25, 0.35
# Quarter-circle transition from the toe (y = -D, z = 0) up to the deck (y = 0, z = H), then the back wall
curve = [(D * (1 - math.sin(t)), H * (1 - math.cos(t))) for t in [k / 8 * math.pi / 2 for k in range(9)]]
profile = [(-y, z) for y, z in curve + [(-0.03, H), (-0.03, 0.0)]]  # front faces -Y (forge convention)
ramp = extrude_profile("ramp", profile, W, color="wood")
coping = cylinder("coping", radius=0.012, depth=W, at=(0, 0, H), axis="x", sides=8, color="metal", base=False)
asset = join("quarter_pipe", ramp, coping)
set_origin_base(asset)
finish("quarter_pipe")
