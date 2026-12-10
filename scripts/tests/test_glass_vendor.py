import hashlib
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]
VENDOR = ROOT / "ui" / "glass" / "vendor"

EXPECTED_SHA256 = {
    "engine.ts": "039cdf773335016243c7db7e60faf7038e555878bd8b6f34295e9a280acbd680",
    "dom-snapshot.ts": "219d64087296dc4e6890f986cd5a6f4ec48d20418b4b4926392a3965ae5f7866",
}


class GlassVendorIntegrityTest(unittest.TestCase):
    def test_vendored_files_match_pinned_commit_sha256(self) -> None:
        for name, expected in EXPECTED_SHA256.items():
            path = VENDOR / name
            self.assertTrue(path.is_file(), f"Missing vendored file: {path}")
            actual = hashlib.sha256(path.read_bytes()).hexdigest()
            self.assertEqual(actual, expected, f"Modified vendored file: {name}")

    def test_license_present(self) -> None:
        license_text = (VENDOR / "LICENSE").read_text(encoding="utf-8")
        self.assertIn("MIT License", license_text)
        self.assertIn("Bilal Abdullah", license_text)


if __name__ == "__main__":
    unittest.main()
