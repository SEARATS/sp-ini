import runpy
from pathlib import Path
from types import SimpleNamespace
import unittest

from PIL import Image


class StockPreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.baker = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/stock-preview-index.py"))

    def bake(self, image):
        texture = SimpleNamespace(image=image, m_Name="pattern", m_Width=image.width,
                                  m_Height=image.height, m_TextureFormat=4)
        archive = SimpleNamespace(textures={1: SimpleNamespace(read=lambda: texture)})
        return self.baker["texture_index"](archive, {1: ["a", "b"]}, {1: ["paint"]})

    def test_one_whole_image_hash_for_material_and_texture_aliases(self):
        image = Image.new("RGBA", (512, 256), "blue")
        image.paste("red", (0, 0, 256, 256))
        rows, materials = self.bake(image)
        name, preview, large, small = rows["a"]
        self.assertEqual((name, preview[0], len(preview)), ("pattern", "|", 166))
        self.assertNotEqual(large, small)
        self.assertEqual(rows["b"], rows["a"])
        self.assertEqual(materials["paint"], [preview, large])
        for color in ("red", "blue"):
            plain, _ = self.bake(Image.new("RGBA", image.size, color))
            self.assertNotEqual(preview, plain["a"][1])

    def test_percent_tokens_in_a_hash_are_literal(self):
        pixels = bytes(255 if i % 4 == 3 else (i*6 + i//16) % 256 for i in range(16*16*4))
        rows, _ = self.bake(Image.frombytes("RGBA", (16, 16), pixels))
        self.assertIn("%O", rows["a"][1])
        self.assertEqual(len(rows["a"][1]), 166)
