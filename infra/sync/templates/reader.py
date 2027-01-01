"""Pack public reader files on macOS or install a signed release on the web host."""

import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED

REPO = "iFurySt/nomi"
ROOT = Path("/var/lib/nomi-reader")
PUBLIC_KEY = "RjBT3ga6dLyKjIc3PWArtCnV1siKRtlLIT/h5fvo8NA="
LIMIT = 32 << 20
REQUIRED = {"reader.js", "reader.css", "pdfjs/pdf.worker.min.mjs"}
VERSION = r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"


def version(tag):
    match = re.fullmatch("desktop-v" + VERSION, tag)
    return tuple(map(int, match.groups())) if match else (0, 0, 0)


def check_files(entries):
    if not REQUIRED.issubset(entries) or len(entries) > 1500 or sum(entries.values()) > LIMIT:
        raise ValueError("Incomplete or oversized reader")
    for name, size in entries.items():
        if not size or not re.fullmatch(r"(?:[\w-]+/)*[\w-]+(?:\.[\w-]+)*", name):
            raise ValueError("Invalid reader path or empty file")
        if name not in REQUIRED and not (
            name.startswith(("assets/", "pdfjs/")) or name.endswith(".txt")
        ):
            raise ValueError("Unexpected reader file")


def pack(dist, dest, tag):
    files = {}
    for path in sorted(dist.rglob("*")):
        if path.is_symlink():
            raise ValueError("Unexpected symlink")
        if path.is_file():
            files[path.relative_to(dist).as_posix()] = path.stat().st_size
    check_files(files)
    with ZipFile(dest, "w", ZIP_DEFLATED) as archive:
        # The signed bytes bind the release version and distinguish it from a DMG.
        archive.comment = ("nomi-reader-v1/" + tag).encode()
        for name in files:
            archive.write(dist / name, name)


def activate(root, data, tag):
    with ZipFile(io.BytesIO(data)) as archive, tempfile.TemporaryDirectory(dir=root) as tmp:
        if archive.comment != ("nomi-reader-v1/" + tag).encode():
            raise ValueError("Reader version mismatch")
        entries = {f.filename: f.file_size for f in archive.infolist()}
        if len(entries) != len(archive.infolist()):
            raise ValueError("Duplicate reader files")
        check_files(entries)
        stage = Path(tmp) / "release"
        for name in entries:
            path = stage / "s/dist" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(archive.read(name))
        stage.rename(root / tag)
    link = root / ".next"
    link.unlink(missing_ok=True)
    link.symlink_to(tag)
    link.replace(root / "current")
    print("Active reader:", tag)


def fetch(url, limit):
    with urlopen(url, timeout=25) as response:
        data = response.read(limit + 1)
        if not response.url.startswith("https://") or len(data) > limit:
            raise ValueError("Invalid release response")
        return data


def update(root):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    releases = json.loads(fetch(f"https://api.github.com/repos/{REPO}/releases?per_page=20", 2 << 20))
    latest = max((r for r in releases if not r["draft"] and not r["prerelease"]
                  and version(r["tag_name"]) != (0, 0, 0)),
                 key=lambda r: version(r["tag_name"]), default=None)
    if not latest:
        return
    tag = latest["tag_name"]
    current = (root / "current").resolve().name
    # 0.11.0 was the last desktop release with no web bundle.
    if version(tag) <= max(version(current), (0, 11, 0)):
        return
    assets = {a["name"]: a for a in latest["assets"] if a["state"] == "uploaded"}
    number = tag.removeprefix("desktop-v")
    name = f"Nomi-{number}-reader.zip"
    for arch in ("arm64", "x64"):
        if f"Nomi-{number}-mac-{arch}.dmg" not in assets:
            raise ValueError("Incomplete desktop release")

    def download(filename, limit):
        asset = assets[filename]
        data = fetch(f"https://github.com/{REPO}/releases/download/{tag}/{filename}", limit)
        if asset["digest"] != "sha256:" + hashlib.sha256(data).hexdigest():
            raise ValueError("Release digest mismatch")
        return data

    data = download(name, LIMIT)
    signature = base64.b64decode(download(name + ".sig", 128).strip(), validate=True)
    Ed25519PublicKey.from_public_bytes(base64.b64decode(PUBLIC_KEY)).verify(signature, data)
    activate(root, data, tag)


if __name__ == "__main__":
    if len(sys.argv) == 5 and sys.argv[1] == "pack":
        pack(Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4])
    elif len(sys.argv) == 1:
        update(ROOT)
    else:
        raise SystemExit("Usage: reader.py [pack DIST ARCHIVE TAG]")
