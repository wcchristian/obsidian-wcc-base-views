# Changelog

Earlier versions are described on the [releases page](https://github.com/wcchristian/obsidian-wcc-base-views/releases).

## 0.4.1

A maintenance release for Obsidian's plugin review. There are no new features, and your views should look and behave the same.

- Moved fixed Calendar, Timeline, and drag preview styles from code into the stylesheet, so themes and CSS snippets can adjust them.
- Release files now include a signed GitHub attestation showing they were built from this repository.
- Updated the development tools, including Obsidian's current review rules.

## 0.4.0

### New

- **Suggestions while editing properties.** Text and list properties suggest values already used in your vault, and the board's own columns when you edit the grouped property. Type `[[` to search notes, aliases, and attachments. Works in all five views.
- **Links in group headings.** Headings that hold a link show the note name or alias and open the note, in Kanban, List, Table, and Timeline.
- **First day of week** for Calendar and Timeline, under Advanced. The defaults are unchanged: Sunday in Calendar and Monday in Timeline.
- **Template text for new notes.** When a Base sets `newItemTemplate`, adding a note from a WCC view now includes the template's text as well as its properties. `{{title}}`, `{{date}}`, and `{{time}}` are filled in within the text. See [Templates and folders](docs/views.md#templates-and-folders-for-new-notes).

### Fixed

- Notes whose date includes a time now appear in Calendar and Timeline, and moving them keeps the time.
- Background images accept `[[links]]` and plain filenames as well as full vault paths and URLs.
- Background images stay in place while List, Table, and Kanban scroll.
- The Contain image fit no longer repeats the image in List and Table.

### Changed

- Editing a list property starts with the cursor at the end instead of selecting every entry, so typing no longer replaces the whole list.
- A Kanban column whose heading is a link is dragged by its grip or the empty part of its header.

No settings need to change when updating. The minimum Obsidian version is still 1.10.2.
