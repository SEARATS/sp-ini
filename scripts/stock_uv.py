"""Build temporary UV coverage masks for the stock preview baker only."""
from collections import defaultdict
import json
import math
from pathlib import Path
import struct
import subprocess

from PIL import Image, ImageChops, ImageDraw, ImageStat

SIDE = 128


def coverage(triangles):
    """Union triangle coverage in image space, including repeat-wrapped UVs."""
    mask = Image.new("L", (SIDE, SIDE))
    draw = ImageDraw.Draw(mask)
    for u, v, s, t, x, y in triangles:
        if (s-u)*(y-v) == (x-u)*(t-v):
            continue
        # Fast path for the common non-tiled atlas.
        if 0 <= u <= 1 and 0 <= s <= 1 and 0 <= x <= 1 and 0 <= v <= 1 and 0 <= t <= 1 and 0 <= y <= 1:
            draw.polygon((u*SIDE, (1-v)*SIDE, s*SIDE, (1-t)*SIDE, x*SIDE, (1-y)*SIDE), fill=255)
            continue
        left, right = math.floor(min(u, s, x)), math.ceil(max(u, s, x))
        bottom, top = math.floor(min(v, t, y)), math.ceil(max(v, t, y))
        if (right-left)*(top-bottom) > 64:
            # Bound pathological tiling. A full mask gives the normal preview.
            return Image.new("L", mask.size, 255)
        for i in range(left, right):
            for j in range(bottom, top):
                draw.polygon(((u-i)*SIDE, (j+1-v)*SIDE, (s-i)*SIDE, (j+1-t)*SIDE,
                              (x-i)*SIDE, (j+1-y)*SIDE), fill=255)
    return mask


def weighted_thumbnail(image, mask, plain=None):
    """Keep the texture coordinates intact. Suppress unused colors before compression."""
    box = Image.Resampling.BOX
    if plain is None:
        plain = image.resize((16, 16), box)
    if mask is None or mask.getextrema() != (0, 255):
        return plain
    # Premultiplied RGBA downsampling averages only covered pixels per cell.
    # Fill empty cells from the covered mean so atlas padding can't tint the DC term.
    sample = image.resize(mask.size, box).convert("RGB")
    mean = tuple(round(x) for x in ImageStat.Stat(sample, mask).mean)
    sample.putalpha(mask)
    cells = sample.resize(plain.size, box)
    used = cells.getchannel("A").point(lambda a: 255 if a else 0)
    filled = Image.composite(cells.convert("RGB"), Image.new("RGB", plain.size, mean), used)
    # A shared texture can have additional consumers outside the stock catalog.
    return Image.blend(plain.convert("RGB"), filled, .9).convert("RGBA")


def ini_bindings(data, textures, materials, mesh_ids):
    script = Path(__file__).with_name("stock-uv-bindings.ts")
    rows = subprocess.check_output(["node", "--require", "tsx/cjs", str(script), str(data)])
    bindings = defaultdict(set)
    for roots, name, kind, path in json.loads(rows):
        texture = (textures if kind == "texture" else materials).get(path.strip("/"))
        if texture is None:
            continue
        for root in roots:
            pid = mesh_ids.get((root.strip("/"), name))
            if pid is not None:
                bindings[pid].add(texture)
                break
    return bindings


def add_coverage(masks, uvs, groups, surfaces, overrides):
    """Apply explicit INI materials to the entire mesh and renderer slots to their own faces."""
    # Multi-slot offsets are reliable only for triangle lists. Never guess a slot.
    single = {slots[0] for slots in surfaces if len(slots) == 1 and slots[0] is not None}
    whole = overrides | single
    split = any(len(slots) > 1 for slots in surfaces) and all(g.topology == 0 for g in groups)
    if split and sum(g.indexCount for g in groups)*8 == len(uvs):
        spans = [g.indexCount*8 for g in groups]
    else:
        spans = [len(uvs)]
        split = False
    offset = 0
    for slot, size in enumerate(spans):
        targets = whole.copy()
        if split:
            for slots in surfaces:
                if len(slots) > 1 and slot < len(slots) and slots[slot] is not None:
                    targets.add(slots[slot])
        start, offset = offset, offset+size
        if not targets or not size:
            continue
        mask = coverage(struct.iter_unpack("<6f", memoryview(uvs)[start:offset]))
        if mask.getbbox():
            for texture in targets:
                masks[texture] = ImageChops.lighter(masks[texture], mask) if texture in masks else mask
