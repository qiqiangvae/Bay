Bay manages your local files in one window and lets an agent work on them. This page is about using it, not about how it is built.

## Getting started

The first launch lands on an empty pane: type a path, press return, and that pane becomes that directory.

The left column holds workspaces and tabs. **⇧⇧** is the global entry — paths, files, settings and commands are all searchable there. The right end of the window toolbar is the capabilities area: translation and agents start from there.

Three things to remember first:

- Panes can be split and maximized; drag a pane by the empty part of its header (right of the breadcrumbs) onto another pane to swap them (center) or dock beside it (edges). Closed tabs come back from **⌘⇧T**.
- Right-click a tab and choose “Pin to Sidebar” to keep a directory around.
- Close the window and open it again: workspaces, tabs, split ratios and scroll positions are all still there.

## Files and folders

There are three list views: list, icons, columns. Spacing and font size live in **Settings › File List › List**.

- Drag an item onto another pane to move it; hold **⌥** to copy.
  - Dropping on a sidebar tab is the same thing; across volumes it copies first, then deletes.
  - Dropping on the Dock or another app hands it to the system, exactly like dragging in Finder.
- **F5** copies to the other pane, **F6** moves, without going through the clipboard.
- In a file list, **⌘C** copies and **⌘X** cuts the selected items; **⌘V** in the target folder pastes them — a cut moves, a copy leaves the original behind, and cut items are dimmed in the list. Copying and cutting also put the files on the system clipboard, so they paste in Finder or another app; files copied from Finder are taken by **⌘V** here too, always as a copy. This file clipboard lives only for the session and is gone on quit.
- **⌘Z** undoes file operations: copy, move, rename, new file or folder, compress, extract and Move to Trash all go back; 20 steps deep. Undo does not add a step of its own, and there is no redo — **⌘Z** just keeps stepping back. Delete Immediately and emptying the Trash are not among them.
- Type letters over the file list to jump to an item; a few letters in a row count as a prefix.
- Right-click an archive for “Extract Here”; select a few items and right-click to “Compress into One Archive”.

**⌘N** makes a new file, **⌘⇧N** a new folder: both land in the focused pane's directory, the name is editable right away, and **⌘Z** undoes it.

For a quick bit of text, use the scratch sheet: **⌥⌘N** opens one sheet (one for the whole app), **⌘V** pastes straight in, and it autosaves as you type — closing the tab or relaunching keeps it. When it is worth keeping, hit “Save as File” on the sheet: the name comes from the first line and the folder from the one beside it, both editable; the sheet then clears for the next paste. The sheet's type can be switched (Markdown / JSON / YAML / TOML / Config / Plain Text) and Markdown gets preview, live and format, the same as the editor.

The Staging Area is the bottom row of the sidebar: drop items on that strip, or right-click one and choose “Store in Staging Area”, and they collect there. Collecting only remembers paths — nothing moves — so you can gather across folders; open the card and drag the items onto any pane (moving by default, **⌥** to copy), or use “Copy All to Current Pane” / “Move All to Current Pane” in the card header to move the files in one go. It is independent of the **⌘C** / **⌘X** clipboard, and it empties when you quit.

The toolbox sits in the bottom bar between the light/dark switch and the hide-status-bar button; clicking it opens three tiles upward — Scratch, Hosts and Shell. It is only a launcher and occupies no pane group; the tool it opens still lands in the current pane group, and there is one each for the whole app.

Deletions always go to the Trash — **⌘⌫**. Once something is in the Trash: **⌘⌫** restores it (back to the original folder the system remembers, the same record Finder's “Put Back” uses), **⌥⌘⌫** deletes it immediately, and emptying the whole page asks once more — the last two skip the Trash and cannot be undone. A name followed by `→ original folder` can be restored; one marked “original location unknown” can only be deleted. **Settings › Data & About › Trash** can auto-clean items after a retention period; it is off by default. Reading items in the Trash needs “Full Disk Access” for Bay, otherwise the list stays empty; that is not the same as having deleted them.

## The three Markdown modes

Which mode a `.md` file opens in is decided by **Settings › Editor › Built-in Editor › When opening Markdown use**; the pane toolbar can switch at any time:

| Mode | What it does |
| --- | --- |
| Edit | Plain source with line numbers, no rendering at all |
| Preview | Read-only; all markup hidden, tables become real tables |
| Live | Renders while you write: the span under the cursor shows its markup, and table cells can be edited in place |

Saving is explicit (**⌘S**). Switching modes, changing tabs and closing a pane each flush once, so a misclick does not lose text.

**Format Markdown** in the pane menu tidies blank lines, trailing spaces, heading and list markers, and table columns — layout only, never content: code fences are left untouched, front matter is preserved, and a line like `#title` (which is body text, not a heading) is not rewritten. It saves when done, and **⌘Z** undoes it.

All three modes take a pane-local text size: **⌘+** grows it, **⌘−** shrinks it (1 px per step, 9–28 px), and **⌘0** returns to the **Settings › Editor › Built-in Editor › Body Text Size** value. It affects only this pane; headings, inline code and tables scale with it, and the status bar shows the actual px once you depart from the setting. The pane menu carries the same three items.

**⌘⇧P** is presentation mode: the pane fills the window, the text grows, and the pointer becomes a pen. **⌘+** / **⌘−** there adjust the presentation size (sharing the setting); **Background** on the bar picks a paper color for that session, and exiting returns to the configured one.

## Keys inside the editor

When the editor has focus, it gets the keys first: typing, undo, selection, find, multiple cursors and line operations. Window keys the editor does not claim stay available: **⌘S** save, **⌘W** close tab, **⌘\** toggle the sidebar, **⌘+** / **⌘−** / **⌘0** pane text size, **⌘⇧P** presentation, plus **⌘T** / **⌘N** / **⌘,** / **⌘1–9** and so on. Combos the editor does claim (**⌘D**, **⌘F**, **⌘I**, **⌘↑↓**, **⌘[ ]**, **⌘⌫**, **⌘Z**…) stay in the editor. Keys without ⌘ always belong to the editor; when the editor does not have focus, window shortcuts win.

General editing (all text files):

| Key | What it does |
| --- | --- |
| **⌘D** | Select the next match; press again to add a cursor |
| **⇧⌘L** | Select all matches of the current word |
| **⌘⌥↑** / **⌘⌥↓** | Add a cursor above / below |
| **⌥↑** / **⌥↓** | Move the current line |
| **⇧⌥↑** / **⇧⌥↓** | Duplicate the current line |
| **⇧⌘K** | Delete the current line |
| **⌃L** | Select the whole line |
| **⌘F** / **⌥⌘F** | Find / replace in this file |
| **⌘⌥G** | Go to a line |
| **⇧⌘\** | Jump to the matching bracket |
| **Alt + drag** | Rectangular selection (column editing) |

Markdown-only (does not collide with the keys above):

| Key | What it does |
| --- | --- |
| **⌘B** | Bold |
| **⇧⌘I** | Italic |
| **⌘K** | Insert a link |
| **⌘⌥1–6** | Heading levels 1–6 |
| **⌘↵** | Add a row to a table: whether the caret is in table source or editing a cell, the row goes below it; on the header row it goes before the first body row |
| **↵** | Continue a list item; after typing an opening fence (``` or ~~~) it adds a blank line and a closing fence |
| **⌫** | Remove line-leading markup |
| **Tab** / **⇧Tab** | Indent / outdent |

**⌘I** belongs to the editor's “select parent syntax node” (outside the editor it still opens the Inspector), so italic moved to **⇧⌘I**; **⌘1–9** switches pane groups in the window, so headings moved to **⌘⌥1–6**. The **?** button in the editor's bottom-right corner opens this same table.

A few mouse actions worth knowing: **Home** / **End** (with **⇧** to extend) always stay on the current line, never jumping to a neighbor because Live mode enlarges a heading; **double-clicking CJK text** selects by word (`这是一句中文。` — double-clicking “一句” selects just those two characters), triple-click selects the whole line without its newline; **right-clicking a table** adds or removes rows and columns by direction, and the insert items have a field on the right where typing a number and pressing return inserts that many. In Live and Preview, clicking a task checkbox flips `[ ]` ↔ `[x]` (write it as `- [ ]` / `- [x]` — the list marker is required; Preview stays read-only); the line above a code block reads as a quiet code header — language on the left, **Copy** on the right — and it copies the rendered code without the fences or their indentation; putting the caret inside a block brings both fences and the language back so you can see where the code starts and ends; editing an image reference keeps the image on screen while the source line appears above it; **⌘**-clicking an image in Live, Preview or Presentation zooms it — scroll or pinch to zoom, drag to pan, double-click to toggle actual size, and **Esc** or a click on the backdrop closes; in Presentation, pressing on an image does not start a scroll drag; links open with **⌘**-click in Live and a plain click in Preview, `#heading` jumps to that section, local file links open in a new pane group, folders open on their own, and other files go to the system app; right-clicking the text offers cut / copy / paste, bold / italic / link, insert image / table, and format. The outline marks the section you are currently in and follows the caret.

## Agent pane

An agent pane is bound to a launch command. In one turn it may answer with markdown, call tools that change files (progress shows in the card header), or ask for permission (granted from the card).

- “Open in Pane” in the card's top right drops the turn's result into a result pane for comparison, copying and export.
- **⌘⇧A** is the overview of every session, across workspaces.
- When the pane header says “Not connected”, click it to reconnect. Usually the command path is wrong, or you are not signed in.

## Shortcuts

With focus inside the editor, see the split above first; the table below is the window side when the editor does not have focus.

| Key | What it does |
| --- | --- |
| **⌃1–9** | Switch workspace |
| **⌘1–9** | Switch pane group |
| **⌃Tab** | Switch to the previous pane group; hold ⌃ to show recent pane groups, release to switch |
| **⇧⇧** | Search paths · files · settings · commands |
| **⌘T** | New pane group |
| **⌘D** / **⌘⇧D** | Split right / split below |
| **⌘W** | Close the current tab |
| **⌘⇧T** | Reopen the last closed tab |
| **⌘,** | Settings |
| **⌘⇧A** | All sessions |
| **⌘S** | Save (editor) · export (result) · save (Hosts / Shell) · hide the sidebar elsewhere (scratch sheet included) |
| **⌥⌘N** | Open the scratch sheet (one for the whole app) |
| **⌘[** / **⌘]** | Back / forward |
| **⌘↑** / **⌘↓** | Parent folder / open |
| **←** / **→** | In the list, collapse / expand in place the selected folder; in columns, go back / into; in icons, move across the grid |
| **↵** | Rename |
| **Space** | Quick Look |
| **⌘A** | Select all |
| **⌘C** / **⌘X** / **⌘V** | Copy / cut / paste the selected items |
| **⌘Z** | Undo the last file operation |
| **⇧↑** **⇧↓** | Extend selection |
| **/** | Filter the current folder |
| **⌘F** | Find in the current pane |
| **⌥⌘F** | Find and replace in this file |
| **⌘N** / **⌘⇧N** | New file / new folder |
| **⌘⇧C** | Copy path (in the editor: the current file; pages without a path show a hint) |
| **⌘R** | Refresh the current list |
| **F5** / **F6** | Copy / move to the other pane |
| **⌘⌫** | Move to Trash; in the Trash, restore |
| **⌥⌘⌫** | Delete immediately (only in the Trash, cannot be undone) |
| **⌘⇧.** | Show hidden files |
| **Esc** | Clear selection, dismiss overlays |

Drag empty toolbar space to move the window, double-click it to zoom. The sidebar edge and the split seams remember their width across restarts; the header seams only keep their column widths for this run — they survive switching panes, but reset on restart. Every area has its own context menu, and menus work with the keyboard: **↑↓** to move, **↵** to run, **→** into a submenu.

## Troubleshooting

**A folder looks empty or will not open.** It is almost always macOS disk access (Desktop, Documents, Downloads, external disks and the Trash are separate). Open **System Settings › Privacy & Security**: turn Bay on under Full Disk Access, or tick the folders under Files and Folders. Restart Bay afterwards. When the Trash is not authorized, that page offers the shortcut itself.

**A file will not open for editing.** Text over 2MB, and text that is not UTF-8 (GBK, Shift-JIS and the like), cannot enter the editor; use an external editor for those. **⌘,** can point at one.

**The agent will not connect.**

```bash
which claude        # this is the path to put in Settings
claude --version    # an old version can fail the handshake
```

**Updates cannot be found.** GitHub's API allows 60 unauthenticated requests per hour; wait a while when it runs out. Or download the dmg straight from `github.com/qiqiangvae/Bay/releases`.
