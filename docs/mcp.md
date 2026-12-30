# Sea Power INI tools over MCP

## Live previews in VS Code or VSCodium

1. Open a trusted local workspace with the extension installed. Open an aircraft in Visual Preview and leave its tab visible.
2. Run **Start Preview MCP and Copy Configuration** in that window. Confirm access and paste the copied entry into your local MCP client. It needs Node.js on PATH. For clients using TOML, copy the command, args and env fields under `[mcp_servers.sp-ini-preview]`.
3. Connect the client and call `list_previews`. Choose a visible preview ID. Wait for `ready` before querying it.
4. Use `select_loadout` with a listed ID or an empty string for the bare aircraft. Wait for readiness again. This changes the displayed model without writing the INI.
5. Use `list_parts` to get fresh part IDs after a change. Pass two IDs as `first` and `second` to `measure_clearance`. The minimum triangle surface distance uses scene units. Zero means contact or intersection. This does not measure penetration or test solid containment.
6. Call `capture_preview` for a PNG. Use the current camera or choose front, rear, left, right, top, underside or quarter. Named views can frame a part by its `focus` ID without moving your camera.

7. Call `preview_stats` with the preview ID to measure one editor frame and list the five largest mesh parts. Durations are milliseconds. Mesh bytes count shared geometry buffers once. Unavailable values are null.

The relay connects to the running window through a local pipe. The viewer reuses its scene and textures. The client receives images and metadata without raw meshes or textures. Anyone with the private `SP_INI_SESSION` key can access previews in that window. Keep the configuration out of source control. Run **Stop Preview MCP** or close the window to disconnect clients. Copy a fresh configuration after restarting.

## Saved-file language tools

The following server runs its own language service for files on disk. It can run alongside the live preview relay.

## VS Code

On supported VS Code hosts, each local folder in a trusted workspace offers a separate **Sea Power INI** MCP server by default. To opt out, set `seapowerIni.mcp.enabled` to `false` in user settings. Older hosts can still use the standalone command.

## External MCP clients

After `pnpm run build`, configure a **stdio** server with Node.js and two absolute paths. Keep `dist/mcp.js` alongside `dist/server.js` and the rest of the extension build. For example, a client that uses JSON configuration can use the following entry.

```json
{
  "mcpServers": {
    "sp-ini": {
      "command": "node",
      "args": ["C:/repos/sp-ini/dist/mcp.js", "C:/Mods/MyProject"]
    }
  }
}
```

Replace the example paths with your build and mod directories. External clients launch independently of VS Code's setting and trust prompt. Only configure projects you trust. Tool results can include project text and absolute file URIs. Your client may send results to its model provider.

## Usage

- Start with `analyze_workspace` or `workspace_symbols`. File tools take a relative path such as `vessels/demo.ini`. Positions and returned ranges use zero-based LSP lines and UTF-16 columns.
- Use `validate_ini` and `quick_fixes` for individual diagnostics. `format_preview` and `rename_preview` also return proposed edits. The server never applies them.
- Explore with `document_symbols`, `folding_ranges`, `selection_ranges`, `document_links`, `document_highlights`, `code_lenses`, `document_colors` and `inlay_hints`.
- Query a position with `hover`, `completions`, `signature_help`, `go_to_definition`, `type_definition`, `implementations`, `find_references` or `prepare_rename`.
- Use `search_mesh_references` to search the project's declared meshes by donor, name, material or section. Results contain reference metadata. No geometry, texture downloads or arbitrary language-server requests are available.
- Pass `nextOffset` as the next `offset` until it is null. Pages default to 40 items, with a maximum of 100 and a response size limit. Workspace analysis reuses its last scan for subsequent pages.
- File tools reread saved INIs up to 4 MiB. After adding, renaming or editing files, call `refresh_index` before cross-file queries. Unsaved buffers and external game, Workshop and project imports are excluded. Missing-reference diagnostics may differ from an editor with imports configured.
