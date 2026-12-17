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
| 3 | Tag | `git tag vx.y.z <merge commit>` and `git push origin vx.y.z` |
| 4 | Build + publish | The tag starts **Publish editor releases**. The build checks the version and publishes the release on GitHub using the CHANGELOG notes. Marketplace and Open VSX use the same VSIX when their respective flags are enabled. |
| 5 | Virus scan | the release's `stock-reader.exe` and other program files through VirusTotal; a flagged file is pulled and fixed before anyone is pointed at it |
| 6 | Tell people | the release owner posts (Discord, wherever the users are) |

A tag whose version has no `## x.y.z` section in the CHANGELOG fails before anything is published.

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
