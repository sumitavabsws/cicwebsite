import asyncio
from io import BytesIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi import HTTPException, UploadFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main


class GuidelineUploadTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for name, value in (
            ("CYBER_SECURITY_GUIDELINES_DIR", self.root),
            ("register_file", lambda *args: {"id": "test"}),
            ("public_url", lambda resource: "/api/assets/test"),
            ("unregister_file", lambda *args: None),
        ):
            override = patch.object(main, name, value)
            override.start()
            self.addCleanup(override.stop)

    def upload(self, data=b"%PDF-1.4\nexample", name="Guideline.pdf"):
        return asyncio.run(main.upload_cyber_security_guideline(
            UploadFile(file=BytesIO(data), filename=name), "admin"
        ))

    def test_upload_preserves_existing_file_and_can_delete(self):
        first = self.upload()
        second = self.upload()
        self.assertEqual(first["name"], "Guideline.pdf")
        self.assertEqual(second["name"], "Guideline (2).pdf")
        main.delete_cyber_security_guideline(second["name"], "admin")
        self.assertTrue((self.root / first["name"]).exists())
        self.assertFalse((self.root / second["name"]).exists())

    def test_rejects_invalid_and_oversized_uploads(self):
        with self.assertRaises(HTTPException):
            self.upload(b"not a PDF")
        with patch.object(main, "MAX_CYBER_SECURITY_PDF_SIZE_BYTES", 5):
            with self.assertRaises(HTTPException):
                self.upload()
        self.assertEqual(list(self.root.iterdir()), [])

    def test_delete_cannot_escape_guideline_directory(self):
        with self.assertRaises(HTTPException) as raised:
            main.delete_cyber_security_guideline("../outside.pdf", "admin")
        self.assertEqual(raised.exception.status_code, 400)

    def test_routes_require_admin(self):
        for path, method in (("/api/uploads/cyber-security-guideline", "POST"),
                             ("/api/cyber-security-guidelines", "DELETE"),
                             ("/api/uploads/cyber-security-awareness", "POST"),
                             ("/api/cyber-security-awareness", "DELETE")):
            route = next(route for route in main.app.routes
                         if route.path == path and method in route.methods)
            self.assertIn(main.require_admin, [dep.call for dep in route.dependant.dependencies])

    def test_awareness_upload_and_delete_are_separate_from_guidelines(self):
        awareness = self.root / "awareness"
        guideline = self.upload()
        with patch.object(main, "CYBER_SECURITY_AWARENESS_DIR", awareness):
            result = asyncio.run(main.upload_cyber_security_awareness(
                UploadFile(file=BytesIO(b"%PDF-1.4\nexample"), filename="Awareness.pdf"), "admin"
            ))
            self.assertTrue((awareness / result["name"]).is_file())
            main.delete_cyber_security_awareness(result["name"], "admin")
            self.assertFalse((awareness / result["name"]).exists())
            self.assertTrue((self.root / guideline["name"]).is_file())
            with self.assertRaises(HTTPException):
                main.delete_cyber_security_awareness("../Guideline.pdf", "admin")
