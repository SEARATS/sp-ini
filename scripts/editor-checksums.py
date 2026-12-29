"""Publish Windows program hashes for users who want to check their downloads."""
import hashlib
from pathlib import Path
from zipfile import ZipFile


def checksums(directory):
    with ZipFile(directory / "Sea-Power-INI-Portable-x64.zip") as archive:
        for entry in archive.infolist():
            if entry.filename.lower().endswith((".exe", ".dll", ".bin")):
                with archive.open(entry) as source:
                    yield entry.filename, hashlib.file_digest(source, "sha256").hexdigest()
    installer = directory / "Sea-Power-INI-Setup-x64.exe"
    with installer.open("rb") as source:
        yield installer.name, hashlib.file_digest(source, "sha256").hexdigest()


if __name__ == "__main__":
    release = Path("release")
    lines = (f"{digest}  {name}\n" for name, digest in checksums(release))
    (release / "SHA256SUMS.txt").write_text("".join(lines), encoding="utf-8", newline="\n")
