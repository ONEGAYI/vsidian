<div align="center">

<img src="media/vsidian-icon-256.png" width="96" alt="Vsidian">

# Vsidian

**Write Markdown like Obsidian, without leaving VS Code**

[![VS Marketplace](https://vsmarketplacebadges.dev/version-short/onegayi.vsidian.svg?label=VS%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=onegayi.vsidian)
[![VS Code](https://img.shields.io/badge/VS%20Code-1.82.3%2B-0596FB)](https://code.visualstudio.com/)
[![License: MIT](https://img.shields.io/badge/license-MIT-2EA043)](https://github.com/ONEGAYI/vsidian/blob/main/LICENSE)

[Install](#install) · [Official AI skills](#official-ai-skills) · [Feature guide](https://github.com/ONEGAYI/vsidian/blob/main/docs/features.md) · [Changelog](https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG.md) · [中文](https://github.com/ONEGAYI/vsidian/blob/main/README.md)

</div>

![Vsidian live preview animation: reveal Markdown source at the cursor for headings, bold text, equations, wikilinks, hover preview, and plain-text source mode](docs/images/readme/hero-en.gif)

Open a `.md` file and start editing the formatted page. Move the cursor onto a heading, link, or equation to reveal its Markdown. Move away and it renders again.

Preview and edit one note from inside another, or export a document with equations and diagrams to PDF. It all happens in VS Code. Your files stay plain text, so saving, undo, and Git work as usual.

## Live preview

![Typing bold text and a wikilink in live preview, then moving the cursor away to render it](docs/images/readme/live-preview-en.gif)

- **Switch views**: edit in live preview, read without editing in reading view, or switch to source mode. Vsidian remembers your last mode and scroll position across windows.
- **Left sidebar for files and Git source control**: switch between **Files** and **Source Control**—browse files with type icons and Git status, drag files and folders to move them and update references (hold `Ctrl` or `⌘` to preview on hover), or stage, commit, switch branches, and inspect commit history with incoming and outgoing changes per repository.
- **Render what’s on screen**: live preview and reading view render content around the viewport instead of drawing the whole document at once.
- **Keep familiar editing controls**: use multiple cursors, select the next match with `Ctrl+D`, find and replace with regex, or jump to a line with `Ctrl+G`.
- **Write in Chinese or English**: the interface supports both languages. In Chinese text, `Ctrl+arrow` moves by word, with an optional jieba segmenter.

> **100,000 lines, 8.9 MB**: opening the test note and completing the first edit took 671 ms. Subsequent keystrokes averaged 16.7 ms. The 1,000-, 10,000-, and 100,000-line samples each mounted 75 content DOM nodes at the top of the file.
>
> <sub>September 2026 benchmark on a Ryzen 7 9700X with VS Code 1.86.2. See the [performance report](https://github.com/ONEGAYI/vsidian/blob/main/docs/perf/2026-09-mvp-performance-summary.md) for the test method.</sub>

## Wikilinks and references

**Follow a reference without losing your place.**

![Wikilink suggestions, hover preview, an embedded note, and backlinks](docs/images/readme/links-en.png)

- **Type `[[`** to find notes, images, or PDFs. Add `#` or `^` to choose a heading or block in the target note.
- **Ctrl-hover to peek** at a note, section, or block and edit the note right in the popup. Code previews use VS Code syntax colors, and PDFs can be browsed by page.
- **Embed a note with `![[Note]]`**. Edits in the card save to the linked note without changing the surrounding document.
- **Find backlinks and outgoing links** in the sidebar. Click a result to jump to the reference.
- **Rename or move a file in VS Code** and Vsidian can update the workspace links and image references that point to it.

## Tables, callouts, equations, and diagrams

**Edit a table as a grid. See equations and diagrams on the page.**

![A table selection, callout type previews, a code card, and a rendered equation and diagram](docs/images/readme/blocks-en.png)

- **Tables**: in live preview, edit cells, drag to select and copy a rectangle, and add, delete, or reorder rows and columns, including in lists and quotes. In reading view, you can also select and copy a rectangle, and headers stay visible by default as you scroll through long Markdown tables.
- **Callouts**: type `> [!note]` or preview the colors of 13 built-in types in the context menu. Callouts can fold or nest and render in hover previews, embeds, and PDF exports.
- **Math and diagrams**: KaTeX and Mermaid render in both views. Mermaid flowcharts support image nodes, Font Awesome 4 icons, and `$$…$$` math. In the full-screen viewer, zoom in, copy an image or its SVG source, or export an SVG or PNG file.
- **Code cards**: get line numbers, a language badge, copy and fold buttons, and syntax colors from the VS Code theme.
- **Native HTML**: both views render supported inline and block HTML, including document styles, `<details>`, media, iframes, SVG, and MathML. Scripts and unsafe attributes are removed.
- **Frontmatter**: view YAML as a property table and add, change, or remove properties in a popover.

## Export notes

### Standard Markdown export

**Save a note with wikilinks and embeds as portable Markdown for other editors.**

- Open the **Export** menu in the editor toolbar (or use the source-mode title bar or Command Palette) and choose **Export current note as standard Markdown** to export a saved `.md` note. By default, Vsidian saves `<note>.export.md` beside the original without modifying it or overwriting existing files.
- Single-note exports convert Obsidian wikilinks to standard Markdown links, expand embedded notes, and keep attachment links without copying attachments (see the [feature guide](https://github.com/ONEGAYI/vsidian/blob/main/docs/features.md#通用-markdown-导出) for full rules, in Chinese).
- To include attachments and folder structure, choose **Export current workspace as standard Markdown** or **Export folder as standard Markdown** from the **Export** menu or Command Palette, or right-click a folder in the Explorer or Vsidian sidebar. Directory exports can also render Mermaid diagrams and supported add-on drawings (such as Excalidraw) as images under **Settings → Export**.
- In Remote SSH sessions, conversion and saving both run directly on the remote host.

### PDF export

**See the actual PDF pages before you save.**

![PDF export window with a page preview and print settings](docs/images/readme/pdf-export-en.png)

- Export the current document or selection, export several files separately, or merge them into one PDF.
- Preview pages at print size and adjust paper, margins, scale, headers and footers, page numbers, and heading bookmarks.
- The export uses the reading view’s layout, including tables, math, diagrams, and embeds.
- In Remote SSH sessions, PDFs are generated and saved on your local machine.

## Appearance and shortcuts

**Restyle the editor with CSS snippets, including supported Obsidian variables.**

![The same note before and after applying a CSS snippet, beside snippet settings and the style reference](docs/images/readme/styling-en.png)

- **CSS snippets**: choose a folder in Appearance settings and toggle snippets one at a time. Snippets support `@import`, HTTPS stylesheets, and web fonts.
- **Obsidian CSS**: selectors and variables marked as directly compatible in the style reference work under their original names.
- **Style reference**: search the public styling reference offline or export it as JSON for other tools.
- **Shortcuts**: rebind actions in one place, including two-step chords. Check conflicts, clear shortcuts, or reset them to the defaults.

## Add-ons

A VS Code extension can declare itself a Vsidian add-on. Vsidian discovers it on install. Add-ons can provide settings pages, input behaviors, code-block renderers, paste converters, themes, commands, menus, toolbar buttons, and panels. If an add-on fails, Vsidian withdraws its contributions without disabling built-in features or other add-ons.

Install [Vsidian Agent Bridge](https://github.com/ONEGAYI/vsidian-agent-bridge) to restore formulas when pasting rich text from sources such as Antigravity. Inline formulas require Vsidian 1.8.0 or later; display formulas require Vsidian 1.9.0 and Bridge 0.3.0 or later.

Install [Vsidian Excalidraw](https://github.com/ONEGAYI/vsidian-excalidraw) to edit the same drawing in VS Code and Obsidian. With Vsidian 1.10.0 or later, a standalone `![[Drawing]]` in a note shows a read-only preview.

See the [add-on developer guide](https://github.com/ONEGAYI/vsidian/blob/main/docs/addons/developer-guide.md). The current stable API is 1.13.0. Compatibility commitments began with 1.1.0.

## Official AI skills

**Paste one prompt into your AI coding agent and it writes Vsidian superset syntax and CSS snippets accurately—no guessed selectors, no mismatched Obsidian rules.**

| What usually goes wrong with generic AI prompts | What works out of the box with official skills | Skill |
| --- | --- | --- |
| Copies Obsidian-only syntax like `%%comments%%`, inline `#tags`, or `[/]` tasks, or breaks reading-view tables with unescaped pipes | Uses `<!-- comments -->`, line-number links like `[source](app.ts:42)`, code-slice embeds `![[file.ts#range=10-30]]`, percentage image sizing `![[img.png\|50%]]`, and scoped `<style>` blocks | [`vsidian-markdown`](https://github.com/ONEGAYI/vsidian/tree/main/skills/vsidian-markdown) |
| Guesses CSS class names that silently fail in live preview or break under reading-view virtualization | Queries the synced public styling contract first, reuses directly compatible Obsidian variables, and avoids `#app` inheritance and virtualization traps | [`vsidian-css`](https://github.com/ONEGAYI/vsidian/tree/main/skills/vsidian-css) |

### Install in one prompt (sparse checkout, no full repo clone)

Copy and send this prompt to Claude Code, Codex, Cursor, Antigravity, or any Agent Skills–compatible assistant (you can also copy it in one click from **Vsidian Settings → About → Get Agent Skill**):

```text
Please install the official Vsidian Agent Skills (`vsidian-markdown` and `vsidian-css`):
1. Use Git sparse checkout to fetch only the `skills/` directory from https://github.com/ONEGAYI/vsidian.git into a temporary folder (`git clone --depth 1 --filter=blob:none --sparse https://github.com/ONEGAYI/vsidian.git <temp-dir>`, then `git -C <temp-dir> sparse-checkout set skills`; omit `--filter=blob:none` if your Git version does not support partial clones).
2. Copy both `skills/vsidian-markdown` and `skills/vsidian-css` (including their `references/` and `scripts/` subdirectories) into my agent's global skills directory (or the current workspace skills directory if I specify one).
3. Remove the temporary folder, verify both `SKILL.md` files are in place, and report the installed paths.
```

> To update later, simply tell your agent **"Update vsidian-markdown"** or **"Update vsidian-css"**—both skills include built-in sparse-checkout self-update instructions.

<details>
<summary><strong>Manual sparse-checkout command</strong></summary>

```bash
# Fetch only skills/ without downloading repository history, images, or submodules
git clone --depth 1 --filter=blob:none --sparse https://github.com/ONEGAYI/vsidian.git /tmp/vsidian-skills
git -C /tmp/vsidian-skills sparse-checkout set skills
# Copy /tmp/vsidian-skills/skills/vsidian-markdown and vsidian-css into your agent's skills folder, then remove /tmp/vsidian-skills
```

</details>

## More features

| Editing | Links and images | Interface |
| --- | --- | --- |
| Fold sections by heading | Save pasted images to a chosen folder | Search the outline or drag to reorder sections |
| Convert rich text to Markdown and undo in steps | Drag a corner to resize an image | Context menu for the live preview body |
| Paste original text with `Ctrl+Shift+V` | Zoom, pan, and save originals in the image viewer | Adjust readable line width |
| Check off tasks | Optional web-link preview cards | Show the link destination on hover |
| Continue lists and quotes with `Enter`, indent with `Tab` | Copy a block link like `[[Note#^id]]` | Restore Vsidian as the default Markdown editor |
| Apply formatting from the quick-action bar | Jump to a line with `[text](note.md:103)` | Refresh images and diagrams from the toolbar |
| Footnotes: `[^` suggestions, hover peek, and round-trip jumps | Grouped permission management for external files and tools | Pause-grouped undo and redo for continuous typing |

See the [feature guide](https://github.com/ONEGAYI/vsidian/blob/main/docs/features.md) for full behavior and settings (in Chinese).

## Install

**Marketplace**: in VS Code 1.82.3 or later, search for **Vsidian** in Extensions or visit the [Marketplace page](https://marketplace.visualstudio.com/items?itemName=onegayi.vsidian). Reload the window after installation.

**Manual VSIX**: download `vsidian-*.vsix` from [GitHub Releases](https://github.com/ONEGAYI/vsidian/releases), run **Extensions: Install from VSIX…** in the Command Palette, and reload. For Remote SSH, install the same VSIX in the remote extension host.

Now open a `.md` file to enter live preview.

## Known limitations

- Vsidian supports Markdown. Obsidian Canvas, whiteboards, other note formats, and Obsidian plugins aren’t supported; Vsidian has its own add-on system.
- Remote images can load from any HTTPS source, so an image can serve as a tracking pixel.
- Very long code blocks fall back to plain text without syntax highlighting.
- Opening a note from workspace search or the Problems panel doesn’t jump to the matching location. Use **Reveal selected search result** to jump manually ([VS Code issue #289785](https://github.com/microsoft/vscode/issues/289785)).

## Build from source

```bash
git submodule update --init -- vendor/obsidian-export
npm ci                        # install pinned project dependencies
npm run setup:markdown-export # install export engine dependencies
npm run compile               # bundle with esbuild and type-check with tsc
npm run test:unit             # unit tests, no VS Code host required
npm run test:browser          # Playwright (first run: npx playwright install chromium)
npm run test:integration      # integration tests in a VS Code host
npm run release:check         # package and check the VSIX
```

If your worktree links a shared `node_modules` directory, skip the root `npm ci` but still run `npm run setup:markdown-export` to install the export engine dependencies.

On Windows, integration tests launch VS Code on a separate desktop by default. See the launchers under `test/integration/` for foreground and sharded runs. The in-repo skills describe the [release process](https://github.com/ONEGAYI/vsidian/tree/main/.agents/skills/release) and [styling compatibility checks](https://github.com/ONEGAYI/vsidian/tree/main/.agents/skills/style-contract).

Report a problem in [Issues](https://github.com/ONEGAYI/vsidian/issues) or browse the [version history](https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG.md).
