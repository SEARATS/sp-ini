import unittest
from types import SimpleNamespace

from reader.stock_reader import StockArchive


class ResourceLookup(unittest.TestCase):
    def setUp(self):
        self.archive = StockArchive.__new__(StockArchive)
        self.archive.paths = {"models/panel": {1}}
        self.archive.prefabs = {}
        self.archive.materials = {1: SimpleNamespace(path_id=1, read=lambda: "local")}
        self.archive.textures = {}
        self.archive.names = {("Material", "panel"): [SimpleNamespace(path_id=2, read=lambda: "other")]}

    def test_resource_path_wins_over_an_unrelated_serialized_name(self):
        self.assertEqual(self.archive.find("Material", "panel", "/Models/Panel"), "local")
        self.assertEqual(self.archive.find("Material", "panel", "missing"), "other")

    def test_embedded_and_ambiguous_assets_are_not_guessed(self):
        self.archive.paths["models/panel"].add(3)
        self.archive.prefabs[3] = object()
        self.assertIsNone(self.archive.find("Material", "unknown", "models/panel"))
        self.archive.prefabs.clear()
        self.archive.materials[3] = SimpleNamespace(path_id=3, read=lambda: "second")
        self.assertIsNone(self.archive.find("Material", "unknown", "models/panel"))

    def test_only_the_requested_asset_type_is_considered(self):
        self.assertIsNone(self.archive.find("Texture2D", "panel", "models/panel"))
        self.archive.paths["models/panel"].add(4)
        self.archive.textures[4] = SimpleNamespace(path_id=4, read=lambda: "diffuse")
        self.assertEqual(self.archive.find("Texture2D", "panel", "models/panel"), "diffuse")
