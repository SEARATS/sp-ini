"""Prepare the Windows bundle for the shared release scanner's large-file checks."""
import hashlib
import sys
import time
from pathlib import Path
from zipfile import ZipFile


def programs(directory, limit):
    portable = directory / "Sea-Power-INI-Portable-x64.zip"
    installer = directory / "Sea-Power-INI-Setup-x64.exe"
    if portable.stat().st_size > limit:
        with ZipFile(portable) as archive:
            for entry in archive.infolist():
                if entry.filename.lower().endswith((".exe", ".dll", ".bin")):
                    yield entry.filename, archive.read(entry)
    if installer.stat().st_size > limit:
        yield installer.name, installer.read_bytes()


def prepare(directory, scanner):
    # The shared action looks up the hashes of programs inside large downloads.
    # Only this job has the actual bytes to submit when a program is new.
    until = time.monotonic() + scanner.WAIT
    submitted = set()
    lines = []
    for name, data in programs(directory, scanner.LARGEST):
        digest = hashlib.sha256(data).hexdigest()
        lines.append(f"{digest}  {name}\n")
        if digest not in submitted and scanner.report(digest, until) is None:
            print(f"Submitting {name} for analysis", flush=True)
            scanner.send(Path(name).name, data, until)
        submitted.add(digest)
    if lines:
        (directory / "SHA256SUMS.txt").write_text("".join(lines), encoding="utf-8")


if __name__ == "__main__":
    sys.path.insert(0, str(Path("release-tools/virus-scan").resolve()))
    import scan

    prepare(Path("release"), scan)
