# Hotreload changelog

## 0.2.3, December 17, 2026

- Renamed the Workshop item to Hotreload and removed the bundled preview mission.

- Show errors from the current preview reload in VS Code Problems. Save again to update the diagnostics.
- Report reload outcomes for individual saves in SP.ini. The companion keeps the most recent 64 file results in the local user profile and clears them when the preview session ends.
- Publish connection and reload status for SP.ini through a local heartbeat. No network connection or additional plugin is required.
- Hotreload now builds from SP.ini. Deployment requires an explicit DeployToGame=true. The plugin ID, Workshop item and reload behavior are unchanged.

## 0.2.1, December 11, 2026

- Direct saves, additions, deletions and renames of INIs under StreamingAssets/original now refresh the selected preview unit. Sea Power's normal mod priority still applies.

## 0.2.0, December 11, 2026

- Rebuild the selected unit in an opt-in preview scenario, including its active aircraft loadout. Mounted store positions appear in Player.log after a reload.
- Refresh the spawn template, aircraft names and OBJ material dependencies when their source files change.

## 0.1.1, November 29, 2026

- Renamed the Workshop item to `[CT] Hotreload` and used the Crimean Tom thumbnail
  layout with the supplied photo and a `HOTRELOAD` title.
- Included this changelog in the mod package.

## 0.1.0, November 29, 2026

- Added local file watching and native unit reloads with model, material and
  texture cache invalidation. The Workshop item requires Keel and targets
  Sea Power `0.9.3-261116`.
- Verified the downloaded Workshop package with Keel `0.8.0` and the Sampan
  preview. INI, OBJ and PNG saves changed the model in the Encyclopedia. Two
  quick saves produced one reload. Workshop and `user` INIs, a local text file,
  and an INI edit at the main menu were ignored.
