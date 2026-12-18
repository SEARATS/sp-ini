# Releases: merge often, release on purpose

The same process as [Keel](https://github.com/SEARATS/RatsSeaPowerKeel/blob/main/docs/community/releases.md) and Flotilla in the SEARATS org. Merging only collects work; a release is a snapshot we choose to make.

## Every merge

- Merge into `main` as often as needed. Nothing is published.
- Each PR adds its bullets under `## Unreleased` at the top of [CHANGELOG.md](../CHANGELOG.md).
- No version bump in a PR: `version` in `package.json` stays at the last release.
- **Build editor releases** builds and tests every PR.

## Release day

One release owner runs it, start to finish.

| # | Step | What |
|---|---|---|
| 1 | Decide | "Today we release", who owns it, the number (table below) |
| 2 | Snapshot | PR "Release x.y.z": `## Unreleased` becomes `## x.y.z - <date>`, `version` in `package.json` set, a fresh empty `## Unreleased` above it; merge it |
| 3a | Prepare | Run the local vanilla index build below from the merged release commit. This prepares a draft release. |
| 3b | Tag | `git tag vx.y.z <merge commit>` and `git push origin vx.y.z` |
| 4 | Build + publish | The tag starts **Publish editor releases**. The build checks the version and publishes the release on GitHub using the CHANGELOG notes. Marketplace and Open VSX use the same VSIX when their respective flags are enabled. |
| 5 | Virus scan | the release's `stock-reader.exe` and other program files through VirusTotal; a flagged file is pulled and fixed before anyone is pointed at it |
| 6 | Tell people | the release owner posts (Discord, wherever the users are) |

A tag whose version has no `## x.y.z` section in the CHANGELOG fails before anything is published.

## Vanilla preview index

The hosted Windows build has no game installation. From a clean checkout of the merged release commit, use PowerShell 7.3+, Node, the project dependencies, Python with UnityPy 1.25.4, the GitHub CLI and the installed game.

```powershell
pnpm install --frozen-lockfile
./scripts/prepare-stock-index.ps1 -StageRelease
```

Use `-GameDirectory` to select a non-default Sea Power install and `-Python` for a virtual environment. The command regenerates the index every time from the installed game. Only resource names, archive sizes, exact preview fingerprints and BlurHash strings go into the compressed draft asset. It contains no model or texture files. Never commit a generated index or upload an editor profile. Push the release tag only after the draft exists. The tag workflow checks the commit-specific file before packaging it into the VSIX. If generation fails, correct the cause and rerun before tagging.

For a local build omit `-StageRelease` to generate `dist/stock-preview-index.json.gz` without contacting GitHub. Ordinary development and PR builds also work without it and learn hashes as resources load.

The release baker and local cache use a single unweighted 9×9 BlurHash of each whole texture. The mesh browser also uses 9×9 BlurHashes of rendered cards. Only the SHA-256 digest of dimensions and RGBA bytes determines whether two textures share a payload.

The release index includes loading-only LodHash previews keyed by geometry SHA-256, local placement data and seven vanilla tab lists. The baker allocates 64–256 characters per unique geometry based on its span, triangle count and number of resource paths. The baker compares full and mirrored contours using 96×96 front and back depth samples per axis. Shorter previews can finish early. The extension skips the approximation when no matching bake exists. Refresh it using the script above whenever the preview format changes. Generated indexes stay out of version control.

LodHash shortlists up to four contours along with a primitive and cosine fit for each budgeted 3D mesh. The offline baker samples 128 stratified points per direction between the source and each decoded finalist. It weighs mean and 95th-percentile distances, surface normals, silhouettes, depth and the largest extent difference across 26 directions. The extent check helps preserve thin protrusions but can miss details inside the convex hull. Only the winning preview enters the index.

Run `pnpm exec tsx scripts/bench-preview-blur.ts` after a local bake to measure uncached 16×16 decoding over every texture path. It compares the optimized output with the reference decoder byte for byte, reports median and p95 timings, and times color adjustment separately from raw decoding. Index I/O, GPU uploads and full texture loads are outside the timed region.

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
