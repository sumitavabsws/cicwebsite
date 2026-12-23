import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import repo_changes  # noqa: E402
from repo_changes import _ago, compare, group_of, summarise  # noqa: E402


def result(files, at, errors=(), truncated=False):
    """A crawl() result holding `files` ({path: (size, modified)})."""
    root = {"path": "/", "type": "dir", "children": []}
    for path, (size, modified) in files.items():
        node = root
        parts = [part for part in path.split("/") if part]
        for index, part in enumerate(parts[:-1]):
            folder = "/" + "".join(f"{p}/" for p in parts[: index + 1])
            child = next((c for c in node["children"] if c["path"] == folder), None)
            if child is None:
                child = {"path": folder, "type": "dir", "children": []}
                node["children"].append(child)
            node = child
        node["children"].append({"path": path, "type": "file", "size": size, "modified": modified})
    return {
        "generatedAt": at,
        "root": root,
        "errors": [{"path": p, "error": "timeout"} for p in errors],
        "stats": {"truncated": truncated},
    }


OLD = "2020-01-01T10:00:00+05:30"


class CompareTests(unittest.TestCase):
    def test_first_read_is_a_baseline(self):
        state = compare(None, result({"/A/x.iso": (10, OLD)}, "2026-12-01T10:00:00+05:30"))
        self.assertEqual(state["files"]["/A/x.iso"], [10, OLD, None, None])
        self.assertEqual(state["baselineAt"], "2026-12-01T10:00:00+05:30")

    def test_added_updated_removed(self):
        first = compare(
            None, result({"/A/keep": (1, OLD), "/A/grow": (1, OLD), "/A/gone": (1, OLD)}, _ago(2))
        )
        now = _ago(0)
        second = compare(first, result({"/A/keep": (1, OLD), "/A/grow": (2, OLD), "/B/new": (5, OLD)}, now))
        self.assertEqual(second["files"]["/A/keep"], [1, OLD, None, None])
        self.assertEqual(second["files"]["/A/grow"][2:], [now, "updated"])
        self.assertEqual(second["files"]["/B/new"][2:], [now, "added"])
        self.assertEqual(second["removed"]["/A/gone"][2], now)

    def test_file_still_uploading_stays_added(self):
        first = compare(None, result({}, _ago(3)))
        second = compare(first, result({"/A/big.iso": (100, OLD)}, _ago(2)))
        third = compare(second, result({"/A/big.iso": (900, OLD)}, _ago(1)))
        self.assertEqual(third["files"]["/A/big.iso"][3], "added")

    def test_unreadable_folder_is_not_removed(self):
        first = compare(None, result({"/A/deep/x": (1, OLD), "/B/y": (1, OLD)}, _ago(2)))
        second = compare(first, result({"/B/y": (1, OLD)}, _ago(1), errors=["/A/deep/"]))
        self.assertIn("/A/deep/x", second["files"])
        self.assertEqual(second["removed"], {})

    def test_truncated_read_removes_nothing(self):
        first = compare(None, result({"/A/x": (1, OLD)}, _ago(2)))
        second = compare(first, result({}, _ago(1), truncated=True))
        self.assertIn("/A/x", second["files"])
        self.assertEqual(second["removed"], {})

    def test_removed_file_coming_back_is_added(self):
        first = compare(None, result({"/A/x": (1, OLD)}, _ago(3)))
        second = compare(first, result({}, _ago(2)))
        third = compare(second, result({"/A/x": (1, OLD)}, _ago(1)))
        self.assertNotIn("/A/x", third["removed"])
        self.assertEqual(third["files"]["/A/x"][3], "added")


class SummaryTests(unittest.TestCase):
    def test_group_of(self):
        self.assertEqual(group_of("/Ansys/2025R1/Disk1/setup.exe"), "/Ansys/2025R1/")
        self.assertEqual(group_of("/STATA/Setup.exe"), "/STATA/")
        self.assertEqual(group_of("/readme.txt"), "/")

    def test_groups_by_folder_newest_first(self):
        recent = _ago(1)
        state = {
            "files": {
                "/Old/a": [1, OLD, None, None],
                "/STATA/setup.exe": [7, recent, None, None],
                "/Ansys/2025R1/Disk1/x": [3, OLD, _ago(0), "added"],
                "/Ansys/2025R1/Disk2/y": [4, OLD, _ago(0), "added"],
            },
            "removed": {"/MATLAB/R2019a/old.iso": [9, OLD, _ago(2)]},
        }
        summary = summarise(state, 30)
        paths = [group["path"] for group in summary["groups"]]
        self.assertEqual(paths, ["/Ansys/2025R1/", "/STATA/", "/MATLAB/R2019a/"])
        ansys = summary["groups"][0]
        self.assertEqual(ansys["counts"]["added"], 2)
        self.assertEqual(ansys["bytes"], 7)
        self.assertEqual(summary["groups"][1]["counts"]["changed"], 1)
        self.assertIsNone(summary["groups"][2]["files"][0]["url"])
        self.assertEqual(summary["totals"], {"added": 2, "updated": 0, "changed": 1, "removed": 1})

    def test_window_excludes_older_changes(self):
        state = {"files": {"/A/x": [1, OLD, _ago(40), "added"]}, "removed": {}}
        self.assertEqual(summarise(state, 30)["groups"], [])
        self.assertEqual(len(summarise(state, 90)["groups"]), 1)


class StateFileTests(unittest.TestCase):
    def test_save_and_load_round_trip(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "sweep.json.gz"
            with patch.dict("os.environ", {"CIC_SWREPO_SWEEP_PATH": str(path)}):
                repo_changes.save_state({"sweptAt": "x", "files": {}, "removed": {}})
                repo_changes._state = None
                self.assertEqual(repo_changes.load_state()["sweptAt"], "x")


class FolderTotalsTests(unittest.TestCase):
    def test_totals_cover_every_level_and_annotate_listings(self):
        state = {
            "sweptAt": "2026-12-15T20:00:00+05:30",
            "files": {
                "/A/x": [10, OLD, None, None],
                "/A/B/C/y": [5, OLD, None, None],
                "/z": [1, OLD, None, None],
            },
            "removed": {},
        }
        with patch.object(repo_changes, "load_state", return_value=state):
            repo_changes._totals_cache = None
            totals = repo_changes.folder_totals()
            self.assertEqual(totals["folders"]["/"], [16, 3])
            self.assertEqual(totals["folders"]["/A/"], [15, 2])
            self.assertEqual(totals["folders"]["/A/B/C/"], [5, 1])

            import repo_index

            node = {"path": "/A/", "type": "dir", "children": [
                {"path": "/A/B/", "type": "dir", "children": []},
                {"path": "/A/E/", "type": "dir", "children": []},
                {"path": "/A/x", "type": "file", "size": 10},
            ]}
            out = repo_index._trim(node, 1, repo_index._totals())
            self.assertEqual((out["totalSize"], out["totalFiles"]), (15, 2))
            self.assertEqual(out["children"][0]["totalSize"], 5)
            self.assertEqual(out["children"][1]["totalSize"], 0)  # empty folder
            self.assertNotIn("totalSize", out["children"][2])


if __name__ == "__main__":
    unittest.main()
