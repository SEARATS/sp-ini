# Releases: merge often, release on purpose

The same process as [Keel](https://github.com/SEARATS/sp-rats-keel/blob/main/docs/community/releases.md) and Flotilla in the SEARATS org. Merging only collects work; a release is a snapshot we choose to make.

## Every merge

- Merge into `main` as often as needed. Nothing is published.
- Each PR adds its bullets under `## Unreleased` at the top of [CHANGELOG.md](../CHANGELOG.md).
  - Start each bullet with a **bold title that makes sense alone**, then a colon and the details. The release text and the Discord post show only the titles. Without one they show the first sentence.
  - Group bullets under `### <group>` headings when there are many. `### Under the hood` (tests, build, docs) stays out of the release text.
- No version bump in a PR: `version` in `package.json` stays at the last release.
- **Build editor releases** builds and tests every PR.

## Release day

One release owner runs it, start to finish.

| # | Step | What |
|---|---|---|
| 1 | Decide | "Today we release", who owns it, the number (table below) |
| 2 | Snapshot | PR "Release x.y.z": `## Unreleased` becomes `## x.y.z - <date> - <what it is about>` (the last part is optional), `version` in `package.json` set, a fresh empty `## Unreleased` above it; merge it |
| 3a | Prepare | Run the local vanilla index build below from the merged release commit. This prepares a draft release. |
| 3b | Tag | `git tag vx.y.z <merge commit>` and `git push origin vx.y.z` |
| 4 | Extension | The tag starts **Publish editor releases**. The extension scan checks the built VSIX and the prepared preview index directly from CI artifacts. Each enabled registry checks the approved VSIX digest before publishing. Windows packaging runs in parallel. |
| 5 | Downloads | The separate download scan checks Windows and companion artifacts. The two scan jobs share one request budget. Publication verifies every local and uploaded digest against the scan results, including the prepared index. Update Workshop after GitHub publication. A failed scan leaves the draft private. Retry failed jobs for transient errors. The registries may already have published the extension. |
| 6 | Tell people | the release owner posts (Discord, wherever the users are) |

A tag whose version has no `## x.y.z` section in the CHANGELOG fails before anything is published.

### VirusTotal rate limits

For both release scans, five consecutive HTTP 429 responses on a request switch the job to ClamAV. The runner scans a read-only copy of every staged package and the binaries it extracted. The job summary identifies which reports were unavailable. Check the warning and the scanner output before updating Workshop.

A blocking VirusTotal detection still stops publication. So do missing credentials, invalid archives, other unresolved errors, a failed ClamAV scan or a digest mismatch. Retrying a failed job keeps the original tag and artifacts.

## Stock reader releases

The Windows reader has its own version in `stock-reader.lock.json`. Normal editor builds run `./scripts/reader-package.ps1` to restore the complete package from the signed `reader-vX.Y.Z` tag. The build checks the source inputs, archive and executable, then runs the self-test. An editor release can reuse the same reader across multiple versions. The reader package contains no vanilla preview index.

To prepare a new reader, use a clean checkout with Python 3.12 on Windows x64. Install the tools with `python -m pip install -r scripts/reader-requirements.txt`, then run `./scripts/reader-package.ps1 -PackVersion X.Y.Z` with a new version. Review the generated lock file and commit it with the reader changes. Rebuilding under an existing version would invalidate that version’s digest.

Sign the reader source commit with `git tag -s reader-vX.Y.Z -m "Stock reader X.Y.Z"` and push that tag. Attach the generated `dist/stock-reader-X.Y.Z-win32-x64.zip` to a draft release for the tag. Run **Virus scan** on the draft and check the executable as well. Publish only after the checks pass. Leave **Set as the latest release** off so editor download links continue to resolve. The reader tag does not publish an editor. Run the editor checks against the published package before merging the pin.

## Vanilla preview index

The hosted Windows build has no game installation. From a clean checkout of the merged release commit, use PowerShell 7.3+, Node, the project dependencies, Python with UnityPy 1.25.4, the GitHub CLI and the installed game.

```powershell
pnpm install --frozen-lockfile
./scripts/prepare-stock-index.ps1 -StageRelease
```

Use `-GameDirectory` to select a non-default Sea Power install and `-Python` for a virtual environment. Use `-Clean` to rebuild both stages. By default the command checks file contents and tool versions, then reuses verified work in `dist/dev`. A change to the vanilla INIs reruns the card stage. A change to the packed game archives reruns both stages. The log gives counts, sizes and elapsed times. Every run validates the complete staged index, including cache hits. Only resource names, archive sizes, exact preview fingerprints and BlurHash strings go into the compressed draft asset. It contains no model or texture files. Never commit a generated index or upload an editor profile. Push the release tag only after the draft exists. The tag workflow checks the commit-specific file before packaging it into the VSIX. If generation fails, correct the cause and rerun before tagging.

For a local build omit `-StageRelease` to generate `dist/stock-preview-index.json.gz` without contacting GitHub. Ordinary development and PR builds also work without it and learn hashes as resources load.

The release baker and local cache use a single unweighted 9×9 BlurHash of each whole texture. The mesh browser also uses 9×9 BlurHashes of rendered cards. Only the SHA-256 digest of dimensions and RGBA bytes determines whether two textures share a payload.

The release index includes seven vanilla tab lists and 2D card BlurHashes. The browser loads the original geometry and then its textures. Mesh reuse is keyed by SHA-256. Generated indexes stay out of version control.

Run `pnpm exec tsx scripts/bench-preview-blur.ts` after a local bake to measure uncached 16×16 decoding over every texture path. It compares the optimized output with the reference decoder byte for byte, reports median and p95 timings, and times color adjustment separately from raw decoding. Index I/O, GPU uploads and full texture loads are outside the timed region.

## Standalone Windows editor

The tag build and manual **Build editor releases** runs package the same VSIX and SP Theme as the Workshop editor. The portable ZIP and installer have stable filenames for the README links. Keep both in the release assets. Remove the README’s “next release” note when cutting the first release with these downloads.

For a local build, initialize `external/sp-cli`, restore the pinned stock reader and run `pnpm run package`, then run `./scripts/package-windows-editor.ps1` in PowerShell 7.3 or newer. The script verifies a pinned Inno Setup package in a temporary folder. Pass `-Compiler` with the path to ISCC.exe to use an existing compiler.

Extract the ZIP into a new writable folder. Check that VSCodium starts with SP Theme and recognizes INIs. Test a per-user install, upgrade and uninstall. Confirm your settings survive and the Start menu shortcut disappears on uninstall. Include both downloads in the release scan.

## Extension registries

Set the GitHub Actions repository variables `PUBLISH_MARKETPLACE` and `PUBLISH_OPEN_VSX` independently to `true` to enable each registry. Manual runs never publish.

For the first [Open VSX release](https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions), sign the publisher agreement and save an Open VSX access token as the Actions secret `OVSX_PAT`. The tag workflow creates the `searats` namespace if missing and uploads the released VSIX. Check [the listing](https://open-vsx.org/extension/searats/seapower-ini) after publication.

Once a version is active, configure [trusted publishing](https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing) for `searats.seapower-ini` with GitHub repository `SEARATS/sp-ini` and workflow `marketplace.yml`. Remove the Actions secret and revoke the bootstrap token. Subsequent releases use the GitHub workflow identity.

## Which number

| Bump | When |
|---|---|
| x.y.**z+1** | only fixes |
| x.**y+1**.0 | new features |
| **x+1**.0.0 | breaks something for users (settings, file formats, editor support dropped) |

## Never

- Bump `version` in a normal PR.
- Publish from anything but a release tag.
- Skip the virus scan on release day.
