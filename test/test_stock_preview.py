from io import StringIO
import runpy
from unittest.mock import patch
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

    def test_reference_counts_merge_exact_aliases_before_encoding(self):
        def obj(scope, _name):
            # Two Unity object IDs, three references to the same content.
            mesh = SimpleNamespace(m_PathID=1 if scope == "a" else 2, m_FileID=0,
                                   read=lambda: {"positions": "xyz", "uvs": "uv"})
            component = SimpleNamespace(type=SimpleNamespace(name="MeshFilter"),
                                        read=lambda: SimpleNamespace(m_Mesh=mesh))
            return SimpleNamespace(read=lambda: SimpleNamespace(m_Component=[SimpleNamespace(component=component)]))

        archive = SimpleNamespace(scope_roots=["a", "b", "c"], mesh_object=obj,
                                  read=lambda _: [dict(drawable=True, path="body", scale=[1, 1, 1])])
        encoder = SimpleNamespace(stdin=StringIO(), stdout=StringIO('["preview",0,0,0,1]\n'))
        index = self.baker["mesh_index"]
        with patch.dict(index.__globals__, mesh_geometry=lambda mesh: mesh):
            meshes, hints, _ = index(archive, encoder)
        self.assertEqual(len(meshes), 3)
        self.assertEqual(len(hints), 1)
        self.assertEqual(encoder.stdin.getvalue(), "3 xyz uv\n")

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
