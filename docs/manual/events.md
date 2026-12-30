# Events and translations

[Manual](../manual.md) · [Reference](reference.md)

## Pick the kind of text

| When should it appear? | Edit this |
| --- | --- |
| When browsing a campaign entry | Its localized name and description in **Graph** |
| As the player prepares a mission | **Mission intro** and **Mission note (shown to players)** |
| As a page between entries | A **Story page** or **Newspaper** entry |
| When a trigger fires in a mission | A [scenario message](logic.md#make-a-timed-message) for the receiving side |
| Only while planning the campaign | **Author notes** |

## Create a story page

1. In **Graph → New entry**, choose **Story page**. Link an existing or planned page, or choose a template family. Pick a **Vanilla reference** to see which original page inspired the layout.
2. Choose **Use original layout and artwork** when the source layout and its artwork suit your story. Check that the referenced files resolve. Review the generated source and any local assets before sharing. Replace photographs or text that belong to the parent event.
3. Choose the story file and check the artwork folder. For your own image enter the filename without its extension, for example `harbour`. Keep the file in the expected folder. Check the page again after moving or renaming artwork.
4. Enter the content and link the new entry to its prerequisites. For the dedicated **Newspaper** type, check the headline and article fields. Review unlock conditions, then open the entry from the graph to verify the result.

![Creating a newspaper layout using the Argentine campaign as a reference](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/event-creation.gif)

## Edit an existing page

Open an XML or XAML page with **Open Event Editor**. Use **Fit** for the layout and **100%** for actual size. Select an element on the page or filter the tree by text, name or image. The tree helps you select small, overlapping or hidden elements.

Edit the available text, content, image source or layout attributes. Choose **Open linked page** when offered to follow another page, or **XML** to locate the selected element in source. **Apply changes** updates the document. Save the file and check the graph preview. Discard pending edits before reloading an externally changed page.

For a missing picture, check the selected language, artwork folder, file stem and image source in that order. If text clips, check the available box size, line breaks and the longest translation. The preview lays out the page with bindings and triggers inactive. Test commands, navigation and dynamic text in game.

## Check alternative reports

Open a story page such as Molniya's `08_interstitial_event.xml`. Under **Preview variables**, set a flag to **True**, **False** or **Unset** to compare the report after different outcomes. Unset means the variable does not exist. Preview choices stay local to the editor.

Select the visible line and edit **Text for this outcome** to change the active text setter. Switch outcomes to review the other lines before applying edits. The preview handles inline style rules that test `.Exists` and `.Bool` and set text or visibility. Check other game bindings in Sea Power.

## Switch the campaign language

In Settings, set `seapowerIni.campaignLanguage` to the language you want to **edit**. The available suffixes are `en`, `cn`, `fr`, `de`, `ja`, `ko`, `ru`, `es` and `vn`. If a translation is missing the display can fall back to English or another available language. An edit targets the selected language.

For example, with French selected you may still see the English introduction. Enter the translation, apply, then check `MissionIntro_fr` and confirm `MissionIntro_en` is unchanged. Check the localized file and artwork references too. A translated campaign entry and a scenario's `[Language_fr]` messages are separate items. Keep logic IDs, variable names and message keys consistent across translations.

---

[Next · Testing and tools](testing.md)
