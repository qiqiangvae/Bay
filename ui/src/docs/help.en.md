Bay manages your local files in one window and lets an agent work on them. This page is about using it, not about how it is built.

## Getting started

The first launch lands on an empty pane: type a path, press return, and that pane becomes that directory.

The left column holds workspaces and tabs. **⇧⇧** is the global entry — paths, files, settings and commands are all searchable there. The right end of the window toolbar is the capabilities area: translation and agents start from there.

Three things to remember first:

- Panes can be split, maximized, and dragged into another pane group; closed tabs come back from **⌘⇧T**.
- Right-click a tab and choose “Pin to Sidebar” to keep a directory around.
- Close the window and open it again: workspaces, tabs, split ratios and scroll positions are all still there.

## Files and folders

There are three list views: list, icons, columns. Spacing and font size live in **Settings › Appearance › List**.

- Drag an item onto another pane to move it; hold **⌥** to copy.
  - Dropping on a sidebar tab is the same thing; across volumes it copies first, then deletes.
  - Dropping on the Dock or another app hands it to the system, exactly like dragging in Finder.
- **F5** copies to the other pane, **F6** moves, without going through the clipboard.
- Type letters over the file list to jump to an item; a few letters in a row count as a prefix.
- Right-click an archive for “Extract Here”; select a few items and right-click to “Compress into One Archive”.

**⌘N** makes a new file, **⌘⇧N** a new folder: both land in the focused pane's directory, the name is editable right away, and **⌘Z** undoes it.

Deletions always go to the Trash — **⌘⌫**. Reading items in the Trash needs “Full Disk Access” for Bay, otherwise the list stays empty; that is not the same as having deleted them.

## The three Markdown modes

Which mode a `.md` file opens in is set by **Settings › Editor › Mode when opening Markdown**; the pane toolbar can switch at any time:

| Mode | What it does |
| --- | --- |
| Edit | Plain source with line numbers, no rendering at all |
| Preview | Read-only; all markup hidden, tables become real tables |
| Live | Renders while you write: the span under the cursor shows its markup, and table cells can be edited in place |

Saving is explicit (**⌘S**). Switching modes, changing tabs and closing a pane each flush once, so a misclick does not lose text.

**Format Markdown** in the pane menu tidies blank lines, trailing spaces, heading and list markers, and table columns — layout only, never content: code fences are left untouched, front matter is preserved, and a line like `#title` (which is body text, not a heading) is not rewritten. It saves when done, and **⌘Z** undoes it.

All three modes take a pane-local text size: **⌘+** grows it, **⌘−** shrinks it (1 px per step, 9–28 px), and **⌘0** returns to the **Settings › Editor › Text Size** value. It affects only this pane; headings, inline code and tables scale with it, and the status bar shows the actual px once you depart from the setting. The pane menu carries the same three items.

**⌘⇧P** is presentation mode: the pane fills the window, the text grows, and the pointer becomes a pen. **⌘+** / **⌘−** there adjust the presentation size (sharing the setting); **Background** on the bar picks a paper color for that session, and exiting returns to the configured one.

## Agent pane

An agent pane is bound to a launch command. In one turn it may answer with markdown, call tools that change files (progress shows in the card header), or ask for permission (granted from the card).

- “Open in Pane” in the card's top right drops the turn's result into a result pane for comparison, copying and export.
- **⌘⇧A** is the overview of every session, across workspaces.
- When the pane header says “Not connected”, click it to reconnect. Usually the command path is wrong, or you are not signed in.

## Shortcuts

| Key | What it does |
| --- | --- |
| **⌃1–9** | Switch workspace |
| **⌘1–9** | Switch pane group |
| **⌘E** | Toggle between the two most recent pane groups |
| **⇧⇧** | Search paths · files · settings · commands |
| **⌘T** | New pane group |
| **⌘D** / **⌘⇧D** | Split right / split below |
| **⌘W** | Close the current tab |
| **⌘⇧T** | Reopen the last closed tab |
| **⌘,** | Settings |
| **⌘⇧A** | All sessions |
| **⌘S** | Hide the sidebar |
| **⌘[** / **⌘]** | Back / forward |
| **⌘↑** / **⌘↓** | Parent folder / open |
| **↵** | Rename |
| **Space** | Quick Look |
| **⌘A** | Select all |
| **⇧↑** **⇧↓** | Extend selection |
| **/** | Filter the current folder |
| **⌘F** | Find in the current pane |
| **⌥⌘F** | Find and replace in this file |
| **⌘N** / **⌘⇧N** | New file / new folder |
| **⌘⇧C** | Copy path |
| **⌘R** | Refresh the current list |
| **F5** / **F6** | Copy / move to the other pane |
| **⌘⌫** | Move to Trash |
| **⌘⇧.** | Show hidden files |
| **Esc** | Clear selection, dismiss overlays |

Drag empty toolbar space to move the window, double-click it to zoom; the sidebar edge, the header seams and the split seams all drag, and the ratios are remembered. Every area has its own context menu, and menus work with the keyboard: **↑↓** to move, **↵** to run, **→** into a submenu.

## Troubleshooting

**A folder looks empty or will not open.** It is almost always macOS disk access (Desktop, Documents, Downloads, external disks and the Trash are separate). **Settings › Data & About › Permissions** shows which one is missing and jumps to System Settings; restart Bay afterwards.

**A file will not open for editing.** Text over 2MB, and text that is not UTF-8 (GBK, Shift-JIS and the like), cannot enter the editor; use an external editor for those. **⌘,** can point at one.

**The agent will not connect.**

```bash
which claude        # this is the path to put in Settings
claude --version    # an old version can fail the handshake
```

**Updates cannot be found.** GitHub's API allows 60 unauthenticated requests per hour; wait a while when it runs out. Or download the dmg straight from `github.com/qiqiangvae/Bay/releases`.
