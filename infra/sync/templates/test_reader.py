import base64
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

import reader


class ReaderRelease(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.dist = self.root / "dist"
        for name in reader.REQUIRED:
            path = self.dist / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_text(name)
        self.key = Ed25519PrivateKey.generate()
        public = self.key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        mock = patch.object(reader, "PUBLIC_KEY", base64.b64encode(public))
        mock.start()
        self.addCleanup(mock.stop)

    def publish(self, version, *, bad=None, **flags):
        tag = "desktop-v" + version
        name = f"Nomi-{version}-reader.zip"
        path = self.root / name
        reader.pack(self.dist, path, tag if bad != "version" else "desktop-v1.0.1")
        if bad == "path":
            with ZipFile(path, "a") as archive:
                archive.writestr("assets/../../outside", b"text")
        data = path.read_bytes()
        sig = self.key.sign(data + (b"!" if bad == "signature" else b""))
        files = {name: data, name + ".sig": base64.b64encode(sig)}
        assets = [{"name": n, "state": "uploaded",
                   "digest": "sha256:" + hashlib.sha256(v).hexdigest()} for n, v in files.items()]
        if bad == "digest":
            assets[0]["digest"] = ""
        for arch in ["arm64", "x64"]:
            assets.append({"name": f"Nomi-{version}-mac-{arch}.dmg", "state": "uploaded"})
        release = dict(draft=False, prerelease=False, assets=assets, tag_name=tag)
        release.update(flags)

        def request(url, limit):
            if url.startswith("https://api.github.com/"):
                return json.dumps([release]).encode()
            return files[url.split("/")[-1]]

        with patch.object(reader, "fetch", request):
            reader.update(self.root)

    def test_publish_and_skip(self):
        self.publish("0.12.0")
        active = self.root / "current"
        self.assertEqual((active / "s/dist/reader.js").read_text(), "reader.js")
        self.publish("0.12.0")
        self.publish("1.0.0", draft=True)
        self.publish("1.0.0", prerelease=True)
        self.publish("0.11.9")
        self.assertEqual(active.resolve().name, "desktop-v0.12.0")
        self.publish("0.100.0")
        self.assertEqual(active.resolve().name, "desktop-v0.100.0")

    def test_reject_without_switching(self):
        self.publish("0.12.0")
        for bad in ["signature", "version", "path", "digest"]:
            with self.subTest(bad=bad), self.assertRaises((ValueError, InvalidSignature)):
                self.publish("0.12.1", bad=bad)
            self.assertEqual((self.root / "current").resolve().name, "desktop-v0.12.0")
            self.assertFalse((self.root / "desktop-v0.12.1").exists())


class ReleaseKey(unittest.TestCase):
    def test_pinned_key(self):
        path = Path(__file__).resolve().parents[3] / "apps/desktop/packaging/config.json"
        self.assertEqual(reader.PUBLIC_KEY, json.loads(path.read_text())["sparklePublicKey"])


if __name__ == "__main__":
    unittest.main()
