# Bay

English | [简体中文](readme.md)

A macOS file manager: organize folders with workspaces and sidebar tabs like Arc, and split several folders across one screen like a terminal. Built-in Agent and translation. The core is Rust + Tauri 2; the UI is rendered by the system WebView, and no browser engine ships in the bundle.

Website & downloads: <https://bay.qiqiang.online>

## Highlights

- **Many tasks in one window**: three layers — workspace × pane group × tab. Switching a workspace swaps the whole set; no new windows.
- **Terminal-style splits**: `⌘D` / `⌘⇧D` split the current pane group without limit; drag the seams to resize, ⤢ temporarily fills the screen with one pane.
- **Move files from the keyboard**: `F5` / `F6` copy · move to another pane; the file clipboard spans panes and interoperates with the system (paste what Finder copied, paste back into Finder); `⌘Z` undoes 20 steps, and deleted items come back from the Trash.
- **Trash**: `⌘⌫` puts it back (into the original folder recorded by the system, the same record Finder's "Put Back" uses), `⌥⌘⌫` deletes immediately, emptying asks first; optional auto-clean by retention days (off by default).
- **Staging Area**: gather files across folders — drag them onto the row at the bottom of the sidebar, or right-click "Store in Staging Area". It records paths only, leaving files untouched; at the end drag the whole batch onto any pane, or "Copy All / Move All" to the focused folder. Cleared on quit.
- **Edit text in the pane**: Markdown edit / preview / live — live lays out headings, lists, tables, front matter and local images, and edit mode highlights source; `⌘B` / `⇧⌘I` / `⌘K`, `⌘⌥1`–`⌘⌥6` change formatting directly, multiple cursors, rectangular selection and line operations behave like any editor, and the floating "?" at the bottom right lists the keys available for the current file; the outline sidebar follows the text, tables allow cell edits and right-click add/remove row or column, images from the clipboard or Finder insert a reference; in live / preview / presentation, ⌘-click zooms an image; presentation mode fills the window, enlarges the body and turns the pointer into a pen (`⌘⇧P`), JSON formats in one click, code fences highlight by language; task boxes check with one click, code blocks copy in one click, local links and `#anchors` jump directly, right-click in the body inserts images / tables, and the outline highlights the section being read. Nothing is written automatically — `⌘S` saves; edited text also keeps a crash draft; if the file changes on disk, a banner asks immediately; before switching files or closing a tab it saves first, and CRLF and BOM are written back as they were.
- **Toolbar ordered your way**: right-click the toolbar or use Settings › Appearance › Toolbar Buttons, drag icons to reorder within a group, drag the left handle to reorder groups; drag into the tray below to collapse, empty groups disappear, and a narrow window yields items by priority.
- **A scratch sheet within reach**: `⌥⌘N` opens a temporary text sheet; `⌘V` pastes, typing autosaves, and it survives closing the tab and restarting. If it's worth keeping, click "Save as File" in the toolbar (confirm name and location; the sheet clears and you keep pasting). The sheet header switches type; Markdown / JSON reuse the editor's preview, live and formatting.
- **Toolbox with Hosts groups**: between "Toggle theme" and "Collapse status bar" in the bottom bar is the toolbox, holding Scratch, Hosts and Shell; Hosts manages domain mappings in groups like SwitchHosts, each group toggled independently and dragged to reorder, merged in order when enabled. List / source are two views of the same text, plus read-only "System Content" and "Final Preview"; the latter shows exactly what will be written on save. A group toggle is a save: flipping it saves that group immediately, the group header has a save button too, and `⌘S` saves the current group. The system file still contains only one Bay-managed block, rebuilt from enabled groups on save, with everything outside it preserved, an automatic backup before saving, one system authorization, and an optional DNS refresh.
- **Shell configuration**: the same toolbox manages zsh / bash / fish startup files — edit the whole file like a text editor, or edit aliases, variables, PATH entries and functions directly in the live view with drag-to-reorder; there are also edit / preview / live modes. On save it takes a snapshot, checks syntax, writes atomically, then starts a temporary shell as a health probe and rolls back on failure. History keeps the last 50 versions per file plus a baseline, restorable as a whole.
- **The agent can't touch your files**: connect any external ACP client (four built-in presets), select-to-translate, and wide panes show paragraph-by-paragraph side by side. Translations, circling files and opening panes all go through Bay's own MCP tools.
- **Search that prunes**: uses the `ignore` engine from fd and ripgrep, skipping 7 dependency folders by default; the rules are editable, and `.bayignore` adds another layer.
- **11.5 MB**: no Chromium in the bundle; opening apps and fetching icons go straight to AppKit, and archive extraction is delegated to ditto / bsdtar rather than assembling shell commands.
- **Appearance**: Native / Liquid Glass / Islands skins × light and dark, accent color pickable; app icons in three gradient grades, three file icon themes, real system icons for `.app`.
- **UI language**: Simplified Chinese / English (including the system menu bar, error messages and help), following the macOS language by default, lockable in Settings.

## More

Sidebar pinned / temporary areas (folders and text files can be pinned by right-click or drag; a pinned file opens its editor pane), double-tap `⇧` for an overlay to find paths · files · settings · commands, `⌘T` for a new pane group; list / icon / column views, column items toggleable and draggable, rubber-band multi-select in empty space (`⌘` adds, `⇧` extends), four row heights, adjustable font size, weight and family, sorting and filtering, breadcrumbs and back/forward, live refresh; copy / move / rename / delete, drag and drop (including to and from Finder), undoable zip and tar-family extraction, Get Info drawer; Quick Look, Reveal in Finder, `open -a Bay`, open in Terminal or any `.app`; `.md` / `.markdown` can make Bay the system default app (Finder "Get Info → Open With → Change All"), double-click or open from elsewhere to land in the editor; the menu bar is the native set (File / View / Help), and the Bay menu has Check for Updates and What's New, which opens automatically on the first launch after an update. Workspaces, pane groups and all settings live in Application Support; agent conversations are archived per pane and restored on demand after a restart; UI language Simplified Chinese / English, following the system by default, lockable in Settings, effective immediately.

## Install

macOS 12+, Intel and Apple silicon share one universal build.

```bash
brew install --cask qiqiangvae/bay/bay   # upgrade: brew upgrade --cask bay
```

Without Homebrew, download `Bay_x.y.z_universal.dmg` from [Releases](https://github.com/qiqiangvae/Bay/releases) and drag Bay into Applications. The current build is signed with a self-signed certificate and not notarized, so a dmg downloaded from a browser is stopped by Gatekeeper (neither "unidentified developer" nor "is damaged" means the package is broken): right-click Bay in Applications → Open → Open again, or, if you trust the source, `xattr -dr com.apple.quarantine /Applications/Bay.app`. brew installs usually don't carry the quarantine flag.

## Development

Requires macOS, the Rust toolchain, Node and pnpm.

```bash
pnpm install
pnpm tauri dev     # develop
cargo test         # 175 backend tests
pnpm test          # 825 frontend tests (58 files)
```

Trash is governed by macOS Full Disk Access: without it, the Trash page offers an authorization card. Whether a Trash item "remembers its original location" depends on the trash record the system writes to `~/.Trash/.DS_Store` — items without one are marked "original location unknown" and cannot be restored (auto-clean and delete-immediately are unaffected). When the dev build is launched from a terminal / IDE, authorize that app.

## Docs

Architecture [docs/architecture.md](docs/architecture.md) | MCP tools and boundaries [docs/mcp.md](docs/mcp.md) | Glossary and decisions [GLOSSARY.md](GLOSSARY.md), [docs/adr](docs/adr) | Interaction prototypes [docs/prototype/](docs/prototype) (entry [bay-ui-prototype.html](docs/prototype/bay-ui-prototype.html))
