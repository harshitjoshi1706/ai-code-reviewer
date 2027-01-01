import json
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import app


class ReviewTests(unittest.TestCase):
    def test_demo_is_explicitly_a_sample(self):
        result = app.validate_result(app.demo_review(), "print(1)")
        self.assertIn("not analyzed", result["summary"])
        self.assertIsNone(result["findings"][0]["line"])

    def test_invalid_line_is_removed(self):
        result = app.demo_review()
        result["findings"][0]["line"] = 999
        self.assertIsNone(app.validate_result(result, "x = 1")["findings"][0]["line"])

    def test_valid_line_is_preserved(self):
        result = app.demo_review()
        result["findings"][0]["line"] = 2
        self.assertEqual(app.validate_result(result, "x = 1\ny = 2")["findings"][0]["line"], 2)

    def test_invalid_output_rejected(self):
        for value in (None, {}, {"summary": "ok", "findings": "oops"},
                      {"summary": "ok", "findings": [{}]}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                app.validate_result(value, "x")

    def test_invalid_category_rejected(self):
        result = app.demo_review()
        result["findings"][0]["category"] = "unknown"
        with self.assertRaises(ValueError):
            app.validate_result(result, "x")

    def test_database_persists_review_and_comments(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, "DB", Path(folder) / "test.db"):
            app.init_db()
            with closing(app.connect()) as db, db:
                cursor = db.execute("INSERT INTO reviews(language, code, mode, result) VALUES(?,?,?,?)",
                                    ("python", "x = 1", "demo", json.dumps(app.demo_review())))
                db.execute("INSERT INTO comments(review_id, body) VALUES(?,?)", (cursor.lastrowid, "Check this"))
            with closing(app.connect()) as db:
                self.assertEqual(db.execute("SELECT code FROM reviews").fetchone()[0], "x = 1")
                self.assertEqual(db.execute("SELECT body FROM comments").fetchone()[0], "Check this")

    def test_finding_status_persists_and_validates(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, "DB", Path(folder) / "test.db"):
            app.init_db()
            with closing(app.connect()) as db, db:
                cursor = db.execute("INSERT INTO reviews(language, code, mode, result) VALUES(?,?,?,?)",
                                    ("python", "x = 1", "demo", json.dumps(app.demo_review())))
                review_id = cursor.lastrowid
            self.assertTrue(app.save_finding_status(review_id, 0, "resolved"))
            self.assertFalse(app.save_finding_status(review_id, 2, "resolved"))
            self.assertFalse(app.save_finding_status(999, 0, "resolved"))
            with self.assertRaises(ValueError):
                app.save_finding_status(review_id, 0, "invalid")
            with closing(app.connect()) as db:
                self.assertEqual(db.execute("SELECT status FROM finding_status").fetchone()[0], "resolved")

    def test_model_response_validated(self):
        from io import BytesIO
        response = BytesIO(json.dumps({"message": {"content": json.dumps(app.demo_review())}}).encode())
        with patch("app.local_client.open", return_value=response):
            self.assertIn("summary", app.model_review("x = 1", "python"))

    def test_model_unavailable_has_clear_error(self):
        import urllib.error
        with patch("app.local_client.open", side_effect=urllib.error.URLError("offline")):
            with self.assertRaisesRegex(RuntimeError, "unavailable"):
                app.model_review("x = 1", "python")


if __name__ == "__main__":
    unittest.main()
