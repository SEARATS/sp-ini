# INI editing and checks

[Manual](../manual.md) · [Reference](reference.md)

## Read the file as a set of references

An INI section starts with `[Name]`. Each property belongs to that section until the next header. A value can be an identifier, a file path, a list or structured text. Commas in coordinates and pipes in a flight definition have meaning. Follow an example for that exact property. In particular, a message containing `Title=` and `Body=` is still a single property.

- Press **Ctrl+Space** after a section header start, a key or `=`. After `ResourcesMaterialFolder=`, use the folder suggestions and accept with **Tab**. Parameter hints help with comma and pipe separated values.
- Hover for field documentation, units, color swatches and available previews. Numeric hints belong to the editor. Keep the number in the file in the units the game expects.
- Use **Ctrl+click** or **F12** to follow a definition. **Shift+F12** finds references. Use the reference count above a definition, Go to Type Definition or Go to Implementations where offered. Check the source folder when several items have the same name.
- Use **Ctrl+Shift+O** for a section in the current file and **Ctrl+T** for workspace symbols. The Outline and folding controls help with long files. **Increase Header Priority** promotes a recognized divider from the gutter or a refactor action.
- For a supported symbol press **F2** and inspect the rename preview. For campaign-wide variable changes use [Variables](campaigns.md#follow-a-variable). Use **Format Selection** for a small edit or **Format Document** for the whole file. Review the diff.
- **Comment or Uncomment INI Section** toggles the header and its contents together. Disabling only a header can leave the entries attached to the preceding section.

[See the text editor, hovers and index controls](../gallery.md#ini-editing)

## Keep comments separate from values

In the beta format, a semicolon inside a value can separate data. For example, `CampaignForcePresets=escort;patrol` references two groups. A line that begins with a semicolon after indentation is still a comment. Use `#` for a trailing author note, especially after a list. Check the highlighted value before copying older lines that used semicolons for trailing notes.

## Fix a problem and verify the result

Open **Problems** with **Ctrl+Shift+M** and select a finding. Read the message, inspect the actual section and use **Ctrl+.** to see applicable fixes. For a vessel whose `[General]` contains `ArmorType=Medium`, choose **Set ArmorType to Moderate**. Do not replace the word throughout the project. Allowed values depend on the field and section.

If you pasted several numbered lists, use **Ctrl+.** on a count warning. Choose a single repair or **Update … list counts in this file**. The editor can add missing declarations and adjust explicit counts. Check gaps, duplicate slots and inherited definitions separately. No entries are renumbered.

![Fixing the invalid armor value in Problems](https://raw.githubusercontent.com/SEARATS/sp-media/af921e5b8990f050b1a901eb4809bc2a9731811b/sp-ini/docs/screenshots/diagnostic-edit.gif)

| Finding | Check first |
| --- | --- |
| Duplicate key | Matching values warn. Conflicting values error. Decide which assignment belongs in this section. |
| Unknown or ignored entry | Check the section header, spelling and whether a code mod owns the field. |
| Unresolved reference | Follow the folder and filename, then check the ID inside the referenced file. For a model, check both the root file and the object name. |
| Missing property or section | Check the unit type and effective inherited definition. Compare a working unit of that type before adding a default. |
| Unexpected value, count or range | Check the accepted enum, units, numbering and the list the count describes. Inspect directional arcs in the preview. |
| Scenario or campaign finding | Follow the referenced section, inspect the target and test a branch. Some fixes convert several positions or change multiple files. |

When a finding is intentional, **Suppress Diagnostic on This Line** adds a comment to the source. Use **Missing Entry Rules** to adjust recurring expectations by unit family, subtype and section or `Section/Property`. Levels run from off through hint, information and warning to error. Choose a scope appropriate for the project.

**Supported Code Mods** controls extension-specific keys. Auto looks for the associated DLL in indexed folders. Force support on to author against a missing dependency or off to check a stock project. Enabling analysis support does not install or activate a DLL in the game.

## Control what the editor sees

1. Open your own mod as the first workspace folder. In **Adjust Imports**, choose **Add import…** for a donor. Use **Add to workspace** when you also want Explorer and workspace text search.
2. Check **Used by analysis**. Direct references originate in your project, indirect ones in dependencies. Ambiguous results have equal priority. Open an example and verify which file wins. Change the search order or narrow the sources if necessary.
3. Clear **Static analysis** on a donor to see which dependencies your project needs. Navigation and previews can still resolve it. A preview that works with these settings can therefore coexist with a missing-reference warning.
4. Keep reference access read-only for vanilla and subscribed files. **Enable Read-Only Reference Previews in Workspace** sets workspace file protection patterns and enables preview tabs. Use **Access → Editable** only for a folder you intend to maintain.

Indexed roots are watched for changes, including external references. After moving a library or changing large numbers of files, run **Rebuild Content Index** if results are stale. See [Imports and search](reference.md#imports-and-search) for project, Resources and StreamingAssets locations.

## Check more than one file

Choose **File → Save All**. Run **Analyze INI Files…** and choose **Entire workspace** for the project with its imports or **Vanilla game** for the installed originals in isolation. Each scan replaces the previous scan. Open editors continue checking unsaved text. Select a result in **Problems** to go to its source.

---

[Next · Units and kitbashing](units.md)
