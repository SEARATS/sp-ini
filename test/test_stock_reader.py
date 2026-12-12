import unittest
from math import cos, sin
from reader.scan_kitbash import local_frame
from types import SimpleNamespace

from reader.stock_reader import StockArchive


class RotationMatching(unittest.TestCase):
    def test_local_frame_preserves_scale_and_handedness(self):
        points = [(0,0,0),(4,0,0),(0,2,0),(0,0,1)]
        c,s = cos(.7),sin(.7)
        transformed = [(x*c-y*s+4,z+3,-x*s-y*c) for x,y,z in points]
        for a,b in zip(local_frame(points),local_frame(transformed),strict=True):
            for x,y in zip(a,b):
                self.assertAlmostEqual(x,y)
        self.assertNotEqual(local_frame(points),local_frame([(x,y,-z) for x,y,z in points]))
        self.assertNotEqual(local_frame(points),local_frame([(2*x,2*y,2*z) for x,y,z in points]))
        self.assertEqual(local_frame([(1,0,0),(2,0,0),(3,0,0)]),[])


class ResourceLookup(unittest.TestCase):
    def test_inventory_can_resume_at_a_page_boundary(self):
        archive = StockArchive.__new__(StockArchive)
        archive.prefab_paths = {n:[str(n)] for n in range(193)}
        archive.prefabs = {n:SimpleNamespace(path_id=n, read=lambda: SimpleNamespace(m_Component=[]))
                           for n in archive.prefab_paths}
        def read_page(offset):
            scan = archive.mesh_inventory(True, offset)
            with self.assertRaises(StopIteration) as done:
                while True:
                    next(scan)
            return done.exception.value
        self.assertEqual(read_page(0), {"models":{}, "next":192, "total":193})
        self.assertEqual(read_page(192), {"models":{}, "next":None, "total":193})
        with self.assertRaises(ValueError):
            read_page(-1)
        archive = StockArchive.__new__(StockArchive)
        archive.prefab_paths = {n:[str(n)] for n in range(193)}
        archive.prefab_paths[192] = ["0"]
        archive.prefabs = {n:SimpleNamespace(path_id=n, read=lambda: SimpleNamespace(m_Component=[]))
                           for n in archive.prefab_paths}
        read_page(0)
        self.assertEqual([root for root,_ in archive._inventory_roots[:2]], [0,192])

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
