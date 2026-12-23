import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import main


class DocumentDeletionTests(unittest.TestCase):
    def test_shared_references_and_leaves_are_removed(self):
        data = {"items": [
            {"text": "Guide", "references": [{"url": "/api/assets/test"}]},
            {"text": "Folder", "references": [{"resourceKey": "key"}],
             "children": [{"text": "Keep", "references": [{"url": "https://example.org"}]}]},
        ], "attachment": {"url": "/api/assets/test"}}
        result = main.remove_document_references(data, "key", {"/api/assets/test"})
        self.assertEqual(len(result["items"]), 1)
        self.assertEqual(result["items"][0]["children"][0]["text"], "Keep")
        self.assertIsNone(result["attachment"])

    def run_deletion(self, fail=False):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "guide.pdf"
            document.write_bytes(b"%PDF-test")
            content = root / "content.json"
            original = {"services": [{"references": [{"resourceKey": "key"}]}]}
            content.write_text(json.dumps(original))
            record = {"key": "key", "storage": "resources/softwaresupport/guide.pdf", "publicId": "test"}
            paths = {name: root / f"{name}.json" for name in (
                "SEED_CONTENT_FILE", "CONFIG_FILE", "TENDERS_FILE", "TEAMS_FILE", "TEAMS_SEED_FILE")}
            paths["CONTENT_FILE"] = content
            with patch.multiple(main, **paths), \
                 patch.object(main, "get_record_by_key", return_value=record), \
                 patch.object(main, "resolve_record_path", return_value=document), \
                 patch.object(main, "unregister_file", side_effect=OSError("test") if fail else None) as unregister, \
                 patch.object(main, "restore_record"):
                if fail:
                    with self.assertRaises(OSError):
                        main.delete_admin_resource("key", "admin")
                    self.assertTrue(document.exists())
                    self.assertEqual(json.loads(content.read_text()), original)
                else:
                    result = main.delete_admin_resource("key", "admin")
                    self.assertFalse(document.exists())
                    self.assertEqual(result["content"], {"services": []})
                    unregister.assert_called_once_with("resources", document)

    def test_delete_file_and_content(self):
        self.run_deletion()

    def test_failure_restores_file_and_content(self):
        self.run_deletion(fail=True)

    def test_nonsoftware_resource_is_rejected(self):
        with patch.object(main, "get_record_by_key", return_value={"storage": "resources/tenders/a.pdf"}):
            with self.assertRaises(main.HTTPException) as error:
                main.delete_admin_resource("key", "admin")
            self.assertEqual(error.exception.status_code, 404)
