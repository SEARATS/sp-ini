"""Verify both scan outputs against CI files and GitHub's staged bytes before publication."""
import hashlib
import json
import os
import subprocess
from pathlib import Path


def gh(*args):
    return subprocess.check_output(["gh", "release", *args], text=True)


def digest(path):
    with path.open("rb") as source:
        return "sha256:" + hashlib.file_digest(source, "sha256").hexdigest()


def publish_files(tag, commit, extension, downloads, directory):
    version = tag.removeprefix("v")
    index = f"stock-preview-index-{commit}.json.gz"
    vsix = f"seapower-ini-{version}.vsix"
    packages = {"Sea-Power-INI-Portable-x64.zip", "Sea-Power-INI-Setup-x64.exe"}
    packages.update(f"seapower-ini-{kind}-{version}.zip" for kind in ("notepadpp", "pspad", "generator"))
    if set(extension) != {index, vsix} or set(downloads) != packages:
        raise ValueError("Scan results do not cover this release")

    # The text manifest is generated here from the same checked downloads.
    approved = {**extension, **downloads, "SHA256SUMS.txt": digest(directory / "SHA256SUMS.txt")}
    files = sorted(directory.iterdir())
    if {f.name: digest(f) for f in files} != {k: v for k, v in approved.items() if k != index}:
        raise ValueError("Local downloads differ from the scan results")

    def draft():
        data = json.loads(gh("view", tag, "--json", "isDraft,targetCommitish,assets"))
        if not data["isDraft"] or data["targetCommitish"] != commit:
            raise ValueError("Expected a draft for the tagged commit")
        return {a["name"]: a["digest"] for a in data["assets"]}

    staged = draft()
    if staged.get(index) != approved[index] or staged.keys() - approved.keys():
        raise ValueError("Unexpected draft files or preview index")
    missing = [str(f) for f in files if staged.get(f.name) != approved[f.name]]
    if missing:
        gh("upload", tag, *missing, "--clobber")
    if draft() != approved:
        raise ValueError("GitHub assets differ from the checked downloads")
    print(f"Verified all {len(approved)} release assets for {tag}")


if __name__ == "__main__":
    publish_files(os.environ["GITHUB_REF_NAME"], os.environ["GITHUB_SHA"],
                  json.loads(os.environ["EXTENSION"]), json.loads(os.environ["DOWNLOADS"]), Path("release"))
