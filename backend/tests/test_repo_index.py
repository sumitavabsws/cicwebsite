import gzip
import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import HTTPError

from fastapi import HTTPException
from starlette.requests import Request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import repo_index

ROOT = "http://swrepo.test/"


def listing(*rows):
    """Apache autoindex page with (href, modified, size) rows."""
    body = "".join(
        f'<tr><td valign="top"><img src="/icons/folder.gif" alt="[DIR]"></td>'
        f'<td><a href="{href}">{href}</a></td><td align="right">{modified}  </td>'
        f'<td align="right">{size}</td><td>&nbsp;</td></tr>'
        for href, modified, size in rows
    )
    return (
        "<html><body><h1>Index of /</h1><table>"
        '<tr><th><img src="/icons/blank.gif" alt="[ICO]"></th><th><a href="?C=N;O=D">Name</a></th>'
        '<th><a href="?C=M;O=A">Last modified</a></th><th><a href="?C=S;O=A">Size</a></th>'
        '<th><a href="?C=D;O=A">Description</a></th></tr>'
        '<tr><th colspan="5"><hr></th></tr>'
        '<tr><td><img src="/icons/back.gif" alt="[PARENTDIR]"></td><td><a href="/">Parent Directory</a></td>'
        "<td>&nbsp;</td><td align=\"right\">  - </td><td>&nbsp;</td></tr>"
        f"{body}</table></body></html>"
    )


SITE = {
    ROOT: listing(
        ("MATLAB/", "2026-11-20 11:17", "  - "),
        ("IBM%20SPSS%20Statistics%20&amp;%20Amos%2029.0%20Win,%20Mac/", "2023-06-07 16:18", "  - "),
        ("IIT%20KGP%20All%20Adobe%20Apps_en_US_WIN_64.zip", "2025-09-03 17:58", " 33G"),
        ("captive.tar.gz", "2021-04-13 12:49", "1.8K"),
    ),
    ROOT + "MATLAB/": listing(("Matlab2026B/", "2026-11-20 11:17", "  - ")),
    ROOT + "MATLAB/Matlab2026B/": listing(
        ("R2026b_Linux.iso", "2026-11-20 11:00", " 20G"),
        ("archives/", "2026-11-20 11:00", "  - "),
    ),
    ROOT + "MATLAB/Matlab2026B/archives/": listing(("deep.bin", "2026-11-20 11:00", "1.0M")),
    ROOT + "IBM%20SPSS%20Statistics%20&%20Amos%2029.0%20Win,%20Mac/": listing(
        ("Setup.exe", "2023-06-07 16:18", "512M"),
    ),
}


def fake_fetch(url, timeout):
    if url not in SITE:
        raise TimeoutError("timed out")
    return SITE[url]


def find(node, path):
    if node["path"] == path:
        return node
    for child in node.get("children", []):
        found = find(child, path)
        if found:
            return found
    return None


class ParseListingTests(unittest.TestCase):
    def test_parses_rows_and_skips_sort_and_parent_links(self):
        entries = repo_index.parse_listing(SITE[ROOT], ROOT)
        self.assertEqual(
            [entry["name"] for entry in entries],
            [
                "MATLAB",
                "IBM SPSS Statistics & Amos 29.0 Win, Mac",
                "IIT KGP All Adobe Apps_en_US_WIN_64.zip",
                "captive.tar.gz",
            ],
        )
        adobe = entries[2]
        self.assertEqual(adobe["type"], "file")
        self.assertEqual(adobe["size"], 33 * 1024**3)
        self.assertEqual(adobe["sizeLabel"], "33G")
        self.assertEqual(adobe["url"], ROOT + "IIT%20KGP%20All%20Adobe%20Apps_en_US_WIN_64.zip")
        self.assertEqual(adobe["modified"], "2025-09-03T17:58:00+05:30")
        self.assertEqual(entries[0]["type"], "dir")
        self.assertNotIn("size", entries[0])

    def test_parse_size(self):
        self.assertEqual(repo_index.parse_size("1.8K"), int(1.8 * 1024))
        self.assertEqual(repo_index.parse_size("499M"), 499 * 1024**2)
        self.assertEqual(repo_index.parse_size("17"), 17)
        self.assertIsNone(repo_index.parse_size("  - "))


class CrawlTests(unittest.TestCase):
    def test_crawl_builds_tree_and_stops_at_max_depth(self):
        with patch.object(repo_index, "fetch", fake_fetch):
            index = repo_index.crawl(ROOT, max_depth=2, workers=2, timeout=1)

        root = index["root"]
        linux_iso = find(root, "/MATLAB/Matlab2026B/R2026b_Linux.iso")
        self.assertEqual(linux_iso["size"], 20 * 1024**3)
        archives = find(root, "/MATLAB/Matlab2026B/archives/")
        self.assertEqual(archives["partial"], "depth")
        self.assertEqual(archives["children"], [])
        self.assertTrue(index["stats"]["truncated"])
        self.assertEqual(find(root, "/MATLAB/")["size"], 20 * 1024**3)
        spss = find(root, "/IBM SPSS Statistics & Amos 29.0 Win, Mac/")
        self.assertEqual(spss["fileCount"], 1)
        self.assertEqual(index["errors"], [])

    def test_failed_subfolder_is_recorded_not_fatal(self):
        site = dict(SITE)
        del site[ROOT + "MATLAB/"]
        with patch.object(repo_index, "fetch", lambda url, timeout: fake_fetch_from(site, url)):
            index = repo_index.crawl(ROOT, max_depth=3, workers=2, timeout=1)
        self.assertEqual(find(index["root"], "/MATLAB/")["partial"], "error")
        self.assertEqual(index["errors"][0]["path"], "/MATLAB/")


def fake_fetch_from(site, url):
    if url not in site:
        raise TimeoutError("timed out")
    return site[url]


class EndpointTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.index_file = Path(temp.name) / "swrepo_index.json"
        env = patch.dict(
            "os.environ",
            {"CIC_SWREPO_INDEX_PATH": str(self.index_file), "CIC_SOFTWARE_REPOSITORY_URL": ROOT},
        )
        env.start()
        self.addCleanup(env.stop)
        self.reset_state()
        self.addCleanup(self.reset_state)
        self.allowed = True
        repo_index.configure(lambda request: self.allowed)
        self.addCleanup(repo_index.configure, lambda request: True)
        self.site = dict(SITE)
        fetch = patch.object(repo_index, "fetch", lambda url, timeout: fake_fetch_from(self.site, url))
        fetch.start()
        self.addCleanup(fetch.stop)

    def reset_state(self):
        if repo_index._background is not None:
            repo_index._background.join()
        if repo_index._save_timer is not None:
            repo_index._save_timer.cancel()
        repo_index._save_timer = None
        repo_index._cache = None
        repo_index._cache_path = None
        repo_index._cache_mtime = 0.0
        repo_index._last_full_crawl = 0.0
        repo_index._background = None
        repo_index._manifest_cache.clear()

    def request(self, accept_encoding="gzip, deflate", if_none_match=None):
        headers = [(b"accept-encoding", accept_encoding.encode())]
        if if_none_match:
            headers.append((b"if-none-match", if_none_match.encode()))
        return Request({"type": "http", "method": "GET", "path": "/", "headers": headers})

    @staticmethod
    def body(response):
        if response.headers.get("content-encoding") == "gzip":
            return json.loads(gzip.decompress(response.body))
        return json.loads(response.body)

    def list(self, path, depth=2, **kwargs):
        response = repo_index.list_folder(self.request(**kwargs), path=path, depth=depth)
        return response, (self.body(response) if response.status_code == 200 else None)

    def index(self, depth=20):
        response = repo_index.get_repo_index(self.request(), depth=depth)
        return self.body(response)

    def status_of(self, call):
        with self.assertRaises(HTTPException) as raised:
            call()
        return raised.exception.status_code

    def test_folder_is_read_live_so_changes_show_on_the_next_visit(self):
        _, payload = self.list("/MATLAB/")
        self.assertFalse(payload["stale"])
        self.assertEqual(payload["parent"], "/")
        versions = payload["node"]["children"]
        self.assertEqual([c["name"] for c in versions], ["Matlab2026B"])
        # depth=2 also brings the level below, so the next click renders at once.
        self.assertEqual(versions[0]["children"][0]["name"], "R2026b_Linux.iso")

        self.site[ROOT + "MATLAB/"] = listing(
            ("Matlab2026B/", "2026-11-20 11:17", "  - "),
            ("Matlab2027A/", "2026-12-11 09:00", "  - "),
        )
        self.site[ROOT + "MATLAB/Matlab2027A/"] = listing(("R2027a.iso", "2026-12-11 09:00", "21G"))
        _, payload = self.list("/MATLAB/")
        self.assertEqual(
            [c["name"] for c in payload["node"]["children"]], ["Matlab2026B", "Matlab2027A"]
        )

    def test_live_reads_update_the_saved_json_including_deep_folders(self):
        self.list("/MATLAB/Matlab2026B/archives/", depth=1)
        repo_index.flush_saves()
        saved = json.loads(self.index_file.read_text(encoding="utf-8"))
        deep = find(saved["root"], "/MATLAB/Matlab2026B/archives/deep.bin")
        self.assertEqual(deep["size"], 1024**2)

        # A later full crawl (depth-limited) keeps what browsing cached.
        with patch.dict("os.environ", {"CIC_SWREPO_MAX_DEPTH": "1"}):
            repo_index.refresh_index()
        tree = self.index()["root"]
        self.assertIsNotNone(find(tree, "/MATLAB/Matlab2026B/archives/deep.bin"))

    def test_etag_lets_the_page_poll_cheaply(self):
        response, _ = self.list("/MATLAB/")
        etag = response.headers["etag"]
        unchanged, _ = self.list("/MATLAB/", if_none_match=etag)
        self.assertEqual(unchanged.status_code, 304)

        self.site[ROOT + "MATLAB/"] = listing(("Matlab2027A/", "2026-12-11 09:00", "  - "))
        self.site[ROOT + "MATLAB/Matlab2027A/"] = listing()
        changed, payload = self.list("/MATLAB/", if_none_match=etag)
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(payload["node"]["children"][0]["name"], "Matlab2027A")

    def test_deleted_folder_is_404_and_dropped_from_cache(self):
        self.index()
        del self.site[ROOT + "MATLAB/"]
        self.site[ROOT] = listing(("captive.tar.gz", "2021-04-13 12:49", "1.8K"))
        with patch.object(repo_index, "fetch", side_effect=self.missing):
            self.assertEqual(self.status_of(lambda: self.list("/MATLAB/")), 404)
        self.assertIsNone(find(self.index()["root"], "/MATLAB/"))

    def missing(self, url, timeout):
        if url not in self.site:
            raise HTTPError(url, 404, "Not Found", {}, None)
        return self.site[url]

    def test_cached_folder_is_served_stale_when_swrepo_is_down(self):
        self.list("/MATLAB/")
        self.site.clear()
        response, payload = self.list("/MATLAB/")
        self.assertTrue(payload["stale"])
        self.assertIn("TimeoutError", payload["refreshError"])
        self.assertEqual(payload["node"]["children"][0]["name"], "Matlab2026B")
        self.assertTrue(response.headers["etag"].endswith('-stale"'))
        self.assertEqual(self.status_of(lambda: self.list("/Unknown/")), 503)

    def test_index_is_instant_from_cache_and_refreshes_in_background(self):
        first = self.index(depth=1)
        self.assertFalse(first["stale"])
        self.assertTrue(first["root"]["children"][0]["childrenOmitted"])

        self.site[ROOT] = listing(("NewTool/", "2026-12-11 10:00", "  - "))
        self.site[ROOT + "NewTool/"] = listing()
        repo_index._last_full_crawl = 0.0
        cached = self.index()
        self.assertIn("MATLAB", [c["name"] for c in cached["root"]["children"]])
        repo_index._background.join()
        names = [c["name"] for c in self.index()["root"]["children"]]
        self.assertEqual(names, ["NewTool"])

    def test_index_503_when_down_and_nothing_saved(self):
        self.site.clear()
        self.assertEqual(self.status_of(self.index), 503)

    def test_bad_paths_and_off_campus_are_refused(self):
        self.assertEqual(self.status_of(lambda: self.list("/MATLAB/../etc/")), 400)
        self.allowed = False
        self.assertEqual(self.status_of(lambda: self.list("/")), 403)
        self.assertEqual(self.status_of(self.index), 403)

    def test_plain_json_without_gzip(self):
        response, payload = self.list("/", accept_encoding="identity")
        self.assertNotIn("content-encoding", response.headers)
        self.assertEqual(payload["node"]["url"], ROOT)


    def manifest(self, path, target="unix"):
        response = repo_index.folder_manifest(self.request(), path=path, target=target)
        return response.body.decode("utf-8").splitlines()

    def test_manifest_lists_every_file_below_the_folder_as_curl_config(self):
        lines = self.manifest("/MATLAB/")
        self.assertTrue(lines[0].startswith("# swrepo /MATLAB/: 2 files"))
        self.assertEqual(
            lines[1:],
            [
                f'url = "{ROOT}MATLAB/Matlab2026B/R2026b_Linux.iso"',
                'output = "MATLAB/Matlab2026B/R2026b_Linux.iso"',
                f'url = "{ROOT}MATLAB/Matlab2026B/archives/deep.bin"',
                'output = "MATLAB/Matlab2026B/archives/deep.bin"',
            ],
        )

    def test_manifest_names_are_relative_to_the_folders_parent(self):
        lines = self.manifest("/MATLAB/Matlab2026B/archives/")
        self.assertEqual(lines[-1], 'output = "archives/deep.bin"')

    def test_manifest_makes_windows_safe_names(self):
        self.site[ROOT + "Odd/"] = listing(('a%3Ab%22%C3%A9.txt', "2026-11-20 11:00", "1K"))
        lines = self.manifest("/Odd/", target="windows")
        self.assertEqual(lines[-1], 'output = "Odd/a_b__.txt"')
        unix = self.manifest("/Odd/")  # cached for a minute; same files, unix names
        self.assertEqual(unix[-1], 'output = "Odd/a:b\\"é.txt"')

    def test_manifest_records_unlisted_folders_and_refuses_bad_requests(self):
        del self.site[ROOT + "MATLAB/Matlab2026B/archives/"]
        lines = self.manifest("/MATLAB/")
        self.assertIn("# could not list /MATLAB/Matlab2026B/archives/: TimeoutError: timed out", lines)
        self.assertEqual(self.status_of(lambda: self.manifest("/Gone/")), 503)
        self.assertEqual(self.status_of(lambda: self.manifest("/a/../b/")), 400)
        self.allowed = False
        self.assertEqual(self.status_of(lambda: self.manifest("/MATLAB/")), 403)


class PathTests(unittest.TestCase):
    def test_normalise_path(self):
        self.assertEqual(repo_index.normalise_path(""), "/")
        self.assertEqual(repo_index.normalise_path("MATLAB//Matlab2026B"), "/MATLAB/Matlab2026B/")
        for bad in ["/a/../b", "/./", "a\\b", "/a\x00/"]:
            with self.assertRaises(ValueError):
                repo_index.normalise_path(bad)

    def test_folder_url_quotes_each_segment(self):
        with patch.dict("os.environ", {"CIC_SOFTWARE_REPOSITORY_URL": ROOT}):
            self.assertEqual(
                repo_index.folder_url("/IBM SPSS Statistics & Amos 29.0 Win, Mac/"),
                ROOT + "IBM%20SPSS%20Statistics%20%26%20Amos%2029.0%20Win%2C%20Mac/",
            )


if __name__ == "__main__":
    unittest.main()
