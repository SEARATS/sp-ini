import runpy
import struct
import sys
from pathlib import Path
from unittest.mock import patch
import unittest
from types import SimpleNamespace

from PIL import Image

from scripts.stock_uv import SIDE, add_coverage, coverage, weighted_thumbnail


class StockPreviewUVs(unittest.TestCase):
    def test_triangles_flip_v_and_repeat_across_both_seams(self):
        mask = coverage([(.1, .05, .4, .05, .1, .45)])
        self.assertEqual(mask.getpixel((SIDE//6, 5*SIDE//6)), 255)
        self.assertEqual(mask.getpixel((SIDE//6, SIDE//6)), 0)
        # An untranslated bounding box would cover neither top nor left.
        wrapped = coverage([(.8, -.2, 1.2, -.2, .8, .2)])
        self.assertEqual(wrapped.getpixel((1, SIDE//10)), 255)
        self.assertEqual(wrapped.getpixel((SIDE-2, SIDE-2)), 255)
        self.assertEqual(wrapped.getpixel((SIDE//2, SIDE//2)), 0)

    def test_renderer_slots_and_shared_atlas_union(self):
        left = (.05, .1, .4, .1, .05, .5)
        right = (.55, .1, .9, .1, .55, .5)
        tri = SimpleNamespace(indexCount=3, topology=0)
        masks = {}
        add_coverage(masks, struct.pack("<12f", *left, *right), [tri, tri], {(1, 2)}, {3})
        a, b = (SIDE//8, 3*SIDE//4), (5*SIDE//8, 3*SIDE//4)
        self.assertEqual([[masks[k].getpixel(p) for p in (a, b)] for k in (1, 2, 3)],
                         [[255, 0], [0, 255], [255, 255]])
        add_coverage(masks, struct.pack("<6f", *right), [tri], {(1,)}, set())
        self.assertEqual(masks[1].tobytes(), masks[3].tobytes())

    def test_unmapped_padding_has_less_influence_without_changing_source(self):
        image = Image.new("RGBA", (SIDE, SIDE), "green")
        image.paste("red", (0, 0, SIDE//2, SIDE))
        original = image.tobytes()
        mask = coverage([(0, 0, .49, 0, .49, 1), (0, 0, .49, 1, 0, 1)])
        hint = weighted_thumbnail(image, mask)
        self.assertGreater(hint.getpixel((14, 5))[0], 200)
        self.assertEqual(hint.getpixel((2, 5)), (255, 0, 0, 255))
        self.assertEqual(image.tobytes(), original)

    @classmethod
    def setUpClass(cls):
        scripts = Path(__file__).resolve().parents[1] / "scripts"
        with patch.object(sys, "path", [str(scripts), *sys.path]):
            cls.baker = runpy.run_path(str(scripts / "stock-preview-index.py"))

    def test_percent_tokens_in_a_hash_are_literal(self):
        # This synthetic pattern encodes a %O token. Passing the hash as a
        # console format string would substitute the second hash inside it.
        pixels = bytes(255 if i % 4 == 3 else (i*6 + i//16) % 256 for i in range(16*16*4))
        image = Image.frombytes("RGBA", (16, 16), pixels)
        texture = SimpleNamespace(image=image, m_Name="pattern", m_Width=16, m_Height=16, m_TextureFormat=4)
        archive = SimpleNamespace(textures={1: SimpleNamespace(read=lambda: texture)})
        rows, _ = self.baker["texture_index"](archive, {1: ["pattern"]}, {}, {})
        _, preview, _, _, collision = rows["pattern"]
        self.assertIn("%O", preview)
        self.assertEqual((len(preview), len(collision)), (166, 28))

    def test_only_preview_changes_for_the_same_pixels_with_different_uvs(self):
        image = Image.new("RGBA", (512, 256), "blue")
        image.paste("red", (0, 0, 256, 256))
        texture = SimpleNamespace(image=image, m_Name="paint", m_Width=512, m_Height=256, m_TextureFormat=4)
        archive = SimpleNamespace(textures={i: SimpleNamespace(read=lambda: texture) for i in (1, 2, 3)})
        paths = {1: ["left"], 2: ["right"], 3: ["unmapped"]}
        masks = {1: coverage([(0, 0, .49, 0, .49, 1)]), 2: coverage([(.51, 0, 1, 0, 1, 1)])}
        rows, materials = self.baker["texture_index"](archive, paths, {1: ["paint"]}, masks)
        self.assertEqual(len({row[1] for row in rows.values()}), 3)
        self.assertEqual(len({tuple(row[2:]) for row in rows.values()}), 1)
        name, preview, large, small, collision = rows["left"]
        self.assertEqual((name, preview[0], collision[0]), ("paint", "|", "L"))
        self.assertNotEqual(large, small)
        self.assertEqual(materials["paint"], [preview, collision, large])

    def test_missing_degenerate_and_fully_tiled_uvs_keep_the_regular_sample(self):
        image = Image.new("RGBA", (30, 11), "cyan")
        image.paste("black", (0, 0, 15, 11))
        plain = image.resize((16, 16), Image.Resampling.BOX).tobytes()
        for mask in (None, coverage([]), coverage([(0, 0, 0, 0, 0, 0)]),
                     coverage([(-1, -1, 1000, 0, 0, 1000)])):
            self.assertEqual(weighted_thumbnail(image, mask).tobytes(), plain)
