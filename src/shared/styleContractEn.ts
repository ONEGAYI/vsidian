// 样式参考条目英文平行覆盖（#178 机制 + #179 content 域全量 + #180 chrome
// 域全量）：设置页「样式参考」条目文档字段的英文版单一事实源——中文清单
// （./styleContract）保持权威基准不动，本模块按条目 id 索引、字段级覆盖；
// 取词规则为**英文优先、条目或字段缺失回退中文基准**（规格
// docs/specs/style-reference-i18n.md）。227 条（content 91 + chrome 136）
// 已全量覆盖（域级完整性由 test/unit/styleContractEn.test.ts 钉住）。
//
// 字段分级（规格钉死）：
// - 双语（可覆盖）：purpose / states / dom / deprecated / removed /
//   obsidian.counterpart——设置页渲染的说明性文案（dom 当前仅离线 HTML
//   指南渲染，按同一分级提供覆盖）；
// - 不译（覆盖对象中不得出现）：target / example / aliasTargets /
//   introduced / verification / id / views——代码标识符、CSS 代码、工单号、
//   测试定位，语言无关或可检索性优先。
//
// 消费方与包体纪律：
// - `scripts/genStyleGuide.mjs` 加载 STYLE_CONTRACT_EN_OVERRIDES 内联进
//   设置页渲染数据 src/webview/styleGuideData.ts（一致性由
//   test/unit/styleContractEn.test.ts 钉住）；契约 JSON 与离线 HTML 固定
//   取中文，不消费本模块。
// - 设置页（styleReferenceSettings.ts）按 UI 语言调用参数化取词函数
//   applyStyleContractEntryOverride，覆盖表经生成物内联数据传入——本文件
//   的覆盖数据不进任何 bundle（webview 侧仅 type 依赖，编译后擦除）。
// - CJK 防回潮扫描：本文件为纯英文数据（注释不计字面量），不需豁免。
import type { StyleContractEntry } from './styleContract'

/** 条目英文覆盖形态（字段级）：仅双语字段可覆盖，键全部可选；obsidian
 *  覆盖形态固定为 { counterpart }（support 等级是枚举、语言无关） */
export interface StyleContractEntryOverride {
  purpose?: string
  states?: string
  dom?: string
  deprecated?: string
  removed?: string
  obsidian?: { counterpart: string }
}

/** 英文覆盖表：条目 id → 字段级覆盖（未覆盖条目/字段渲染时回退中文基准） */
export const STYLE_CONTRACT_EN_OVERRIDES: Readonly<Record<string, StyleContractEntryOverride>> = {
  // 试点：「容器与视图」类目 2 条（#178；术语对齐 locales/en.ts 与
  // README.en.md——live preview / reading view / mounted on demand）
  'container-live': {
    purpose: 'Live preview view container; holds the CodeMirror 6 editor.',
    dom: 'Descendant of #app. The main container stays in the DOM with display:none in reading view so styles still match.',
    obsidian: {
      counterpart:
        '.markdown-source-view (editing-area container), .mod-cm6 (CM6 mode marker), .cm-s-obsidian (CM theme container)',
    },
  },
  'container-reading': {
    purpose: 'Reading view container; holds block-level structures that are mounted on demand.',
    dom: 'Descendant of #app; blocks are real semantic tags rendered by markdown-it, so tag selectors (p/h1/strong etc.) match naturally as descendants of the container.',
    obsidian: { counterpart: '.markdown-preview-view (reading view container)' },
  },

  'minimap': {
    purpose: 'Container for the document overview and persistent custom scrollbar at the right edge. The note body uses the remaining width.',
    states: 'Live Preview and Reading view have separate toggles (both enabled by default). Closing the thumbnail or narrowing the window retains a 9px custom scrollbar.',
    dom: 'Below the main editor controls and to the left of the outline sidebar, alongside the two main document views.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'minimap-resizer': {
    purpose: 'Left-edge separator for dragging or using arrow keys to resize, and double-clicking to reset.',
    states: 'Highlights on hover or drag; accepts arrow keys and Enter when focused.',
    dom: 'Vertical hit area along the left edge of the minimap.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'minimap-slider': {
    purpose: 'Viewport indicator over the minimap thumbnail. Drag it to scroll the note.',
    states: 'Subtle whenever the minimap is visible, and darker on hover or drag.',
    dom: 'Above the minimap canvas, leaving space for the scrollbar on the right.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'minimap-scrollbar': {
    purpose: 'Vertical scroll track at the right edge of the minimap. Click or use the keyboard to scroll the note.',
    states: 'A 9px track remains available in Live and Reading, even with the minimap closed or in a narrow pane. It fades in and out as the pointer enters and leaves the editor and stays visible during keyboard focus or dragging.',
    dom: 'Track between the up/down buttons at the right edge of the minimap container, containing the thumb. Its parent shrinks to 9px when the thumbnail closes.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'minimap-scrollbar-thumb': {
    purpose: 'Vertical thumb synchronized with the body viewport size and scroll position.',
    states: 'Fades with the track. Rounded ends and translucent theme colors gain contrast on hover and during dragging. Fills the track between the arrows when the note does not scroll.',
    dom: 'Thumb element inside the right-hand scrollbar track.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'var-minimap-width': {
    purpose: 'Rendered width of the minimap. Uses the Minimap width setting by default (100px); snippets can override it within 60–200px.',
    dom: 'Defined on #app and used by .vsidian-minimap; may be overridden within the minimap scope.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'var-minimap-background': {
    purpose: 'Minimap background and base color for thumbnail pixels. Defaults to the VS Code minimap or editor background.',
    dom: 'Defined on #app and used by both the minimap container and its canvas.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'var-minimap-border': {
    purpose: 'Color of the divider between the note body and the minimap.',
    dom: 'Defined on #app and used by the left border of the minimap container.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'var-minimap-slider-background': {
    purpose: 'Resting background fill of the viewport indicator.',
    dom: 'Defined on #app and used by the minimap viewport indicator.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'var-minimap-slider-hover-background': {
    purpose: 'Background fill of the viewport indicator on hover or drag.',
    dom: 'Defined on #app and used by the hovered or dragged viewport indicator.',
    obsidian: { counterpart: 'No counterpart' },
  },

  // ---- 标题（heading，4 条）----
  'live-heading-line': {
    purpose:
      'Line container class for live headings (attached to the .cm-line line element); the whole-line styling entry point.',
    dom: 'A .cm-line line element inside the live container; the # heading markers are revealed when the cursor enters the heading line.',
    obsidian: { counterpart: '.HyperMD-header-{1..6} (the Obsidian live heading line container class)' },
  },
  'live-header-span': {
    purpose:
      'Content span class for live headings (a mark decoration wrapping only the heading text); the inline token-level entry point.',
    dom: 'A mark decoration span inside the heading line; Setext headings match as well.',
    obsidian: { counterpart: '.cm-header-{1..6} (the Obsidian live heading inline token class)' },
  },
  'live-heading-inview': {
    purpose:
      'Marks heading lines currently inside the viewport; since #55 it only scopes the active heading background and serves as an observation hook, drawing no styles of its own.',
    states: 'Added when a heading line enters the viewport; added and removed as scrolling proceeds.',
    dom: 'Same element as .vsidian-heading-line-{n} (a line-level modifier class).',
    obsidian: { counterpart: 'No direct counterpart (Obsidian has no in-viewport heading indicator class)' },
  },
  'live-heading-active': {
    purpose:
      'Line background accent for the heading line under the cursor; the # heading markers are revealed when the cursor enters the line.',
    states: 'Added while the cursor is inside the heading range; removed as soon as it leaves.',
    dom: 'Same element as .vsidian-heading-line-{n}; background drawing is scoped by the inview class.',
    obsidian: { counterpart: 'No direct counterpart (a vsidian-specific extension)' },
  },

  // ---- 行内格式（inline-format，7 条）----
  'inline-strong': {
    purpose:
      'Entry point for bold content: a mark decoration span in live view; a semantic strong tag rendered by markdown-it in reading view.',
    states:
      'In live view the ** markers are revealed when the cursor touches them and return to the formatted form when it leaves.',
    dom: 'Live: a mark span inside heading/body lines. Reading: a real <strong> element inside the block.',
    obsidian: { counterpart: '.cm-strong (live token) / .markdown-preview-view strong (reading tag)' },
  },
  'inline-emphasis': {
    purpose:
      'Entry point for italic content: a mark decoration span in live view; a semantic em tag in reading view.',
    states: 'In live view the * / _ markers are revealed when the cursor touches them.',
    dom: 'Same two-view structure as inline-strong.',
    obsidian: { counterpart: '.cm-emphasis (live token) / .markdown-preview-view em (reading tag)' },
  },
  'inline-code': {
    purpose:
      'Entry point for inline code content: a mark decoration span in live view; a semantic code tag in reading view.',
    states: 'In live view the backtick markers are revealed when the cursor touches them.',
    dom: 'Live: an inline mark span (multi-backtick fences match by their actual delimiter length). Reading: a <code> element inside the block.',
    obsidian: { counterpart: '.cm-inline-code (Obsidian also uses .cm-hmd-inline-code; this contract promises the former)' },
  },
  'inline-highlight': {
    purpose:
      'Entry point for highlighted (==text==) content: the live span carries a persistent theme-colored background; reading view uses the mark tag. For the background variable see var-highlight-background.',
    states: 'In live view the == delimiters are revealed when the cursor touches them (same semantics as bold).',
    dom: 'Live: a mark decoration span. Reading: a <mark> element inside the block.',
    obsidian: { counterpart: '.cm-highlight (live token) / .markdown-preview-view mark' },
  },
  'inline-strikethrough': {
    purpose:
      'Entry point for strikethrough (~~text~~) content in reading view: markdown-it renders the semantic del tag. The live side is supported since #483 (see inline-strikethrough-live).',
    dom: 'A <del> element inside the reading block.',
    obsidian: { counterpart: '.markdown-preview-view del (reading tag)' },
  },
  'inline-strikethrough-live': {
    purpose:
      'Entry point for strikethrough (~~text~~) content in live view (#483): the content span carries a persistent line-through and the ~~ delimiters are revealed when the cursor touches them (same semantics as bold); previously undecorated (historical record in limit-strikethrough-live).',
    states: 'In live view the ~~ delimiters are revealed when the cursor touches them (same semantics as bold).',
    dom: 'A mark decoration span inside the live container.',
    obsidian: { counterpart: '.cm-strikethrough (live token)' },
  },
  'html-comment': {
    purpose:
      'Dimming entry point for HTML comments (#139): in live view the whole inline Comment / multi-line CommentBlock range (delimiters included) gets a mark decoration span rendered at low contrast by mixing 45% into the foreground (not hidden, not folded — readable and editable). In reading view comments are removed entirely before rendering (line breaks kept, no inline gap left), so nothing shows and there is no class to target.',
    states:
      'The dimmed color is always visible in live view (no reveal-on-touch semantics — comments do not participate in the two-state toggle; Ctrl+/ is the only way to remove them).',
    dom: 'A mark decoration span inside the live container; node names follow Lezer observation (inline Comment / block CommentBlock — HTMLBlock is a real HTML block whose inner comments are unreachable).',
    obsidian: { counterpart: 'Direction of .cm-comment (semantically equivalent in Obsidian, but the original name is not promised to match)' },
  },
  'block-id-mark': {
    purpose:
      'Dimming entry point for block id markers (#163 acceptance feedback): in live view both forms — a trailing ` ^id` at end of line and a standalone `^id` line — get a whole-range mark decoration span (including the leading whitespace of the trailing form), rendered at low contrast by mixing 45% into the body foreground. The color transforms relative to the body color instead of anchoring to a fixed value, so custom font colors keep working; a single color-mix rule serves both dark and light themes; not hidden, not folded — readable and editable. In reading view the markers are stripped before rendering (blockIdStrip: trailing markers deleted, standalone lines deleted with their line breaks kept), so nothing shows and there is no class to target.',
    states:
      'The dimmed color is always visible in live view (a block id is a structural marker with no cursor two-state toggle; copy block link lives in the context menu / keyboard shortcut).',
    dom: 'A mark decoration span inside the live container; markers inside fences do not match (code content), while a trailing marker on the closing fence line does match (the id of the fence block itself).',
    obsidian: { counterpart: 'None (Obsidian hides block ids in reading view and dims them via built-in live styles, with no public class name)' },
  },

  // ---- 行级语法（line-syntax，5 条）----
  'live-code-line': {
    purpose:
      'Line class for live fenced/indented code lines (fence marker lines included); for the line class while cards are enabled see live-code-card-line in the chrome domain.',
    dom: 'A .cm-line line element inside the live container; matches line by line inside fences.',
    obsidian: { counterpart: '.HyperMD-codeblock (the Obsidian code block line class family)' },
  },
  'live-quote-line': {
    purpose:
      'Line class for live quotes (the > prefix); no quote-specific syntax spans are emitted (see limit-quote-span). The 3px accent bar uses var-quote-bar-color, shared with reading blockquotes. Left padding is calc(0.9em + 3px). List depth indentation is added inside that quote padding. Internal shared text-selection marks keep nonempty selections visible without changing the quote background.',
    states: 'The > marker at line start is only revealed near the marker and its adjacent spaces.',
    dom: 'A .cm-line line element inside the live container.',
    obsidian: { counterpart: '.HyperMD-quote (the Obsidian quote line class)' },
  },
  callout: {
    purpose:
      'The callout container family (built in #653/T02, extended in #654/T03 to all types/aliases/rich titles/nested combinations, container visuals migrated in #673/T05): the Obsidian names are the public primary class names (emitted directly as-is, no vsidian prefix and no alias bridge). Recognition happens on the first line of the quote container\'s first paragraph (`> [!type] title`, one shared recognizer for both views; all 13 canonical types plus 14 aliases supported, with data-callout exposing the normalized original id — aliases are never rewritten; unknown types fall back to the note look); a callout replaces that quote layer\'s accent bar and background while inner plain quotes keep their own look. **Live is a BlockWrapper container shape (as of #673/T05)**: non-list callouts are carried by a native CM6 wrapper — div.callout[data-callout][data-callout-depth] wrapping all container lines (lazy continuation lines included); the container visuals (four-side padding, four-side border, radius, dual-channel background) and the type-variable scope live on the wrapper; the title line still carries line-level .callout-title and body lines carry .callout-content (the .callout primary class and data-callout are **not on the lines** — avoiding double snippet hits/double painting). Nesting is wrapper nesting: the `.callout .callout` descendant selector and `[data-callout-depth]` (1-based) now reach Live — superseding the V01 §4.2 data-callout-lN proposal. **Callouts inside list containers keep the line-level full shape in v1** (every line carries .callout + data-callout with line-painted visuals — a documented boundary). Hard constraint (probe S1b/S1c): **no vertical margin on the wrapper** — a snippet setting vertical margin on .callout in Live shifts click hit-testing (margins are outside posAtCoords accounting); use padding for spacing; the constraint is carried by an explicit `margin: 0` on the wrapper rule (review T05-P2, 2026-10-31) — common snippets like `.callout { margin: 10px 0 }` (0,1,0) hitting the live wrapper have their vertical component zeroed, so snippet margins never enter hit-test accounting. `.callout > .callout-content` strict parent-child selectors remain reading-side only (Live\'s .callout-content is line-level). Reading emits a real container: div.callout[data-callout] > div.callout-title(.callout-icon + .callout-title-inner) + div.callout-content; explicit titles reuse the existing inline-format and link rendering (sanitization included), and missing titles derive a default from the source. No layout reproduction is promised for arbitrary Obsidian themes or complex selectors (:has() and other content-position conditions) — only the tested entries above are promised.',
    states:
      'In live, the `[!type]` declaration on the title line stays hidden (replaced by a .callout-icon widget) until a cursor or selection endpoint touches the title line (same endpoint semantics as QuoteMark); without an explicit title a derived default title is shown (never written back to the source). Fold (#655/T04): title lines with a +/- declaration carry is-collapsible (source-derived) and the collapsed state carries is-collapsed (view-state consumed — the calloutFoldField state source), with the .callout-fold arrow at the title-line tail (carrying the data-callout-fold sign; it withdraws with the source reveal when the title line is touched); reading collapses via .callout.is-collapsed > .callout-content { display: none }. Toggling never writes back, both views of one instance share the state, and navigation into a collapsed region auto-expands. Icons (#657/T06): the default .callout-icon is an empty CSS-mask element; a successful --callout-icon customization injects the sanitized SVG with the internal class vsidian-callout-icon-custom (mask off, currentColor following the type color); invalid values keep the default icon with a console.warn diagnostic. Hot reload (measured in #673/T05, revised in #677): snippets changing the live wrapper\'s padding/border at runtime self-heal — coordinate mapping becomes consistent again once the layout settles (about a frame), and click precision is pinned by the browser suite; the earlier no-self-heal finding belonged to the probe\'s hand-assembled wrapper and does not recur in production assembly.',
    dom: 'Live (as of #673/T05): non-list callouts are div.callout[data-callout][data-callout-depth] wrappers around .cm-line lines (internal marker class vsidian-callout-wrap; the title line carries line-level .callout-title, body lines line-level .callout-content, and the quiet line class only silences the quote accent bar); the line-level concession rule (zeroing background/left padding) excludes code-card lines via :not(.vsidian-code-card-line) (review T05-P1, 2026-10-31, the probe §4.3 shape reproduced) — fences inside quotes become code-card lines in live as of T06 (carrying the quiet class too), and being hit by the concession rule would zero the card padding-left while the negative text-indent survives (hanging-indent collapse, the line number thrown outside the wrapper box, the card background wiped); excluded, card lines are fully carried by the card line rule family (padding-left/text-indent kept a matched pair); callouts inside list containers keep the line-level full shape (lines carry .callout + data-callout); the declaration is an inline replace widget. Reading: a strict div.callout container family.',
    obsidian: { counterpart: 'The .callout family (same names as Obsidian reading; Obsidian live uses a block widget — vsidian live carries the container on a CM6 BlockWrapper while keeping real source lines editable)' },
  },
  'live-hr-line': {
    purpose:
      'Line-level class for live horizontal rules; since #106 the rendered state took over, and this class remains for coloring the raw-source state.',
    states: 'The source text is revealed while the cursor touches the line (the line class still matches).',
    dom: 'A .cm-line line element inside the live container.',
    obsidian: { counterpart: '.cm-hr (the Obsidian horizontal rule token class)' },
  },
  'live-hr-widget': {
    purpose:
      'The rendered widget element for live horizontal rules (#106: the source text is hidden unless touched, and this element draws the actual rule as a centered gradient; its line box height equals the body line height, and its color shares the reading hr variable --vsidian-hr-color).',
    states: 'The widget is withdrawn and the source shown while the cursor touches the line.',
    dom: 'An inline element replacing the entire horizontal rule source text.',
    obsidian: { counterpart: 'The rule-drawing side of .cm-hr (Obsidian draws through the same token class; vsidian splits this into a line class and a widget)' },
  },
  'live-frontmatter-line': {
    purpose: 'Stable Live frontmatter line class. It carries the read-only table when formed. In source view, .tok-* classes color the YAML and .vsidian-fm-fence-line dims only the fences. The header is not parsed as Markdown.',
    dom: 'A .cm-line line element inside the live container; boundaries are determined by markdownDoc.frontmatterRange (shared by both views).',
    obsidian: { counterpart: '.cm-hmd-frontmatter (the Obsidian frontmatter class)' },
  },

  // ---- 列表与任务（list-task，5 条）----
  'live-list-line': {
    purpose:
      'Line class for live list item lines; the -d{1..8} depth modifier is a vsidian-specific form (Obsidian expresses indentation through combinations of line classes).',
    states: 'Reveals the unordered marker when the cursor enters its prefix or a selection covers the line. The caret at the end of an empty item still displays a bullet.',
    dom: 'A .cm-line line element inside the live container; combines with the bullet/ordered modifiers.',
    obsidian: { counterpart: '.HyperMD-list-line (the Obsidian list line class family)' },
  },
  'live-list-bullet': {
    purpose:
      'Modifier for unordered list lines: Live draws a ::before bullet in the source marker column, including for empty items. Nesting depth chooses the glyph only: a filled disc at level 1, a hollow circle at level 2, and a filled square from level 3. Reading aligns by list structure and sets disc, circle, and square explicitly.',
    states:
      'Mutually exclusive with .vsidian-list-marker-visible (the pseudo-bullet is suppressed while the source marker is revealed); the depth grading combines with the -d{1..8} line classes.',
    dom: 'Live: a line-level modifier class on list lines, the bullet drawn on ::before; reading: the native li::marker.',
    obsidian: { counterpart: 'No direct counterpart (Obsidian relies on .cm-formatting-list hiding plus native list styles)' },
  },
  'live-list-ordered': {
    purpose: 'Modifier for ordered list lines (the numbering stays visible).',
    dom: 'A line-level modifier class on list lines.',
    obsidian: { counterpart: 'No direct counterpart (same as live-list-bullet)' },
  },
  'live-list-marker-visible': {
    purpose:
      'Suppresses the ::before pseudo-bullet while the unordered list source marker is revealed, avoiding a double bullet.',
    states: 'Added when the cursor enters the marker prefix or a selection covers its line.',
    dom: 'A line-level state modifier class on list lines.',
    obsidian: { counterpart: 'No direct counterpart' },
  },
  'live-task-checkbox': {
    purpose:
      'The live task checkbox (interactive: click / Enter / Space toggles the check and writes it back to Markdown); the checked state has two entry points: the :checked pseudo-class and the .vsidian-task-checked class.',
    states: 'Switches back to the raw source form while the cursor is inside the [ ]/[x] markers (the widget is withdrawn).',
    dom: 'An input widget replacing the task marker range.',
    obsidian: { counterpart: 'Direction of .cm-task-* (Obsidian renders task markers through an HMR widget with no public stable class)' },
  },

  // ---- 表格（table，11 条）----
  'live-table-line': {
    purpose:
      'Line class for live table rows (shared by header/delimiter/data rows); pipes are shown only in the degraded source form or on the active delimiter row.',
    dom: 'A .cm-line line element inside the live container; combines with the header/delimiter modifiers.',
    obsidian: { counterpart: '.HyperMD-table-line (the Obsidian live table line class family)' },
  },
  'live-table-header-line': {
    purpose: 'Modifier for live table header rows.',
    dom: 'A line-level modifier class on table rows.',
    obsidian: { counterpart: 'No direct counterpart (Obsidian covers this through thead styles)' },
  },
  'live-table-delimiter-line': {
    purpose: 'Modifier for live table delimiter rows (the active delimiter row falls back to raw source display).',
    states: 'Switches to the raw source form while the cursor is on the delimiter row.',
    dom: 'A line-level modifier class on table rows.',
    obsidian: { counterpart: 'No direct counterpart' },
  },
  'live-table-cell': {
    purpose:
      'Content span for live table cells (the trimmed range); the GFM splitting semantics are implemented in-house (escaped \\| and | inside inline code do not split).',
    dom: 'A mark decoration span inside table rows; combines with the align modifiers.',
    obsidian: { counterpart: '.cm-table-cell (a direction commonly used by community themes, not an official Obsidian class)' },
  },
  'live-table-pipe': {
    purpose:
      'Span for live table pipes (boundary pipes included); hidden in the grid state, visible in the source state.',
    dom: 'A mark decoration span inside table rows.',
    obsidian: { counterpart: 'No counterpart (Obsidian hides pipes or shows them as-is)' },
  },
  'live-table-prefix': {
    purpose:
      'Container prefix span for grid rows (#296 render-breakage fix): the prefix region of table rows inside quotes/lists (marker hiding range and the bare gap before the first pipe) is wrapped into this mark and excluded from grid placement via CSS display:none — leftover prefix DOM (the empty placeholder intrinsically produced by replace, and bare text nodes) becomes an occupying grid item that wraps cells onto a second row.',
    states:
      'The mark steps aside while the cursor/selection touches the prefix region, so the prefix text becomes visible and editable (it then participates in the inline layout).',
    dom: 'A mark decoration span covering the container prefix range inside a grid row.',
    obsidian: { counterpart: 'No counterpart (Obsidian exposes no public class for prefix handling of tables in containers)' },
  },
  'live-table-align': {
    purpose:
      'Column alignment modifiers declared by the live delimiter row (applied to the trimmed content spans); the actual grid layout is handled by the grid-align classes.',
    dom: 'Span-level modifier classes on table cells.',
    obsidian: { counterpart: 'No counterpart (alignment is handled by the rendered layout)' },
  },
  'live-table-grid-row': {
    purpose:
      'The CSS grid row of safe tables; the active cell keeps the grid in place, and cells still map to their source ranges (not an independent table data model). Since #142 column widths are distributed by content proportion: the line decoration inlines a per-table column width plan (per column minmax(min(floor px, equal share), content-proportion fr); all rows of a table share the same plan) which the grid rules consume, falling back to equal columns by count when the plan is missing. Since #371 the floor is a font-size-aware readability minimum (about three CJK glyphs of content width plus the cell box allowance, measured by the tableMetrics probe and injected, falling back to 48px by default), while the equal share inside min() remains the CSS double guard keeping the summed floors within the container. Snippet overrides of grid-template-columns through class rules still take precedence. #296 render-breakage fix: the generic grid row rule no longer declares padding/box-shadow that flatten quote line classes — table rows inside quotes restore the accent bar and content indent via the .vsidian-quote-line combination (matching plain quote lines); line-level leftovers outside cells (pipes, measurement buffers, prefixes, replace empty placeholders) are all excluded from grid placement.',
    dom: 'The grid row container inside table rows (CSS grid layout).',
    states:
      'Table rows inside quotes/lists stack container line classes on top (accent bar, indent, bullet); the selected-row outline is covered separately by the row-selected rules.',
    obsidian: { counterpart: 'The direction of the Obsidian live table grid (no precisely matching class)' },
  },
  'live-table-grid-cell': {
    purpose:
      'Grid cells of safe tables; the grid is not withdrawn when the cursor enters a cell — typing goes straight into the source range of that cell (reusing CM6 IME, navigation and write-back).',
    dom: 'The cell element inside grid rows.',
    obsidian: { counterpart: 'The direction of the Obsidian live table grid' },
  },
  'live-table-grid-delimiter': {
    purpose: 'Hides the delimiter row in the grid state.',
    states: 'The active delimiter row falls back to raw source.',
    dom: 'The delimiter row element inside grid rows.',
    obsidian: { counterpart: 'The direction of Obsidian table alignment' },
  },
  'live-table-grid-align': {
    purpose:
      'Column alignment in the grid state (since #142 applied to every cell in the column — the space placeholder widgets carry the alignment classes too).',
    dom: 'Cell-level modifier classes on grid cells.',
    obsidian: { counterpart: 'The direction of Obsidian table alignment' },
  },
  'live-table-escaped-pipe': {
    purpose:
      'Hides the backslash before escaped pipes in the grid; changes display only, never the Markdown source.',
    dom: 'A span inside grid cells.',
    obsidian: { counterpart: 'No direct counterpart' },
  },

  // ---- 阅读块级结构（reading-structure，12 条）----
  'reading-block': {
    purpose:
      'Base class for every content block inside the reading container; the anchor attributes hold LF whole-document UTF-16 offsets (isomorphic to the message protocol coordinates) and are relied on by on-demand mounting and task locating.',
    dom: 'A direct child of .vsidian-view-reading; blocks contain real semantic tags rendered by markdown-it.',
    obsidian: { counterpart: 'No counterpart (the Obsidian reading view is a flat tag stream; vsidian wraps blocks in divs with inner tag structure)' },
  },
  'reading-heading': {
    purpose: 'Reading heading blocks; two entry points match (the block class and the inner tag).',
    dom: 'The block container holds a real h{n} element.',
    obsidian: { counterpart: '.markdown-preview-view h{1..6}' },
  },
  'reading-paragraph': {
    purpose: 'Reading paragraph blocks.',
    dom: 'The block container holds a real p element.',
    obsidian: { counterpart: '.markdown-preview-view p' },
  },
  'reading-blockquote': {
    purpose:
      'Reading blockquote blocks. For the 3px accent bar on the left border see var-quote-bar-color (shared with the live quote line).',
    dom: 'The block container holds a real blockquote element.',
    obsidian: { counterpart: '.markdown-preview-view blockquote' },
  },
  'reading-list': {
    purpose: 'Reading list blocks preserve the nested structure as one block. When an empty unordered item takes the immediately following paragraph, its source anchor still starts at the marker line.',
    dom: 'The block container holds a real ul/ol > li nesting.',
    obsidian: { counterpart: '.markdown-preview-view ul / ol / li' },
  },
  'reading-task': {
    purpose:
      'Reading task list items (attached to the semantic li); extended data-task check states ([/], [!] etc.) are not supported.',
    dom: 'An li element inside the list block.',
    obsidian: { counterpart: '.markdown-preview-view .task-list-item' },
  },
  'reading-task-checkbox': {
    purpose: 'Reading task checkboxes (click / keyboard toggles and writes back).',
    dom: 'An input element inside the task li.',
    obsidian: { counterpart: '.markdown-preview-view .task-list-item input[type="checkbox"]' },
  },
  'reading-code-block': {
    purpose:
      'Reading fenced/indented code blocks (content excludes the fence marker text; large fences over 60 lines are split into multiple blocks line by line; for the card shell see reading-code-card in the chrome domain).',
    dom: 'The block container holds a real pre > code.',
    obsidian: { counterpart: '.markdown-preview-view pre' },
  },
  'reading-hr': {
    purpose: 'Reading horizontal rule blocks.',
    dom: 'The block container holds a real hr element.',
    obsidian: { counterpart: '.markdown-preview-view hr' },
  },
  'reading-table': {
    purpose: 'Reading table blocks (rendered by markdown-it, read-only presentation).',
    dom: 'The block container holds a real table element.',
    obsidian: { counterpart: '.markdown-preview-view table' },
  },
  'reading-frontmatter': {
    purpose: 'Reading frontmatter displays a simple table or escaped YAML source. In source view, .tok-* text retains full color and only .vsidian-fm-fence is dimmed. Read-only hover and embedded references share the same markup.',
    dom: 'A pre in the degraded block with spans around fences and YAML tokens.',
    obsidian: { counterpart: '.markdown-preview-view .markdown-frontmatter' },
  },
  'reading-spacer': {
    purpose:
      'Reading viewport placeholders: height reservations for off-screen blocks (not content nodes; the height is a prefix/suffix sum over the block height table). A vsidian-specific structure outside the compatibility promises; its presence in snippets does not affect content block targeting.',
    dom: 'Placeholder divs at the head/tail of the reading container.',
    obsidian: { counterpart: 'No counterpart (Obsidian handles virtualization internally)' },
  },
  'reading-html-block': {
    purpose:
      'The reading-view block-level native HTML block (#567/T02): a top-level html_block token renders as sanitized native semantic DOM (structures Markdown cannot express, such as tables with merged cells). The content keeps native tag semantics — no production markdown block classes are added (e.g. vsidian-reading-heading-1); styles match the actual DOM (the Q4=B stance). A pure <style> block is hidden (Q6A — in-document styles have been loaded from the source since #569/T04, zero footprint in the reading area); a fragment that sanitizes to nothing (script-only, etc.) falls back to an escaped-source pre (.vsidian-html-source-fallback). Blocks join the existing virtualized mount window (mount/unmount per block); since #569 the marker is laid out on every content block root (Markdown blocks also carry data-vsidian-doc-scope — per-block marking is the structural premise of the b2 isolation), and source text cannot forge it, since the sanitize boundary strips source-provided data-vsidian-*.',
    states: 'A pure <style> block (empty inner HTML) is display:none with zero footprint; everything else renders normally.',
    dom: 'A block-level div in the reading container (vsidian-reading-block + vsidian-reading-html, carrying the data-vsidian-src-start/end source anchors); the inside is sanitized native HTML (whitelist first gate + sanitizeReadingDom defense-in-depth second gate).',
    obsidian: { counterpart: 'Native HTML blocks rendered inside .markdown-preview-view (no dedicated container class)' },
  },
  'html-faded-source': {
    purpose:
      'The live-view faded source copy (#743; setting editor.htmlFadedSource, off by default): an invisible HTML fragment — one that renders nothing visible (no non-blank renderable text and no element with an intrinsic shape; text-exempt subtrees and inline-hidden elements do not count; paired containers additionally look at their Markdown pane sources) — shows its source in place as a faded read-only copy: a plain-text code element (the source is written as text, tags are not parsed), in the editor font, indentation preserved, wrapping at the readable line width; the weakening tier is the same opacity 0.55 as the revealed > syntax marker (adapts to light and dark themes with the body foreground). The rendered result itself is unchanged (an empty anchor element stays); once the source is revealed the copy leaves with the widget. The copy is outside the click protection of the render region — clicking it behaves like the edit button (selects the complete source of the fragment and reveals). Off means exactly the previous behavior: invisible fragments leave the whole line blank. Judged by source form: content hidden by class names in CSS is not faded.',
    states:
      'Present when the setting is on and the fragment is invisible (no hover state, no background or border); block-level inside the block host, inline with the text flow inside the inline host; removed with the widget once the source is revealed (cursor entering, or clicking the copy / the edit button).',
    dom: 'Inside the live-view .cm-content: in the block-level host .vsidian-live-html as a child after the content and before the button group; in the inline host .vsidian-live-inline-html as the trailing child after the content span. The element is code.vsidian-html-faded-source.',
    obsidian: { counterpart: 'None (empty anchors in Obsidian Live show no source placeholder)' },
  },
  'reading-inline-html': {
    purpose:
      'Reading-view inline native HTML fragments (#568/T03): a complete fragment is consumed whole by the vsidian_inline_html rule and rendered in place after htmlSanitize sanitization — no wrapper container class (Q4=B: CSS matches the actual DOM and honors selector intent; no extra wrapper disturbs structural selectors like p > span). Span inline colors, br line breaks and other native semantics take effect; surrounding Markdown text, list/blockquote containers, and in-table semantics are preserved; Markdown is not recursively parsed inside a fragment. Malformed fragments (unclosed/orphan close/crossing lines) stay escaped literals; a fragment that sanitizes to nothing falls back to an escaped source span (.vsidian-html-source-fallback, the same class as the block-level degraded state). Find/anchor navigation is unaffected (inline fragments never change the block sequence).',
    states:
      'Normal in-place rendering (no dedicated class); the degraded state span.vsidian-html-source-fallback renders monospaced.',
    dom: 'Native inline elements (span/u/b/a/img/br and so on, sanitized products) inside reading content blocks (paragraphs/headings/lists/blockquotes/table cells); the degraded fallback is a span.',
    obsidian: { counterpart: 'Natively rendered inline HTML inside .markdown-preview-view (no dedicated container class)' },
  },

  // ---- 链接、图片与双链（link-image-wikilink，7 条）----
  'live-link': {
    purpose:
      'Content span for live links (always decorated; when the cursor or selection enters the range of a link, its [ and ](url) source is revealed while other links on the same line stay formatted); the hidden tail corresponds to the direction of .cm-formatting-link / .cm-string.cm-url in Obsidian — vsidian presents it by hiding, with no separate styling class.',
    states: 'The source is revealed while the cursor or selection is inside the link range.',
    dom: 'An inline mark decoration span in live view (indirect decoration: shown as raw source outside the viewport and applied once scrolled into it).',
    obsidian: { counterpart: '.cm-link (the Obsidian link content token)' },
  },
  'reading-link': {
    purpose:
      'Reading links: a semantic <a> rendered by markdown-it (a single click reports the navigation intent through container delegation; no webview-native navigation).',
    dom: 'A real a element inside the reading block.',
    obsidian: { counterpart: '.markdown-preview-view a' },
  },
  'image-slot': {
    purpose:
      'Base class of the image slot: in reading view it is the <img> element itself (Obsidian img tag selectors match naturally); in live view it is a widget container span (the inner img is loaded by the resource manager — a vsidian-specific form). Since #212 images outside links and tables carry the shared button group: the live slot span doubles as vsidian-graphic-frame (the vsidian-image class stays, slot semantics unchanged); reading imgs are wrapped by the same frame span (img is a void element and cannot have children).',
    states:
      'Loading starts only when the slot enters the viewport; leaving the viewport unloads and releases it (src is cleared). Since #212 the button group appears in the loaded state (no buttons while error/loading — the error-state click-to-retry semantics stay), driven by sibling/descendant selectors on data-vsidian-img-state.',
    dom: 'Reading: img.vsidian-image inside the block (since #212 optionally wrapped by span.vsidian-graphic-frame.vsidian-image). Live: an inline widget span.vsidian-image > img (with the frame class added when the button group is attached; the group is a following sibling of the img).',
    obsidian: { counterpart: '.markdown-preview-view img (reading) / .cm-image (live direction; Obsidian has no public stable class)' },
  },
  'image-states': {
    purpose:
      'The three image states: placeholder (alt text) / loaded (confirmed by the load event) / failed (click to retry, with a visible error outline). Failure notices are directly visible (2026-10-05 acceptance rework): the notice text (per failure variant i18n entry) is written into the slot img\'s alt while the src is removed — an img without a valid src renders its alt as text per spec, so the notice sits inside the error capsule and reads without hovering (previously the info lived only in the hover tooltip, and alt-less failure slots collapsed into a few-pixel sliver). The original alt is remembered and restored on recovery (user-written alt is never lost), and "loaded-but-failed with a src" also drops the src to unify on the alt-text form (the broken-image icon form truncates the alt beyond reading).',
    states: 'loading → loaded / error; clicking in the error state retries; in the error state the slot img has no src and alt = the failure notice (the original alt is restored on leaving the error state).',
    dom: 'Element-level state modifier classes on the image slot.',
    obsidian: { counterpart: 'No direct counterpart (Obsidian has no public loading state classes)' },
  },
  'image-failure-variants': {
    purpose:
      'Failure variants (#201): confirmed deletion (positive on-disk missing evidence, "not found") and inaccessibility (SSH disconnect / permission errors) never masquerade as each other — not found gets a faint red background, inaccessible a warning-yellow hint; kept in sync with data-vsidian-img-reason (not-found / inaccessible).',
    states: 'Only applied on top of the error base class; removed when a refresh succeeds (loaded) or the slot is released.',
    dom: 'Element-level failure-reason modifier classes on the image slot.',
    obsidian: { counterpart: 'No counterpart (Obsidian has no deleted/inaccessible distinction classes)' },
  },
  'image-solo-block': {
    purpose:
      'Block container variant for an image standing alone on its line: in live view, when the whole line holds a single image (all remaining text is whitespace, trailing whitespace included), the widget slot switches to block layout; since #212 the reading view carries the same semantics — when the image is the only element child of its paragraph and the surrounding sibling text is all whitespace, the mount hook wraps the frame and a JS check adds this class (the :only-child pseudo-class is not used — it only counts element children, so a "text + image" mixed paragraph would falsely match and force the image onto its own line). Block layout provides a definite width basis for sources without intrinsic dimensions (viewBox-only percentage-width SVGs, the mermaid export form) — such sources collapse to 0×0 under inline-block shrink-to-fit (the img loads successfully, so the failure is silent and shows as a blank line). Sources with intrinsic dimensions are unaffected (they still render at natural width under block layout). Known boundary: such SVGs mixed inline with other content (list prefixes, surrounding text, multiple images on one line) keep the inline form. Companion modifier vsidian-image-sized (effective only on the solo block form, added by the #212 button-alignment fix): once the image finishes loading and still renders narrower than the available line width (parent content width), markImageFrameSized adds it and the frame takes width:fit-content to shrink around the image — the button group (absolute top-right) then hugs the image corner instead of the line edge. Percentage-width SVGs and clamped large images (rendered width = line width) do not get it, so the block fill basis of the former (its collapse-fix semantics) is never fit-content-ed. The comparison denominator is the parent content width, not the current frame width (the latter negates itself after shrinking); no decision before load completes (percentage-width SVGs show a bogus naturalWidth before load — an early hit deadlocks into collapse); offscreen construction defers the first computation to a ResizeObserver once the frame gains layout.',
    states:
      'Live: decided per line at decoration build time (same rule on the tree-driven and loose paths) — the line counts as solo when all text outside the image range is whitespace. Reading: decided by decorateImageChromeBlock when wrapping the frame (only element child plus all-whitespace sibling text). The three state modifier classes still stack on top. sized: attached only on the solo block form (live render callback gates on block+chrome, reading frame wrap on the block class — inline mixed, link-nested and table-grid images do not get it, no button-alignment need) — added when the image has loaded (load listener recomputes, converging after invalidate refetches) and renders narrower than the available line width, removed otherwise; removed immediately on error (the loaded→invalidated→refetch-failed chain restores the full-width error box and its retry target instead of a shrunken remnant); loading state shows no visual difference (the button group only appears in the loaded state).',
    dom: 'Live inline widget span.vsidian-image.vsidian-image-block > img; reading span.vsidian-graphic-frame.vsidian-image.vsidian-image-block > img (both display: block). With sized stacked, the same node also carries .vsidian-image-sized (width: fit-content).',
    obsidian: { counterpart: 'No direct counterpart (Obsidian has no public standalone-image layout class)' },
  },
  'image-resize-handle': {
    purpose:
      'Bottom-right image resize handle (#636). Dragging changes the displayed size and writes back to the source size suffix. It is available only on eligible Live images, not images inside links or table cells or images in Reading. The rounded elbow is 16×16 with a 20×20 hit area and a nwse-resize cursor. The live size readout disappears on release.',
    states:
      'Shown while hovering a loaded image. When dragging, .vsidian-image-resizing gives the frame a 1px --vscode-focusBorder outline; the handle stays visible. The hover state resumes when the drag ends or Esc cancels it. Oversized source values are still constrained by max-width:100%, without rewriting them.',
    dom: 'The handle and readout are frame children alongside .vsidian-graphic-chrome. The image has a small shadow; the old light-band layer and depth variable have been removed.',
    obsidian: { counterpart: 'No direct counterpart (Obsidian gives no drag-to-resize handle for images; sizes are hand-written as source suffixes)' },
  },
  'live-wikilink': {
    purpose:
      'Live wikilink presentation: outside the range it is a display-text widget (replacing the whole [[…]], with the alias class on both the widget wrapper and the source mark); inside the range it becomes the source mark. The split form of Obsidian (link name / alias / formatting brackets) has no split classes here.',
    states: 'The source is revealed while the cursor is inside the wikilink range.',
    dom: 'An inline widget or mark decoration in live view (indirect decoration, shown as raw source outside the viewport; not decorated inside fences, inline code or frontmatter).',
    obsidian: { counterpart: '.cm-hmd-internal-link (the Obsidian live internal link token class family)' },
  },
  'reading-wikilink': {
    purpose:
      'Reading wikilinks: a semantic <a> rendered by the markdown-it wikilink rule (href is the raw target; the alias or link name is displayed; a single click reports the navigation intent).',
    dom: 'A real a element inside the reading block.',
    obsidian: { counterpart: '.markdown-preview-view a.internal-link (the Obsidian reading internal link class)' },
  },
  'link-icon': {
    purpose:
      'Leading link icon (shared by live rendered state and reading text links): a compact 1em×1em icon slot, baseline aligned (vertical-align -0.125em) with 0.25em end margin; inline-block keeps ancestor link underlines off the icon and leaves inline layout and copied text unchanged. Inside are only an <img> (local file/folder icon or host data-URI site icon) or an <svg> (line-art globe fallback in currentColor); the icon node carries no text. Live icons for normal/loose/autolinks replace the opening delimiter and carry data-vsidian-rendered-link-icon="true" (never .vsidian-link or data-vsidian-rendered-link, keeping existing link selectors and click targets unique); wikilink icons sit first inside the vsidian-wikilink span without changing its textContent. Reading anchors carry the icon as their first child span; copy/offset calculations skip runtime-owned icon nodes without affecting source text carrying the same class.',
    states:
      'Hidden via the hidden attribute when link.icons is off or the icon is not yet ready (no layout space, no requests); live hides the icon while the cursor/selection enters the link source state (no decorator emitted), reading always follows the link. While a web site icon is loading, failed, offline or link.webIcons is off, the globe SVG fallback remains; a successful data-URI image replaces it after preloading (remote SVG is only used as an img, never injected into the DOM). In-page anchors, image-only links and dangerous/unsupported protocols get no icon.',
    dom: 'Live: a widget span replacing the opening delimiter (`[` / `<`) or the first child span inside a wikilink widget; reading: the first child span (aria-hidden="true") of a semantic a[href].',
    obsidian: { counterpart: 'No direct counterpart (Obsidian link icons are internal)' },
  },
  'anchor-flash': {
    purpose:
      'Jump target highlight (#163 acceptance feedback): after an anchor jump through a wikilink or plain link (the view.locate channel), the target heading/paragraph is overlaid with a translucent yellow; it disappears on any user interaction (click, scroll, key press, switching away). Live applies a line-level decoration (each line of the target block), reading a block-level class (flashBlock, which survives remounting under virtualization) — the class name is identical across views, and the background color is exposed through the --vsidian-anchor-flash-background variable (a user-overridable CSS interface, see var-anchor-flash-background). Outline clicks do not flash (the target entry keeps its persistent highlight).',
    states:
      'Appears after the jump locates the target and disappears on any user interaction (including switching modes or editing the document) — a transient hint with no persistent state.',
    dom: 'Live: .cm-line line elements (each line of the target block). Reading: the .vsidian-reading-block element.',
    obsidian: { counterpart: 'None (the Obsidian built-in highlight animation has no public class name)' },
  },

  // ---- 公开 CSS 变量（content-variables，11 条）----
  'var-anchor-flash-background': {
    purpose:
      'The translucent yellow background of the jump target highlight (#163 acceptance feedback): a user-overridable CSS interface, referenced by both the live line-level rule and the reading block-level rule (defined once, effective in both views). Defaults to rgba(255, 213, 79, 0.25).',
    dom: 'Defined on #app.',
    obsidian: { counterpart: 'None' },
  },
  'var-heading-color': {
    purpose:
      'The heading level color variable family: referenced by live heading lines, reading heading blocks and outline entries alike (theme-graded coloring defined once, effective everywhere). Defaults to var(--vscode-editor-foreground).',
    dom: 'Defined on #app; the Obsidian aliases --h{1..6}-color take effect through the variable bridge (a vsidian-name override always takes strict precedence).',
    obsidian: { counterpart: '--h1-color ... --h6-color (the Obsidian per-level color variable family)' },
  },
  'var-reading-font-size': {
    purpose:
      'The reading body font size; defaults to var(--vsidian-content-font-size) (follows the VSCode editor font size).',
    dom: 'Defined on the reading content layer; Obsidian alias --font-text-size.',
    obsidian: { counterpart: '--font-text-size' },
  },
  'var-reading-max-width': {
    purpose:
      'The reading block max width (since #175 one of the readable line width pair — a single editor.readableLineWidth setting drives both modes while snippets can override either one separately); defaults to none = full width (the former invisible 760px cap was abolished with the #174 fix).',
    dom: 'Defined on the #app layer (since #175 at the same site as the live variable — the setting value is written inline on the mount root, and a former reading-layer definition would shadow it, hence the move); Obsidian alias --file-line-width.',
    obsidian: { counterpart: '--file-line-width' },
  },
  'var-live-preview-max-width': {
    purpose:
      'The max width of the live content column (added in #175, sharing the setting value with the reading variable; when capped, the whole [line-number column + gap + content column] group is centered and the line-number column moves with it); defaults to none = full width.',
    dom: 'Defined on the #app layer; Obsidian alias --file-line-width (the same alias as the reading variable — Obsidian semantics are one global line width applied to both the editing and reading views).',
    obsidian: { counterpart: '--file-line-width' },
  },
  'var-reading-line-height': {
    purpose: 'The reading body line height; defaults to var(--vsidian-content-line-height).',
    dom: 'Defined on the reading content layer; Obsidian alias --line-height-normal.',
    obsidian: { counterpart: '--line-height-normal' },
  },
  'var-reading-code-background': {
    purpose:
      'The code block background; defaults to var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.12)).',
    dom: 'Defined on the reading code block layer; Obsidian alias --code-background.',
    obsidian: { counterpart: '--code-background' },
  },
  'var-highlight-background': {
    purpose:
      'The highlight background: referenced by the live body span, the reading mark and outline entries alike. Dark theme defaults to rgba(255, 208, 0, 0.35); light theme overrides it with #ffe066 under body.vscode-light (two rounds of visual testing found the theme-variable contrast insufficient, so Obsidian-style fixed fluorescent yellow was adopted with per-theme tuning).',
    dom: 'Defined on #app (light branch under body.vscode-light); Obsidian alias --text-highlight-bg.',
    obsidian: { counterpart: '--text-highlight-bg' },
  },
  'var-quote-bar-color': {
    purpose:
      'The quote accent bar color: referenced by the live quote line (the inset bar of .vsidian-quote-line) and the reading blockquote left border alike. A clearly accent purple: dark theme defaults to #a78bfa, light theme overrides it with #7c3aed under body.vscode-light; the background still uses --vscode-textBlockQuote-background (only the bar changes color — no purple background is added).',
    dom: 'Defined on #app (light branch under body.vscode-light); a vsidian-owned variable with no Obsidian alias.',
    obsidian: { counterpart: 'None (the Obsidian quote bar is handled by theme border styles, with no public variable)' },
  },
  'var-table-background': {
    purpose:
      'Background of the live header cells / the reading table header (th) / the frontmatter card title bar (since #213 data rows are transparent — the row background now uses --vsidian-table-row-background); defaults to rgba(128, 128, 128, 0.05).',
    dom: 'Defined on #app (centrally defined since #132; consumer sites previously carried inline fallbacks); Obsidian alias --table-background.',
    obsidian: { counterpart: '--table-background' },
  },
  'var-callout-color': {
    purpose:
      'The public callout variable family (built in #653/T02, extended to all types in #654/T03, icon and container variables closed out in #657/T06; Obsidian names as the public entry — no vsidian prefix, no alias bridge): --callout-color accepts both standard CSS colors and the RGB triplets common in existing snippets (a split-property dual channel: the built-in standard color paints via the background gradient, the triplet via background-color — mutually exclusive, since no single declaration can accept both shapes; T01 §6.2; **non-background channels accept standard colors only** — the icon currentColor, border color and similar channels degrade to the inherited value when a triplet is substituted). The type table rides zero-specificity :where([data-callout=…]) rules (all 13 canonical types plus 14 aliases registered, aliases sharing their canonical type\'s variable; --callout-important stays a separate variable — the documented aliasDiscrepancy: the help page lists important as a tip alias while the CSS variable surface is separate; unknown types fall back to the note look of --callout-default); defaults come from the Obsidian 1.14.4 stock theme (blue light #086ddd/dark #027aff, cyan #00bfbc/#53dfdd, green #08b94e/#44cf6e, orange #ec7500/#e9973f, red #e93147/#fb464c, purple #7852ee/#a882ff, quote fixed #9e9e9e; radius 4px, border width 0). Container variable consumption (built in #657/T06, migrated in #673/T05): the border trio (color mixed toward transparent by --callout-border-opacity via color-mix) is consumed on all four sides by both the reading container and the **live wrapper container** (as of #673/T05, same rules); **callouts inside list containers** (no wrapper in v1) keep the line-level **left-edge approximation** (an inset box-shadow channel with zero layout shift; zero paint at the default width 0); --callout-blend-mode feeds the reading container\'s mix-blend-mode (darken in light / lighten in dark, the evidenced stock values; blend is not promised on the live side in either shape — editor line compositing is unverified). Icons ride two channels: the default is the CSS mask dispatched per type group by the private variable --_vsidian-callout-icon (anchored to lucide-static 0.462.0, 13 groups registered in the same rules as the type table), while the public --callout-icon accepts a Lucide ID within the bundled locked set (`lucide-flame` or bare `flame`; the Obsidian legacy spellings help-circle / alert-triangle / check-circle-2 / quote-glyph are accepted too) or a **sanitized SVG string** (reusing the htmlSanitize single sanitization surface — scripts/events/external links stripped: a/image/use elements removed, non-#-fragment href attributes removed; no new resource grants, no CSP escape); on success the SVG is injected and an internal class turns the mask off (currentColor follows the type color). Unknown IDs, emptied-after-sanitize values and unparsable shapes **keep the default icon** with a queryable diagnostic (a console.warn with the `[vsidian]` prefix plus the test-hook observation surface) — never a silent fake success. Resolution covers mounting (live widget / reading block), snippet load and hot updates, light/dark theme flips and viewport remounts; the hover/embed/PDF scenarios get wired with T08.',
    dom: 'Defined on #app (light branch overrides every palette type variable and the blend mode; quote does not rotate); type variables match via :where rules on the data-callout attribute (as of #673/T05 the live side matches on the wrapper element with lines inheriting; callouts inside list containers still match on line elements); the custom-icon injected state carries the internal class vsidian-callout-icon-custom (an internal state marker, not public contract).',
    obsidian: { counterpart: '--callout-color and the official Callout variable list (same names take effect directly)' },
  },
  'var-table-row-background': {
    purpose:
      'Background of live table data rows and delimiter rows; defaults to transparent (blending into the editor background, aligned with the reading-side td). Header cell backgrounds are unaffected by this variable (they still use --vsidian-table-background).',
    dom: 'Defined on #app; consumed by the .vsidian-table-line line-level rule (shared by header/delimiter/data rows — the header cell-level background paints on top of it on header rows). Snippets override it by declaring on #app or any descendant — :root/body declarations are cut off by the #app-level definition.',
    obsidian: {
      counterpart:
        'None (Obsidian derives data-row backgrounds from the table-wide --table-background default plus the --table-row-alt-background zebra stripe — no single data-row variable exists, and --table-background is already bridged to --vsidian-table-background)',
    },
  },
  'var-heading-accent': {
    purpose:
      'Formerly the left-edge accent color of in-viewport live headings; removed along with the #55 removal of the left-edge bar and no longer public. This entry is kept as the historical record of the deprecation/removal lifecycle.',
    dom: 'None (the variable is no longer defined or consumed).',
    obsidian: { counterpart: 'None' },
    removed:
      'Removed during the v0.2.x cycle with #55 (2026-09-25); at removal the variable was only used by an internal test snippet, so no user migration was needed.',
  },

  // ---- 不支持与限制（content-limits，11 条）----
  'limit-hashtag': {
    purpose:
      'Tag (#tag) syntax is not implemented: selectors match nothing in snippets (no errors, no effect).',
    dom: 'No tag nodes exist.',
    obsidian: { counterpart: '.cm-hashtag (live) / .tag (reading)' },
  },
  'limit-callout': {
    purpose:
      'Historical limitation (partially lifted as of #653/T02, then closed out slice by slice in #654/T03, #655/T04, #657/T06 and #673/T05): beyond note and unknown-type fallback, the dual-mode presentation of all types and aliases (13 canonical types + 14 aliases + the separate --callout-important variable), rich titles (reusing the existing inline-format/link parsing and sanitization), multi-level nesting plus list/quote container combinations (#653/#654), the fold state machine and arrow (#655), the full registration of the official CSS variables (including the public --callout-icon customization — locked-set Lucide IDs plus sanitized SVG —, --callout-blend-mode, and the border trio consumption; #657), and the live container migration to BlockWrapper (#673/T05: real four-side border/padding for non-list callouts, nested descendant selectors and [data-callout-depth] reachable; **callouts inside list containers keep the line-painted boundary in v1**) are all supported — see the callout / var-callout-color entries. Source conversion and the type menu (T05), live type-menu color previews (T07), and the --callout-icon injection plus wrap-up in hover/embed/PDF scenarios (T08 — icon injection currently covers the main document in both modes, while the default mask channel works everywhere via CSS) were delivered with their slices.',
    dom: 'The real DOM of the supported part is described in the callout entry; undelivered parts have no matching nodes.',
    obsidian: { counterpart: '.callout (partial support)' },
  },
  'limit-task-extended-states': {
    purpose: 'Extended task check states are not supported: only space / x / X.',
    dom: 'The task checkbox has only two entry points: :checked and .vsidian-task-checked.',
    obsidian: { counterpart: '.task-list-item[data-task]' },
  },
  'limit-markdown-embed': {
    purpose:
      'Partial boundary for embeds (![[…]]): a line-owning embed renders as the reference card in the reading view (#222) and mounts the same card in the live view with cursor-driven source reveal (#223) — see reading-embed-card / live-embed-widget. Since #244/#245, line-owning embeds expand recursively inside body cards and hover previews. Since #246, mixed-run lines (other content on the line) and list/blockquote containers upgrade to in-flow cards in the reading view — see reading-embed-mixed. Since #247, mixed-run lines and list/blockquote/task/lazy-continuation containers in the live view mount cards too, with the hidden form replacing only the exact embed range — surrounding text, list markers, task checkboxes, quote prefixes and existing indentation are preserved, see live-embed-widget. Since #248, table cells (header and data cells, with escaped-pipe alias forms decoded per in-cell semantics — the target/inner uses the decoded form while ranges stay on the raw source) upgrade to in-cell cards in both views. Link-label runs keep the raw source/placeholder in both views (a block-level card inside an inline link label would be an invalid presentation); writing into embedded content is not supported. Incomplete wikilink forms are shown as-is; blockquote blocks are already supported.',
    dom: 'Where no embed container applies: table cells and link-label runs in both views render the raw source or placeholder span (.vsidian-embed-slot, plain-text form); embed literals inside code (fenced/indented/inline) and comments are never parsed.',
    obsidian: { counterpart: '.markdown-embed' },
  },
  'limit-strikethrough-live': {
    purpose:
      'Historical limitation (lifted): strikethrough was once undecorated in live view with the raw source shown; supported since #483 (see inline-strikethrough-live). This entry is kept as a migration record and no longer describes current behavior.',
    dom: 'The live view now has the strikethrough span (see inline-strikethrough-live).',
    obsidian: { counterpart: '.cm-strikethrough (live token) / the reading-side del is supported' },
  },
  'limit-quote-span': {
    purpose:
      'No quote-specific syntax spans are emitted. Quote aliases remain line-level .HyperMD-quote; the span-level .cm-quote token class of Obsidian is not promised. Internal shared selection spans are not a quote syntax interface.',
    dom: 'No quote-specific content span; inline formatting and nonempty selections may emit their own shared spans.',
    obsidian: { counterpart: '.cm-quote (span-level token)' },
  },
  'limit-is-unresolved': {
    purpose:
      'Not implemented: the workspace is not queried for display, avoiding indexes/lookups introduced for styling. All wikilinks render in the same color.',
    dom: 'No unresolved modifier class exists.',
    obsidian: { counterpart: '.is-unresolved' },
  },
  'limit-reference-links-live': {
    purpose:
      'Reference-style links/images: fully parsed by markdown-it in reading view (clickable); live view does not parse reference definitions and shows the raw source (Ctrl+click does not navigate) — a cross-view behavior difference.',
    dom: 'No reference-style link decoration exists in live view.',
    obsidian: { counterpart: 'Obsidian parses them in both views' },
  },
  'limit-table-crossview': {
    purpose:
      'markdown-it does not recognize | inside inline code: tables containing this form are split at wrong positions or degraded to paragraphs in reading view; live view splits correctly per the GFM spec (the deviation is recorded under "Known limitations" in docs/perf/2026-09-table-cell-editing.md).',
    dom: 'Reading tables are split by markdown-it.',
    obsidian: { counterpart: 'Obsidian behaves consistently in both views' },
  },
  'limit-virtualization': {
    purpose:
      'Blocks outside the reading viewport do not exist in the DOM: snippets relying on a persistent whole-document DOM (global :nth-child targeting, cross-screen sibling/descendant selectors, scrollbar calculations assuming the full content height) conflict with on-demand mounting. Blocks scrolled back into the viewport remount and inherit document-level styles.',
    dom: 'Off-screen areas are held by spacers (see reading-spacer).',
    obsidian: { counterpart: 'Obsidian handles virtualization internally' },
  },
  'limit-find-hit-mask': {
    purpose:
      'The replace decoration of the current match takes precedence over find highlights: when a hit falls inside a folded hidden marker (such as link syntax markers), the find highlight is not visible; match counting and stepping are unaffected (computed over the whole-document text model).',
    dom: 'The find highlight decoration layer and the syntax decoration layer stack.',
    obsidian: { counterpart: '—' },
  },

  // ==== 界面域（chrome，55 条；#180 全量）====
  // 术语锚点：公式 = math、图表 = diagram、大纲 = outline、
  // frontmatter 表格卡片 = frontmatter table card、属性 = property、
  // 修改按钮 = Edit button、添加属性 = Add property（均与 locales/en.ts
  // 对应界面词条同源）；降级 = falls back / degrades、成型 = well-formed、
  // 写回 = writes back。

  // ---- 公式（math，5 条；#59）----
  'live-math': {
    purpose:
      'Stable container for rendered math: the widget wrapper in Live Preview and the outer span/p in Reading View (containing the KaTeX .katex structure). Live Preview uses the editor foreground by default; inline math inside bold, italic, or highlighted text inherits its surrounding color. Reading View math inherits its surrounding color. Obsidian splits the .cm-math-begin/end delimiter classes; Vsidian replaces the range as a whole and has no split classes.',
    states: 'In live view the source is revealed while the cursor is inside the math range (see live-math-source).',
    dom: 'Live: an inline replacement widget; reading: an inline span or a block-level p.katex-block (the KaTeX HTML is produced by KaTeX).',
    obsidian: { counterpart: '.cm-math (the Obsidian live math token)' },
  },
  'live-math-block': {
    purpose:
      'The rendered-state variant of block math ($$…$$ / \\begin{align} etc.): its own block, centered, horizontally scrollable. Emitted on both sides — the live widget and the reading p.katex-block (attached alongside .vsidian-math).',
    dom: 'Live: a block-level replacement widget; reading: p.katex-block (vsidian-math and this class are attached together).',
    obsidian: { counterpart: 'The direction of .HyperMD-math (block math lines)' },
  },
  'live-math-source': {
    purpose: 'The source-revealing mark shown while the cursor is inside the math range (monospace coloring + a light background).',
    states: 'While the cursor is inside the math range.',
    dom: 'A live mark decoration.',
    obsidian: { counterpart: 'The editing-state direction of .cm-hmd-math-begin' },
  },
  'reading-math-block': {
    purpose:
      'The reading math block (rendered by markdown-it-katex; rendered on mount, released on unmount, height filled back in by a ResizeObserver); the math container inside the block is p.katex-block (vsidian-math / -math-block attached on top of it).',
    dom: 'Inside the reading block container, a <p class="katex-block"> wrapping .katex-display.',
    obsidian: { counterpart: '.markdown-preview-view .math-block' },
  },
  'math-error': {
    purpose:
      'The raw-source fallback span for math that fails to parse: error color + light red background + monospace font, with the original text fully readable (shared by both views; the title attribute carries the original text for hover checking).',
    dom: 'Live: a replacement widget span; reading: a span (inline) / p.katex-block>code (block).',
    obsidian: { counterpart: 'The direction of .math-error / .katex-error' },
  },

  // ---- 图表渲染（diagram，4 条；#60）----
  'mermaid-container': {
    purpose:
      'The rendering container of a mermaid fence (shared by the live widget inner layer and the reading fence container; carries the data-vsidian-mermaid-code source and the data-vsidian-mermaid-state state loading/rendered/error).',
    dom: 'Live: the inner layer of the vsidian-graphic-frame widget; reading: inside the vsidian-reading-mermaid block. The rendering container holds the mermaid SVG (in the rendered state).',
    obsidian: { counterpart: '.mermaid (the diagram container of the Obsidian reading rendering)' },
  },
  'mermaid-svg': {
    purpose:
      'The SVG produced by mermaid itself (width constrained by the container, height scaled proportionally). Nodes inside the SVG are private DOM of the third-party renderer and are not promised stable (see limit-mermaid-internals).',
    dom: 'An SVG inside the rendering container.',
    obsidian: { counterpart: '.mermaid svg' },
  },
  'reading-mermaid-block': {
    purpose:
      'The block element class for a reading mermaid fence rendered as one whole block (exempt from the 60-line large-fence splitting; rendered on mount, released with the block on unmount); the .vsidian-mermaid rendering container lives inside the block.',
    dom: 'A reading block-level container.',
    obsidian: { counterpart: 'The direction of .markdown-preview-view .mermaid' },
  },
  'mermaid-error': {
    purpose:
      'The fallback state for mermaid syntax/render failures: the error message and the source stay readable, and the fence remains editable when the cursor enters (shared by both views).',
    dom: 'The message and source areas inside the error container.',
    obsidian: { counterpart: 'The direction of the .mermaid error' },
  },

  // ---- 图形化按钮与弹窗（graphic-interact，2 条；#111）----
  'graphic-chrome': {
    purpose:
      "The graphic code block wrapper and its top-right button group: edit opens source editing (Live only), and popup opens the diagram preview. Block-level native HTML in Live reuses the button family (edit only, with its own positioning host, .vsidian-live-html). Images reuse the controls and interactions (#212): edit and popup in Live, popup only in Reading. Images inside links or table cells do not get a button group. Image buttons share an opaque rounded shadowed plate, with a separate face only on hover; graphic blocks and block-level HTML retain separate button faces. Hover uses the existing theme color over the editor background, so translucent theme colors do not let the image bleed through.",
    states:
      'Successful rendering enables the controls. They are hidden by default and shown on frame hover or keyboard focus. Pinned controls on images and graphic blocks use 86% opacity, returning to full opacity on button hover, keyboard focus or in high contrast mode. For images, the loaded state is selected through data-vsidian-img-state using sibling or child selectors. The frame preserves inline and standalone image layout.',
    dom: 'Live: the frame around the fence widget; Reading: the frame around the mermaid/graphic container. Image form: the Live slot span doubles as the frame; Reading images are wrapped by an inline frame span. The group is positioned absolutely inside the frame. When the top scrolls out of view, translate keeps the same controls near the viewport top, clear of the resize handle and following text. When space is tight, a compact group sits outside the image.',
    obsidian: { counterpart: 'None (Obsidian diagram blocks have no public button-group structure)' },
  },
  'diagram-popup': {
    purpose:
      'The fullscreen overlay of the diagram popup (#111): backdrop + stage (the diagram body being zoomed/panned) + toolbar (zoom/reset/refresh/export/close); the error state keeps close and refresh; note is the notice bar shown when the environment does not support PNG rasterization. Attached to document.body and present only while the popup is open. Since #212 the image popup (view/zoom/pan/refresh/save a copy of the original image) reuses the same class family and overlay skeleton: the content is an <img> (transform-based zoom), -export-image is the image-side export button (disabled for remote images with a hover hint on a wrapper span), a mutually exclusive singleton with the diagram popup.',
    states: 'Present while opened via the popup button; dismissed by Esc, clicking the empty area or the close button.',
    dom: 'A direct child of body — the overlay (backdrop/stage/toolbar areas).',
    obsidian: { counterpart: 'None (Obsidian opens diagrams in a new tab)' },
  },

  // ---- 大纲面板（outline，19 条；#54/#65–#70；Obsidian 大纲为应用级 DOM，
  // 全系本项目自有）----
  'outline-item': {
    purpose:
      'An outline entry (the level class doubles as the indentation and level-color entry); entries are pinned to regular weight 400 and do not inherit heading-level bolding; the level colors reference the same --vsidian-heading-color-{1..6} as body headings (one source across the three sides, see var-heading-color).',
    dom: 'The entry container of the outline panel in the right sidebar.',
    obsidian: { counterpart: 'None (the Obsidian outline is app-level DOM)' },
  },
  'outline-inline-marks': {
    purpose:
      'Inline mark passthrough for outline entries (a second class-name entry on the semantic strong/em/code/del/mark elements): weight/italic/monospace/strikethrough/highlight background are triggered only by explicit markers; wikilinks/links are plain text (no a, not clickable).',
    dom: 'Semantic inline elements inside outline entries.',
    obsidian: { counterpart: 'None (the Obsidian-side outline plugin DOM is private)' },
  },
  'outline-guide': {
    purpose:
      'Level-alignment guide lines (absolutely positioned vertical lines inside entries; left aligns with the center of the ancestor chevron — a visual alignment aid for nesting levels).',
    dom: 'An absolutely positioned span inside entries with nesting levels.',
    obsidian: { counterpart: 'None' },
  },
  'outline-located': {
    purpose:
      "The persistent highlight bar of the current section's entry (semi-transparent background; the class toggle is the only source of the two-state difference); applied to the visible representative (the first visible ancestor when the target is hidden by collapse).",
    states: 'Follows the cursor position.',
    dom: 'The outline entry container.',
    obsidian: { counterpart: 'None' },
  },
  'outline-slider': {
    purpose:
      'The collapse slider row (its only show/hide switch is the outline-active class on the sidebar container; ::before draws the through line; the six-button role=group group is keyboard accessible).',
    dom: 'Between the sidebar top bar and the entry list.',
    obsidian: { counterpart: 'None' },
  },
  'outline-slider-dot': {
    purpose:
      'The six-step collapse dots: idle beads are hollow (transparent fill + outlined ring) and the current bead is solid — the active class rule is the only source of the two-state difference; since #99 the beads along the way to the current step (filled) are solid in the same state; the solid color follows --vscode-button-background.',
    dom: 'Buttons inside the slider row.',
    obsidian: { counterpart: 'None' },
  },
  'outline-chevron': {
    purpose:
      'The collapse chevron button (entries with children) / an equal-width placeholder for childless entries (keeping text left edges aligned); the stroke width is not written on SVG attributes; clicking the arrow collapses/expands while clicking the text still jumps.',
    dom: 'Button/placeholder elements inside entries.',
    obsidian: { counterpart: 'None' },
  },
  'outline-collapsed': {
    purpose:
      'A parent entry in the collapsed state (the arrow rotated -90° to point right is the only source of the two-state difference).',
    states: 'Collapsed state.',
    dom: 'The entry container.',
    obsidian: { counterpart: 'None' },
  },
  'outline-hidden': {
    purpose:
      'Entries hidden by collapse (display:none; the class toggle is the only show/hide switch; the DOM is kept to preserve index order); since #68 search filtering hides entries with the same class.',
    states: 'Hidden by collapse or filtered out by search.',
    dom: 'The entry container.',
    obsidian: { counterpart: 'None' },
  },
  'outline-toolbar': {
    purpose:
      'The outline toolbar row (jump to end, reset, search box; the outline-active class is the only show/hide switch).',
    dom: 'Between the sidebar top bar and the slider row.',
    obsidian: { counterpart: 'None (the Quiet Outline function bar is plugin-private DOM)' },
  },
  'outline-toolbar-buttons': {
    purpose:
      'The toolbar icon buttons (jump to the end of the note / the three-in-one reset — clearing the search, resetting the level and clearing manual collapse), sharing the shape of the sidebar top bar buttons (the base form is carried by the .vsidian-outline-toolbar button structural selector; this class name is the behavior anchor and snippet entry).',
    dom: 'Buttons inside the toolbar.',
    obsidian: { counterpart: 'None' },
  },
  'outline-search': {
    purpose:
      'The heading search input (flex-fills the remaining width; colors come from the --vscode-input-* variable family).',
    dom: 'The input inside the toolbar.',
    obsidian: { counterpart: 'None' },
  },
  'outline-search-hit': {
    purpose:
      'Search hit fragment highlights (wrapping only the matched substring; the background follows --vscode-editor-findMatchHighlightBackground, the same visual language family as body find hits); split at the text layer, orthogonal to the semantic elements.',
    states: 'On entries with hits.',
    dom: 'A mark element inside the entry.',
    obsidian: { counterpart: 'None' },
  },
  'outline-nomatch': {
    purpose: 'The no-match placeholder (readable feedback when a query has zero hits).',
    states: 'The search has zero hits.',
    dom: 'At the end of the entry list.',
    obsidian: { counterpart: 'None' },
  },
  'outline-menu': {
    purpose:
      "The context-menu overlay (absolutely positioned inside the sidebar; menu items are keyboard-accessible buttons; the submenu's only show/hide switch is the parent item host's :hover/:focus-within; danger marks delete in red; colors follow the --vscode-menu-* variable family). Since #183 it is assembled through the unified menu kernel (descriptor-driven, class names unchanged); the shared state classes vsidian-menu-open (the parent-item click fallback that pins the submenu open) and vsidian-menu-flip (the submenu flips left at assembly time when the right edge would clip) layer on top of the existing submenu classes.",
    states: 'Summoned by right-click.',
    dom: 'An overlay inside the sidebar.',
    obsidian: { counterpart: 'None (the VSCode native context menu lives at the host level)' },
  },
  'outline-rename-input': {
    purpose:
      'The rename inline-editing input (the entry content area is replaced by an input; the text being edited includes inline markers); the three VSCode input variables (foreground/background/border).',
    states: 'Rename state.',
    dom: 'An input inside the entry.',
    obsidian: { counterpart: 'None' },
  },
  'outline-dragging': {
    purpose:
      'The source entry being dragged (whole-element translucent weakening; the class toggle is the only source of the two-state difference).',
    states: 'While being dragged.',
    dom: 'The entry container.',
    obsidian: { counterpart: 'None' },
  },
  'outline-drop-edge': {
    purpose:
      "The insertion lines on the drop target's top/bottom edges (inset box-shadow takes no layout space and does not conflict with the located background; the color follows --vscode-focusBorder).",
    states: 'While a drag hovers over the target.',
    dom: 'The target entry container.',
    obsidian: { counterpart: 'None' },
  },
  'outline-drop-inside': {
    purpose:
      'The drop-target wrapping highlight (an outline inset by one ring + a semi-transparent background, same variable family as located — the visual distinction for "drop inside to become a child heading").',
    states: 'While a drag hovers over the middle of the target.',
    dom: 'The target entry container.',
    obsidian: { counterpart: 'None' },
  },

  // ---- 代码块卡片（code-card，10 条；#78–#84）----
  'live-code-card-line': {
    purpose:
      'Card lines carry the background on live source lines, including fence lines, and reading code-line spans. Live code ranges also carry .vsidian-code-selection: with drawSelection enabled, the text layer paints focused or inactive selection colors above opaque code backgrounds. With multicursor disabled, native selection rendering remains in use.',
    states: 'Card lines persist; .vsidian-code-selection is emitted only where nonempty live selections intersect fenced code, including multiple ranges. Text-layer painting is gated by .cm-editor:has(.cm-selectionLayer).',
    dom: 'Live: .cm-line elements in card-enabled fences, with span.vsidian-code-selection around selected code text; reading: span.vsidian-reading-code-line inside code.',
    obsidian: {
      counterpart:
        '.HyperMD-codeblock (the line family; the content-domain alias is attached to .vsidian-code-line, and the card line class is a vsidian-specific extension)',
    },
  },
  'live-code-card-edge': {
    purpose:
      'Corner rounding modifiers for the first/last card lines (the bottom corners where no header covers them; the top corners are carried by the header band). Emitted on the live side only; reading card corners are carried by .vsidian-reading-code-card.',
    dom: "The card's first/last line elements.",
    obsidian: { counterpart: 'No counterpart (corners are handled by the Obsidian native code block styles)' },
  },
  'live-code-card-header': {
    purpose:
      'The card language label and right-hand buttons, with a 1px divider in the regular header. Expanded reading continuations show right-hand buttons on hover, focus, or copy feedback without adding a title row.',
    dom: "Inside the live block widget's mount layer, or the reading block's first child. In expanded continuations, buttons sit beside the code; on the final chunk they form a row when room allows and wrap otherwise.",
    obsidian: { counterpart: '.code-styler-header-container (the Code Styler plugin direction)' },
  },
  'live-code-card-header-parts': {
    purpose:
      'The card language label (capitalized display name) / the button container / the language badge (the #83 colored-glyph badge, mounted inside the label).',
    dom: 'Inside the header band.',
    obsidian: { counterpart: 'The direction of .code-styler-header-title' },
  },
  'live-code-card-copy': {
    purpose: 'The copy button (through the host clipboard API); -done is the ✓ feedback state for about 1.2s after the click.',
    states: '-done lasts about 1.2s after copying; the button is not emitted in the collapsed state.',
    dom: 'The header button area.',
    obsidian: { counterpart: 'button.copy-code-button (the Obsidian native copy button)' },
  },
  'live-code-card-fold': {
    purpose:
      'The fold chevron; -collapsed is the collapsed state (rotated); folding is a view state and never writes to the source file (the reading-side collapse additionally has the block-level vsidian-code-card-folded modifier, see reading-code-card).',
    states: 'Collapse/expand.',
    dom: 'The header button area.',
    obsidian: { counterpart: '.code-styler-header-container::after (the fold arrow direction)' },
  },
  'live-code-card-wrap': {
    purpose:
      'Toggles word wrap for all code blocks in reading view (#191). When on, code uses pre-wrap. When off, code scrolls horizontally while the card header stays put. The icon uses the same color in both states; the active toolbar background marks wrapping as on. Live Preview always wraps and has no toggle. This view state is not persisted and has no setting.',
    states: 'On (default, aria-pressed="true") or off (-off). The tooltip describes the next action. Like the copy button, it appears on card hover or keyboard focus and is omitted on collapsed cards.',
    dom: 'The leftmost slot in the regular header ([wrap] [copy] [fold]); in the right-hand controls on a reading continuation.',
    obsidian: { counterpart: 'No counterpart (Obsidian code blocks have no per-block wrap toggle)' },
  },
  'live-code-card-linenumber': {
    purpose:
      'In-card line numbers (each block starts at 1, fence lines take no number; numbering continues across the split chunks of a large fence); a line-start widget in live view; coexists with the document line-number gutter (source file line numbers) as two separate columns that do not overlap. Reading view stopped emitting in-card line numbers in 2026-10 (user product decision, unified with the reference-content precedent); since then this selector only matches live preview.',
    dom: "At the start of the card's code lines (a live widget).",
    obsidian: { counterpart: '.code-styler-line-number (direction)' },
  },
  'tok-tokens': {
    purpose:
      'Syntax highlight token spans; both views share stable class names and light/dark palettes. INI sections/keys/values use the existing tok-meta/tok-propertyName/tok-string palette through a mode-specific token adapter; diff additions/deletions use tok-inserted/tok-deleted, with light/dark colors. Existing function tags add tok-function without removing variable/property classes (shared token colors, not per-language semantic highlighting or Obsidian theme variables); the Prism original names .token-* are not provided (see limit-prism-tokens).',
    states: 'With syntax highlighting on, md / markdown fences add tok-md-heading-1 through -6, tok-md-strong / tok-md-emphasis / tok-md-strike / tok-md-inline-code / tok-md-highlight / tok-md-link / tok-md-list / tok-md-rule. Original delimiters stay visible and are not turned into controls. Theme variables and later single-class rules can override the defaults.',
    dom: 'Token spans inside code content (a live mark decoration / reading in-card line spans).',
    obsidian: { counterpart: '.token-* (the Prism vocabulary direction) / the .cm-* token family' },
  },
  'reading-code-card': {
    purpose:
      'The reading code card shell, with a continuous border and background across chunks of the same fence. The language-x class stays on code for routing, span.vsidian-reading-code-line carries tokens, and collapsing hides the pre while retaining the header.',
    dom: 'The reading code block shell (discarded with the DOM when the block unmounts; rebuilt idempotently from the source snapshot on remount).',
    obsidian: { counterpart: '.markdown-preview-view pre (the original mapping is kept in the content domain)' },
  },
  'var-code-card-background': {
    purpose:
      'The code block card background (shared by the header band and the code area; the reading card uses the same source); defaults to var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.12)).',
    dom: 'Defined on #app.',
    obsidian: {
      counterpart:
        '--code-background (semantic correspondence; the alias bridge for the content code block variable is promised only to var-reading-code-background)',
    },
  },

  // ---- frontmatter 表格卡片（frontmatter，5 条；#140 Popover 改版）----
  'live-fm-card-line': {
    purpose:
      'Line-level class of the read-only frontmatter table card: when a legal simple header block (scalars + string arrays) is well-formed, it covers every line of the header block (including the opening/closing fence lines and stray lines) and carries the left/right border lines (the row area stays transparent — the contrasting boundary feel comes from the card border and the slightly brighter header strip); the opening/closing fence lines add horizontal rules and corner rounding, assembling a full bordered rounded card. When collapsed, the key-value/item/stray lines together with the closing line are hidden as a whole, and the first line instead carries the -folded modifier to double as the card bottom edge (adding the bottom border and four-corner rounding). Card lines also carry vsidian-frontmatter-line (the alias bridge promises at the direct level that .cm-hmd-frontmatter keeps matching in the well-formed shape; the line class itself no longer dims its contents). Complex types / parse failures degrade the whole card back to the frontmatter-line raw-source shape (see limit-fm-complex-types).',
    states:
      'Persistent card (independent of cursor position — the well-formed state never exposes the raw source, and a cursor entering the header area is guided to just after the closing line); cells are not click-to-edit — editing is funneled into the Popover opened by the header bar Edit button; folding is a view state (zero write-back, not persisted across sessions — a reopened document starts expanded, the same semantics as the code card fold).',
    dom: 'A .cm-line line element in the live view (header block lines).',
    obsidian: { counterpart: '.metadata-container (the Obsidian properties panel direction; the table card shape is vsidian-specific)' },
  },
  'live-fm-row': {
    purpose:
      'Key-value rows of the read-only table card (a two-column grid: key column / value column): no cell borders and no row separators (the row area stays transparent — the contrasting boundary feel comes from the card border and the slightly brighter header strip); the row-level grid spans the full content area (**no width cap** — capping it would misalign the row-level borders with the header row and leave a hole on the right); array host rows carry the list-row modifier (the key type icon takes the list shape ≡) and array item rows carry the item-row modifier (the key column is a dimmed `- ` marker placeholder). The reading side renders the same table rows under the same names (inside the .vsidian-fm-table container, full-width and transparent under the same convention).',
    dom: 'Live: .cm-line line elements (grid rows); reading: divs inside .vsidian-fm-table.',
    obsidian: { counterpart: '.metadata-property (the Obsidian property row direction; the DOM structure differs)' },
  },
  'live-fm-cell': {
    purpose:
      'Cell marks: keys and values (array item text included) map to cells over their source ranges with read-only coloring (cells are not click-to-edit); the key column uses a regular font weight + muted gray (opacity 0.7 — in the reference mock the key is lighter and the value darker) + a leading type icon (::before: scalar T, list shape ≡ for array host rows); sep (the colon and structural spaces) and comment (inline comments) are hidden in the paint layer (display:none, occupying no cell slot); item-mark is a dimmed placeholder in the key column; standalone comment lines are dimmed as a whole line inside the card.',
    dom: 'Live: cell mark spans (source ranges); reading: spans (item-mark/sep/comment are live-only hiding classes).',
    obsidian: { counterpart: '.metadata-property-key / -value (direction)' },
  },
  'live-fm-header': {
    purpose: 'The header replaces the opening fence with a list icon, Properties title, and fold chevron. In expanded Live view, Delete sits left of the pencil: the first click shows a danger-colored confirmation for 2.5 seconds and the second removes the block. The pencil opens the YAML source editor; the rest of the header toggles folding. Reading uses the same layout and exposes folding only.',
    states: 'The header exists in both views. Edit and Delete are emitted only in expanded Live view. Armed Delete carries .vsidian-fm-delete-armed, and the chevron rotates -90 degrees when collapsed.',
    dom: 'Live: the content of the replace widget on the opening fence line; reading: the first child of .vsidian-fm-table.',
    obsidian: { counterpart: '.metadata-container heading (direction)' },
  },
  'live-fm-popover': {
    purpose: 'The Live YAML source editor is fixed beside the Edit button and retains the 10px corners and shadow. The source area grows to fit the lines and has a bottom drag handle. Cancel/Save, validation errors, and external changes stay in the card. The old .vsidian-fm-pop-rows, .vsidian-fm-pop-input and .vsidian-fm-pop-add classes alias the source area, editor, and Save button; the editor keeps its .vsidian-fm-pop-input:focus-within and .vsidian-fm-pop-input.vsidian-fm-pop-invalid styles.',
    states: 'Mounted while open. With unsaved changes, Esc, an outside click, or a second click on Edit opens the confirmation inside the card. Validation errors and external changes keep the draft; explicit discard, a successful save, or removal of frontmatter closes the card.',
    dom: 'Attached directly to document.body (outside #app, so the rules carry no #app prefix).',
    obsidian: { counterpart: '.metadata-property-editor (the Obsidian property editor overlay direction)' },
  },

  'live-fm-popover-form': {
    purpose: 'Introduced in #140, these seven selectors matched the structured form in the Live Properties popover from v0.5.0 through v1.15.2: separate rows for keys, values, and list items, with inline delete and add-item controls.',
    states: 'The first release after v1.15.2 that includes #757 stops emitting these classes. A single YAML source editor has no real counterpart for form rows or field buttons. The user approved an explicit exception that skips the usual two-minor-release and 30-day compatibility period.',
    dom: 'The source area .vsidian-fm-pop-source also carries .vsidian-fm-pop-rows. Its CodeMirror 6 .cm-editor carries .vsidian-fm-pop-input and adds .vsidian-fm-pop-invalid on validation failure. The .vsidian-fm-pop-footer remains; .vsidian-fm-pop-save also carries .vsidian-fm-pop-add. Edit YAML to add or remove individual properties; use the header button .vsidian-fm-delete (armed: .vsidian-fm-delete-armed) to remove the entire frontmatter block.',
    obsidian: { counterpart: '.metadata-property-editor (the Obsidian property editor overlay direction)' },
  },

  'live-fm-fold': {
    purpose:
      'The fold chevron (the same interaction as the code card fold: a top-right fold button + the whole header bar as the hotspot): clicking collapses/expands the key-value row area — on the live side the block is hidden as a whole (the header line doubles as the card bottom edge), on the reading side the table row area is hidden as a whole (the table shell keeps its border and rounding). Folding is a view state: it never writes the source file and is not persisted across sessions (a reopened document starts expanded); live and reading each hold their own fold state, not shared (the same convention as the code card).',
    states: 'Collapsed/expanded (chevron rotated); while collapsed live does not emit Edit or Delete and reading rows are display:none.',
    dom: 'The rightmost slot of the header button area (to the right of the Edit button).',
    obsidian: { counterpart: 'The .metadata-container header collapse direction (the Obsidian properties panel is collapsible)' },
  },
  'live-fm-degraded-hint': {
    purpose:
      'The degraded-source frontmatter hint (#424): one line of small, dimmed text (descriptionForeground, 11px) above the opening `---` fence line, explaining that the header is shown as source because it contains complex YAML (nested mappings, flow maps, and other forms unsupported by the first version) — resolving the "why did this not become a table card" confusion (the #421 trigger chain). Hard constraints of a pure decoration (user visual spec): a block widget anchored at the document start, zero-width and not part of the text model (zero coordinate impact, no cursor stop, never part of a selection); no interactive elements so it cannot take focus; pointer-events:none so the mouse passes through; shares the same container and padding as .cm-line, so it is naturally left-aligned with the `---` fence. The text (frontmatter.degradedHint) is refreshed in place via the localeOnDemand scan. Not emitted for the well-formed card state or documents without frontmatter.',
    states: 'Persistent in the degraded-source state (not emitted when well-formed or with no header); does not vary with cursor position.',
    dom: 'Live: the block-widget content above the opening fence line (a sibling of .cm-line under cm-content).',
    obsidian: { counterpart: 'Obsidian only directs users to source mode for complex types and offers no such hint (this entry is a superset)' },
  },
  // ---- 限制说明（chrome-limits，4 条）----
  'limit-fm-complex-types': {
    purpose: 'The read-only table supports scalars (strings, numbers, booleans, dates as strings) and string arrays (block or flow). A valid complex mapping can be saved in the YAML editor and is then shown as highlighted source, like invalid YAML (Live .vsidian-frontmatter-line; Reading .vsidian-reading-frontmatter-text). Returning to a simple form restores the table. Saving rejects non-map roots, invalid syntax, standalone fences, and oversized headers.',
    dom: 'The degraded lines/block (within the frontmatter boundaries).',
    obsidian: { counterpart: 'The Obsidian properties panel shows complex types as source / restricted editing' },
  },
  'limit-prism-tokens': {
    purpose:
      'Syntax highlighting is provided through the stable tok-* vocabulary (see tok-tokens); the Prism original names and the .HyperMD-codeblock-* subclasses are not provided, and snippets targeting them by their original names match nothing.',
    dom: 'Token spans use the tok-* class names.',
    obsidian: { counterpart: '.token-* / .HyperMD-codeblock-*' },
  },
  'limit-katex-internals': {
    purpose:
      'A compatibility boundary of internal rendering structures: the internal DOM produced by KaTeX (glyph spans, the MathML layer, etc.) changes with upstream versions and is not promised as a stable interface — only the stable container shells (.vsidian-math / .vsidian-math-block / .katex-block) are public; snippet coloring that depends on internal classes may stop working after upgrades.',
    dom: 'The KaTeX HTML sits inside the stable containers.',
    obsidian: { counterpart: 'Obsidian likewise does not promise KaTeX internal structures' },
  },
  'limit-mermaid-internals': {
    purpose:
      'A compatibility boundary of internal rendering structures: the internal node classes of the SVG produced by Mermaid change with upstream versions and themes and are not promised as a stable interface — only the container-level entries (.vsidian-mermaid and its svg descendants) are public; the SVG inside the popup shares the same source and boundary. To restyle the inside of a diagram, use mermaid theme configuration instead of snippet selectors.',
    dom: 'The mermaid SVG sits inside the stable container.',
    obsidian: { counterpart: 'Obsidian likewise does not promise mermaid internal structures' },
  },

  // ---- 工具栏与横幅（toolbar-banner，6 条；#4/#5，本项目自有 UI）----
  'suspend-banner': {
    purpose:
      'The write-back conflict suspension banner (vsidian-specific UI): a top-of-view notice while paused + a resume button.',
    states: 'While a write-back conflict has paused writing back.',
    dom: 'A banner at the top of #app.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'toolbar': {
    purpose:
      'The top toolbar of the main editing area: the settings gear (.vsidian-settings-toggle), the quick-action toggle (.vsidian-quick-toggle), the refresh-embedded-resources button (.vsidian-refresh-toggle, the fifth button since #208 with its own entry), the dual-state view toggle (.vsidian-view-toggle, the fourth button since #141 with its own entry) and the sidebar toggle (.vsidian-sidebar-toggle) — since #38 the three-state switch (including source mode) lives in the host editor title bar commands, not on this toolbar (see the mode-toggle removal record).',
    dom: 'The toolbar at the top of #app.',
    obsidian: { counterpart: 'No counterpart' },
  },
  'view-toggle': {
    purpose:
      'The dual-state view toggle button (#141): one of the entries for switching between live↔reading (the in-webview entry besides the host title bar three-state command and Ctrl+Q). The icons show the current mode: a book (currently reading) / a pen (currently live) — both icons stay in the DOM permanently, and their show/hide has a single source: the body mode class rules (see the mode-body entry) — when styles fail, both icons show at once, which paint assertions can expose.',
    states:
      'The button itself is persistent in both modes; a click posts a view.switch.request outbound (not applied locally), and the button state is driven by the view.mode.set flowed back from the host — the aria/tooltip names the target action and re-words as the mode changes.',
    dom:
      'A button inside the top .vsidian-toolbar, immediately to the left of the sidebar toggle; since #158 it forms the right-end group with the sidebar toggle, and since #208 the refresh button joins the group and takes over the margin-left:auto push rule (this button no longer holds it — see the toolbar-refresh entry for the handover record); a flexible gap remains toward the left group (settings, quick actions); an inline SVG with two paths (book/edit subclasses).',
    obsidian: { counterpart: 'No counterpart' },
  },
  'toolbar-refresh': {
    purpose:
      'The refresh-embedded-resources button (#208): the manual refresh entry — a click posts a refresh.request outbound; the host drops the image resolution cache, bumps the resource generation and replies with the invalidation notice, after which the webview remounts every active image slot for re-resolution (reloading with the new-generation URI) and resets the Mermaid lazy-load failure terminal state. Refreshing never touches the document content/undo stack/view state (cursor, scroll and mode stay as they were), and the keybinding entry shares the same send implementation.',
    states:
      'Persistent in both modes; before readiness (before init) a click is a no-op. The #158 push rule (margin-left:auto) moved from view-toggle to this button in #208 — head of the right-end group (refresh + dual-state toggle + sidebar toggle, adjacent), with a flexible gap toward the left group.',
    dom:
      'A button inside the top .vsidian-toolbar, immediately to the left of the dual-state view toggle; an inline SVG circular arrow (lucide refresh-cw motif, four paths, constant stroke-width=2, no icon library).',
    obsidian: { counterpart: 'No counterpart' },
  },
  // #360 T11 add-on UI contribution mount points (platform-owned containers;
  // add-on button/panel content styling belongs to the add-on)
  'addon-toolbar-slot': {
    purpose:
      'Add-on toolbar button slot (#360 T11): the only legal mount point for Vsidian add-ons adding their own toolbar buttons — the platform constructs and owns the container; an add-on can only add its own buttons into the slot and never takes over kernel containers or built-in button positions. Button base shape reuses the toolbar button structural selector (transparent background / hover highlight); text content (iconText/label) widens the box.',
    states:
      'Persistent container DOM (empty state collapses via :empty — zero footprint with no registrations); buttons mount on add-on registration, unmount/remount with the declared mode, and are recycled wholesale when the add-on is disabled or faults. The button display text defaults to the registered label; iconText overrides it.',
    dom:
      'A div inside the top .vsidian-toolbar, at the tail of the left group (after quick actions) and before the right-end group head refresh button (which owns the margin-left:auto push rule).',
    obsidian: { counterpart: 'No counterpart (the Obsidian plugin ribbon is a separate bar; this slot is an in-toolbar group)' },
  },
  'addon-panel-dock': {
    purpose:
      'Add-on panel dock (#360 T11): the only legal host container for add-on panels — panel chrome (header/title/close button) and dock styling belong to the platform, while the content root (.vsidian-addon-panel-root) interior styling belongs to the add-on (managed via its loaded stylesheets). Kernel containers or the whole editor are never handed to authors; locate a specific panel via [data-addon-panel="<addonId>.<localId>"].',
    states:
      'Persistent dock DOM (empty state collapses via :empty); panels default to closed, toggled by the add-on open() or the user close button; closing a panel removes its container and detaches the content root (late writes by the add-on stay invisible); a panel whose declared mode excludes the current mode is force-closed.',
    dom:
      'At the tail of the main editor area .vsidian-main (after the content containers); each panel section holds a header (title span + close button) and a body (scroll container, max-height constrained) whose child is the add-on content root div.',
    obsidian: { counterpart: 'No counterpart (Obsidian has no in-webview add-on panel dock)' },
  },
  'skeleton': {
    purpose:
      'Loading skeleton overlay for the editor initial open (#292): rendered with the initial HTML immediately, covering both the script-load and content-ready windows; after mount it is re-parented as an overlay inside the main editor area below the toolbar, and removed after the first content frame following the shimmer cycle-completion rule. Default background follows the editor background variable; the skeleton never intercepts pointer events.',
    states:
      'Present only during the load window: covers #app fully before mount, content area only after mount (the host class .vsidian-skeleton-host provides the positioning context and is removed on dismissal); gone after removal.',
    dom:
      'Direct child of #app in the initial HTML (single instance, stable id vsidian-skeleton); after mount moved to the end of .vsidian-main (vsidian-skeleton-host state) — never inside a view container (the reading virtualizer manages container children per block, see docs/specs/skeleton-screen.md).',
    obsidian: { counterpart: 'No counterpart' },
  },
  'skeleton-block': {
    purpose:
      'Skeleton gray bars and shimmer animation (#292): a generic fixed form (no document content is read, no line-number gutter simulated); both the bar fill and the shimmer highlight derive from the editor foreground color via low-ratio color-mix (adapts to light/dark themes); the shimmer starts after a start delay and loops, and removal waits for the current cycle to finish — delay/cycle constants are shared with the exit planner (shared/skeletonTiming).',
    states:
      'The shimmer is disabled under prefers-reduced-motion: reduce (static bars); it starts only after the start delay (default 300ms), so instantly-loaded documents never show it.',
    dom:
      'Direct div sequence of .vsidian-skeleton > .vsidian-skeleton-column; the column width consumes --vsidian-live-preview-max-width (same source as the content column; full-bleed at the 0 setting), with horizontal padding sharing the content baseline variable (--vsidian-content-padding-inline).',
    obsidian: { counterpart: 'No counterpart' },
  },
  'skeleton-column': {
    purpose:
      'Skeleton column box (#292): hosts the skeleton bar sequence; its max-width consumes --vsidian-live-preview-max-width (same source as the content column, no copied values) and its horizontal padding shares the content baseline variable (--vsidian-content-padding-inline) — the customization point for user snippets targeting the loading-time column width.',
    states:
      'Present only during the load window, gone after removal; at the full-bleed setting (0) it fills the available width as the variable falls back to none.',
    dom:
      'The only child of .vsidian-skeleton; its direct children are the .vsidian-skeleton-block sequence (see the skeleton-block entry).',
    obsidian: { counterpart: 'No counterpart' },
  },
  'mode-body': {
    purpose:
      'The webview-wide mode anchor (#141): a mutually exclusive class pair that switches with the view mode on the layout root div (.vsidian-body inside #app, not the HTML body element — the class pair is not attached to <body>), serving as the public entry for user snippets styling "per mode" (e.g. #app .vsidian-body.vsidian-mode-reading .vsidian-toolbar button { … }). Built-in consumer: the show/hide rules of the view toggle book/edit icons take it as their single source.',
    states:
      'Mode-state classes: the live view carries .vsidian-mode-live and the reading view .vsidian-mode-reading, recomputed by applyModeDom on every mode switch.',
    dom:
      'The classList of the layout root div inside #app (.vsidian-body, the horizontal layout root); not on the HTML body element or any specific control.',
    obsidian: { counterpart: 'No counterpart (Obsidian expresses this through container-state classes such as mod-cm6; the original name is not promised to match)' },
  },
  'mode-toggle': {
    purpose:
      'Formerly the mode toggle button group on the toolbar. Since #38 (commit 288044d, 2026-09-24) mode switching moved to the host editor title bar three-state commands and the toolbar no longer renders this class; the entry is kept as the correction record for a stale row of the old mapping table — the class has never existed in the DOM of any released build since v0.1.0 (verified: git grep v0.4.0 -- src/ has zero hits).',
    dom: 'None (the class is no longer emitted).',
    obsidian: { counterpart: 'No counterpart' },
    removed:
      'Removed by #38 (2026-09-24, 288044d) and never present in any released build; the old mapping table row was stale data (corrected during the #133 verification against the v0.4.0 tag 75c3df7 source).',
  },

  // ---- 正文右键菜单（context-menu，1 条；#183 统一内核）----
  'context-menu': {
    purpose:
      'The unified context-menu overlay (#183 takes over the whole live body): a self-drawn fixed-position menu attached to body. Three cluster separators (-separator), cascading submenus (-submenu; shown/hidden via :hover/:focus-within + the parent-item click fallback class vsidian-menu-open + the assembly-time left flip vsidian-menu-flip when the right edge would clip), the icon slot (-icon driven by data-icon through a mask; since #441 the 40 wired icon keys define light/dark assets via --vsidian-context-icon, spare keys keep assets on disk but stay unwired), text badges (-badge, H1-H6), checkmarks (-check, paragraph-style items lit per line structure), disabled greying, danger red text, and the shortcut hint column (-hint, right-aligned small text at lowered opacity, no placeholder when unbound). Menu items are keyboard-accessible buttons; colors follow the --vscode-menu-* variable family (same visual language family as the outline menu). The former blockMenu (#162, .vsidian-block-menu*) is retired and folded in — that class name never existed in any released build (zero hits in the v0.5.0 tag), so there is no compatibility obligation and the contract keeps no entry for it. #658 (T07) Callout type pages (the shared list behind "Insert → Callout → Type" and the live title-bar right-click "Callout type"): one separator between each pair of adjacent visible type items (the itemSeparators channel replaces group-boundary lines; no orphan lines at the ends, separators carry role=presentation and never enter the keyboard focus sequence; only these two submenus separate per item); each row carries a -swatch preview slot painted with the type’s effective colors under the current document/theme/CSS snippets — on menu open a hidden probe is created (inside #app, carrying both body-scope ancestors .markdown-preview-view and .markdown-source-view.mod-cm6 plus the data-vsidian-doc-scope document-style identity, containing a .callout probe for each of the 13 built-in types and each active add-on type) whose computed values are inlined: the background uses the same dual-channel expressions as the body (standard colors via the gradient, RGB triplets via background-color, mutual exclusion preserved), the icon mask/color are the body icon’s computed values (custom --callout-icon goes through the same decideCalloutIcon resolution path as calloutIconMount, the injected state -swatch-icon-custom follows the type color via currentColor), and the title color lands on the label only when a snippet actually customizes it; the "No callout" row renders as a plain quote (-swatch-quote: the quote-background variable family plus a passed-through --vsidian-quote-bar-color bar) and the custom-input action row keeps menu semantics (-swatch-placeholder, a transparent placeholder that never masquerades as a fixed type). The menu DOM carries no .callout or data-callout (no faked body context — snippet layout rules on .callout can never take over the menu’s click area); the probe occupies zero layout (same method proven by the T01 §8 probe), refreshes on theme/snippet changes while the menu is open (an explicit re-read at snippet load reports), and is reclaimed on close. Arbitrary content-position or complex :has() selectors are not promised to replicate exactly (the spec callout.md §7 stance).',
    states:
      'Right-clicking the live body (empty lines, plain text, table rows, inside fences and graphic blocks are all intercepted; the frontmatter header area and reading body keep the native menu). Write commands are greyed out in structure-sensitive areas (the safe-degradation matrix). In both modes, the left file tree uses the same overlay to show the actions allowed for each entry.',
    dom: 'A direct child of document.body (fixed to the viewport). Submenus stay nested inside their parent item host. They use absolute positioning by default and fixed positioning when the immediate parent menu needs to scroll, so they remain visible outside it.',
    obsidian: { counterpart: 'None (the Obsidian context menu is an app-native menu, not a DOM element)' },
  },

  // ---- 反链面板（backlinks，4 条；#197 + 形态改版批次）----
  'backlink-panel': {
    purpose:
      'The backlinks panel (#197, reworked in the panel-rework batch): backlinks of the current note grouped by source file — a group header (chevron + source name + count, collapsible) above white context cards (card body is the quoting line; the raw Markdown syntax of the matched link is highlighted as a whole, see the backlink-hit entry); a page header shows the panel title plus the card count; four-state placeholders (loading/empty/error/no-match) and the updating strip share the container. The visibility switch is the vsidian-backlinks-active class on the sidebar container (mutually exclusive with the outline and outlinks panels).',
    states:
      'The panel DOM is persistent in the sidebar (.vsidian-sidebar-panel), display:none by default; visible when the sidebar is expanded and the panel is active. Items are dynamic data (driven by host index snapshots); the four states follow the latest backlinks.snapshot; group collapsing is expressed by the group-collapsed class (card area hidden, header kept).',
    dom: 'In the sidebar panel area: vsidian-backlink-panel container > persistent area (updating strip (optional) + toolbar (see the backlink-toolbar entry) + search box) + dynamic area (sort menu (when open) + header (title + count) + groups (group-header buttons + card buttons) or a placeholder). Persistent-area nodes are reused across renders (the search input keeps focus).',
    obsidian: { counterpart: 'None (the Obsidian backlinks pane is app-level DOM)' },
  },
  'backlink-toolbar': {
    purpose:
      'The backlinks panel toolbar (panel-rework batch): four linear icon buttons centered in a row — sort (a six-item, three-group dropdown with the current item checked; closes on Esc/outside click), search (toggles the full-width search box below the buttons), collapse all (two-state, aria-pressed) and more context (short/long snippet toggle, aria-pressed). Active buttons carry the selection background; the sort menu is an absolutely positioned layer inside the panel.',
    states:
      'Visible when ready with items (not rendered for loading/error/empty documents); the four buttons track view state via aria-pressed/expanded; the search box visibility switch is the hidden attribute; the menu mounts only while open (a dynamic state, so the probe table does not fake a static assertion for it).',
    dom: 'Persistent area of vsidian-backlink-panel: a role=toolbar container with four buttons (inline 16-unit SVG icons); the search box follows; the menu (when open) heads the dynamic area (the panel container is its absolute anchor).',
    obsidian: { counterpart: 'None (the Obsidian backlinks pane is app-level DOM with no such class names)' },
  },
  'backlink-hit': {
    purpose:
      'Backlink card match highlight (panel-rework batch): the raw Markdown syntax of the matched link ([...](...) or [[...]] including brackets and URL) inside a card is marked with a yellow background — light themes use #ffec99, dark/high-contrast themes use a readable yellow (about 30% yellow overlay; the text color inside the highlight is unchanged with no underline). The variable is public and can be overridden by external snippets.',
    states: 'Defined permanently on #app; light/dark values switch with body.vscode-dark / body.vscode-high-contrast.',
    dom: 'A custom property of #app; consumed by mark.vsidian-backlink-hit inside backlink cards (dynamic data, so the probe table does not fake per-item static assertions — the color rule is pinned by contract tests).',
    obsidian: { counterpart: 'None (the Obsidian search-match highlight is app-internal styling)' },
  },
  'backlinks-toggle': {
    purpose:
      'The sidebar toolbar button toggling the backlinks panel (same row as the outline and outlinks buttons): clicking toggles the panel (three-way mutual exclusion); the active-state highlight follows --vscode-list-activeSelectionBackground.',
    states: 'Visible when the sidebar is expanded; aria-expanded tracks the panel active state.',
    dom: 'A button plus a chain-link SVG icon (interlocked double loop with a left-returning arrow, 24-unit viewBox; stroke width pinned via CSS) inside .vsidian-sidebar-toolbar-actions.',
    obsidian: { counterpart: 'None (the Obsidian backlinks toggle is app-level UI)' },
  },

  // ---- 出链面板（outlinks，2 条；出链面板批次）----
  'outlink-panel': {
    purpose:
      'The outgoing links panel (outlinks batch): a flat list of links in the current note — a page header (title + muted count at the top right) plus two-line items (line 1: a small chain icon + target display name; line 2: the target path with hanging indent); clicking opens the target and locates the actual anchor of the link; broken-link items are globally muted (broken class + disabled) and not clickable; external-scheme edges never enter the panel. The visibility switch is the vsidian-outlinks-active class on the sidebar container (mutually exclusive with the outline and backlinks panels).',
    states:
      'The panel DOM is persistent in the sidebar, display:none by default; visible when the sidebar is expanded and the panel is active. Items are dynamic data (driven by host outlinks.snapshot); the four states mirror the backlinks panel.',
    dom: 'In the sidebar panel area: vsidian-outlink-panel container > updating strip (optional) + outlink-header (title + count) + outlink-item buttons (item-name (with an inline 16-unit chain SVG) + item-path) or a placeholder.',
    obsidian: { counterpart: 'None (the Obsidian outgoing-links pane is app-level DOM)' },
  },
  'outlinks-toggle': {
    purpose:
      'The sidebar toolbar button toggling the outgoing links panel (same row as the outline and backlinks buttons): clicking toggles the panel (three-way mutual exclusion); the active-state highlight follows --vscode-list-activeSelectionBackground.',
    states: 'Visible when the sidebar is expanded; aria-expanded tracks the panel active state.',
    dom: 'A button plus a chain-link SVG icon (interlocked double loop with a right-going arrow, 24-unit viewBox; stroke width pinned via CSS) inside .vsidian-sidebar-toolbar-actions.',
    obsidian: { counterpart: 'None (the Obsidian outgoing-links toggle is app-level UI)' },
  },

  // ---- 悬停预览（hover-preview，#218 起；#220 增 hover-fm-section）----
  'hover-popup': {
    purpose:
      'The hover document preview popup (first closing loop of phase one, #218): hover a wikilink or local Markdown link in the parent reading view, and the target is read through the document-access channel and shown as read-only reading content. Since #221 the same popup serves all entry points: the live-preview body (Ctrl+hover by default, direct hover once the hover.liveDirect setting is on) and backlink/outgoing-link panel entries (direct hover). Default width 480px / max height 400px (in small viewports a JS geometry plan flips at the four edges and shrinks to fit); the content is read-only — task checkboxes are disabled (JS disabled + pointer-events double safety), with no write-back channel at all. Since #220 the popup carries the target document (B) as reading content: images resolve relative to B (the sourceDocUri channel), links are clickable for navigation, and code blocks get plain syntax highlighting. Since #245, line-owning embeds inside B expand into read-only cards using the same depth and budget as body cards; a child card at its scroll boundary hands the wheel to the popup, and asynchronous height changes reposition it using natural content height. Only one hover popup exists throughout. #217 acceptance follow-up: a header bar shared with the embed cards — the target display name (spec.target) stays constant except in a web summary card, which shows the domain instead, and the top-right open button dispatches to the existing activation message family by target shape (wikilink/plain-link sent directly; panel shapes go through an openAction closure along the same channel as the entry click); clicking closes the popup as a context switch. Since P2-06 (#283) the popup root reference supports internal Live: it follows the root panel mode by default and can be switched manually (remembered per reference position within the panel session); the header gains a save-target / mode-toggle / close-editing action group plus an unsaved dot (`·`) right after the display name (present while target B is dirty, warning color — same semantics as the embed cards in P2-04), and the scroll area carries a parallel internal-Live editor container (height capped by the geometry plan; scrolling is handled by CM6\'s own scroller). A dirty internal Live resists the normal dismiss conditions (leave, outside click, blur — Q18); a clean one keeps the normal hover rules, and explicit close reuses the embed ref-close-dialog three-way confirmation.',
    states:
      'An interaction-state floating layer (mounted after the hover open delay, dismissed by leaving the joint anchor/popup domain after a close delay, Esc, parent scroll, or mode switch; since #221 a keyboard-command open moves focus into the popup with a :focus-visible outline, and while focus stays inside the popup it is not dismissed by the mouse leaving; since P2-06 an internal Live whose target is dirty resists the normal dismiss conditions — leaving, outside clicks and blur do not destroy it, and the normal rules resume once it is clean again) — the container itself is not part of the static probes; open/close, keep-alive and painting are verified behaviorally by the browser hoverPreview / hoverEntry / hoverLive suites; the style entry point (a single low-specificity class) is public for snippet overrides. P2-06 internal modes: internal Reading (default content view, no write port; the dot and the save/close entries are absent) / internal Live (editor container present, content view hidden; the dot and save entry are visible while the target is dirty; a paused session shows an inline state notice). #343 (P3-11) web dual shape: card (the #342 card; .vsidian-hover-web-cover paints a full-width image when the cover is enabled and available, with no reserved space otherwise) / page (for https addresses the precheck did not reject, a cross-origin sandboxed iframe — sandbox limited to allow-scripts, referrer no-referrer, a fixed 320px viewport scrolling its own content; an honest cannot-confirm note sits below; 2026-10-05 acceptance rework: the back-to-card button moved from an in-view toolbar into the header action group — an icon button in the slot one left of the mode toggle, shown only in the page shape (always assembled, its visibility flipping with the iframe view mounting/destruction), with the old toolbar and in-view text button removed; a known refusal (X-Frame-Options/frame-ancestors) or HTTP mixed content falls back to the card automatically with a theme-error-colored reason line; manual/automatic fallback and close/target-change/switch-off/shape-change all destroy the iframe (removing the element aborts the load; the message bridge is an allow list where only host-origin messages pass and subframe messages are rejected unconditionally, so no per-iframe registration exists), and the user shape setting is never rewritten).',
    dom: 'Since #220 attached directly inside #app (previously on body; fixed positioning is unaffected by the #app layout) — the #app theme variables, the `#app .vsidian-view-reading …` content styles, and enabled CSS snippets (the container class carries the .markdown-preview-view alias bridge) therefore match naturally, without duplicating a second theme environment for the popup. The inner reading container carries .vsidian-view-reading. The header bar (target display name plus open button) lists its rules together with the embed-card header selectors (popup selector first, embed selector last). Since P2-06 the action-group buttons are real <button type="button"> elements (save/mode-toggle/close-editing take aria-label and tooltip via the i18n entries embed.saveTarget / embed.modeToLive / embed.modeToReading / embed.closeEditor, tooltips carried by data-tooltip; inline SVG icons aria-hidden, 16-grid stroke currentColor), the dot is a <span> (aria-label embed.dirtyDot), and their rules are listed alongside the embed-card header ones (popup selector first); the 2026-10-05 acceptance rework adds a fourth back-to-card button of the same spec (a hook-arrow glyph, aria-label and tooltip reusing the hover.webFallbackToCard entry, DOM order [save][back][mode][close][open] — shown only in the page shape, independent of the root session). The domain link remains a direct child of the web card, positioned to the left of the header with a 16px site icon. The original link, including its query and fragment, is shown via data-tooltip; the existing open button on the right gains a text label.',
    obsidian: { counterpart: '.hover-popover (the Obsidian page-preview popover direction; the internal structure is closed-source and not promised)' },
  },
  'hover-pdf-view': {
    purpose:
      'The read-only PDF reading view (hover first closing loop, #337 / P3-05; full-document page scrolling and body embeds, #338 / P3-06): when hovering a wikilink or plain link that targets a local PDF, or embedding ![[file.pdf]] in the note body (standalone line / mixed run / list / quote / table cell / recursive — the same card-shell path), a PDF rendering container sits inside the host scroll area. Since #338 it is a per-page canvas pool plus spacer virtualization: the full-document model (page-height table — estimated at load, backfilled on render) stays separate from resident DOM/canvases, and only visible pages plus a bounded neighbor window keep canvases (window mounting is constrained by the PDF_SCROLL_LIMITS budget and caps — cost does not grow linearly with total page count); page-turn operations interoperate with scroll positioning (keybindings unbound by default, read-only — never modifying any document); multiple occurrences of the same URI share one document store while keeping their scrolling and lifecycles independent. Error states (corrupt / encrypted / first-time out-of-range page / resource failure) go through the existing state lines (the popup .vsidian-hover-popup-state / the card state line, with the error modifier); this container carries only the successfully painted state. Since #339 (P3-07) the basic reading interactions are complete: fit-to-container-width by default (zoom=1), a user zoom multiplier (keybindings pdfZoomIn/pdfZoomOut/pdfZoomReset, unbound by default, read-only) applied on top of the width-fitted scale, clamped by the PDF_RENDER_MAX_SCALE (2.5) hard cap and narrowed by the canvas budget — operations at the caps are silently inert; zoom and container-width changes recompute the height model and repaint all mounted pages (old canvases/text layers/link layers are recycled with no stale remains). The text layer is the pdf.js TextLayer: transparent spans aligned with the painted glyphs carry native selection and copy (Chinese and English alike; the selection background is themed), scanned pages or failed extraction leave no span (nothing pretend-copyable); the link layer consumes getAnnotations — same-document jumps navigate in place, http(s) external links go through the link.activate host channel only on explicit clicks (elements carry no href — no navigable surface, no automatic external-link preview requests), and named actions / attachments / disallowed protocols (file/javascript/ftp/mailto/tel) are all disabled states (aria-disabled + title hint, zero action on click).',
    states:
      'Loading (zero-height spacer/page placeholders, loading text on the state line) / painted (in-window page placeholders carrying actual canvas sizes, the spacer opening the full-document height, and the page-info line sticky at the bottom of the scroll area reporting the current visible page) / error (canvas zeroed, error text on the state line) / invalidated withdrawal (when the target is deleted/stale the old pages are withdrawn — canvases and page placeholders cleared, the spacer zeroed, the view skeleton kept for recovery reload). Zoomed (zoom is not 1: when the page body is wider than the content width the host scroll area scrolls horizontally, and the safe-center placeholder keeps both overflow ends reachable; the page-info line feeds back the achieved percent). Link-layer disabled state (disallowed protocol / unsupported action / unresolvable target: cursor not-allowed + title hint). An interaction-state container — not part of the static probes; paint-level visibility is asserted by browser and integration tests on actual canvas pixels (not DOM presence); text-layer alignment is pinned by paint-level assertions mapping span rects onto canvas ink.',
    dom: 'In the popup it is attached inside the #app popup scroll area (.vsidian-hover-popup-scroll); in embed cards inside the card scroll area (.vsidian-embed-card-scroll) — both in parallel with the reading container (in PDF form the reading/live containers are hidden by the render layer). The spacer and page placeholders are <div> elements (heights written by the renderer from the page-height table); placeholder centering is justify-content: safe center — plain center clips both ends equally on zoom overflow); inside each placeholder sits the .vsidian-hover-pdf-body wrapper <div> (position: relative, shrink-wrapped to the canvas display box — the shared coordinate system for text-layer percentage positioning and link-layer absolute positioning), which contains in turn the canvas (a native <canvas>, width/height from the fitted scale times the zoom multiplier, capped at 2.5; no max-width — the painted surface is the display surface, zoom overflow scrolls horizontally in the host scroll area), the text layer <div> (absolute inset 0; --total-scale-factor inlined by the renderer from the paint scale, --min-font-size written by TextLayer; absolutely-positioned transparent spans inside — the variable family mirrors the official pdf.js textLayer styles) and link-layer elements (one per Link annotation, absolute rects written from the viewport transform; no href — internal targets navigate in place on click, http(s) goes through the callback channel, disabled entries add the link-disabled class and aria-disabled); the page-info line is a <div> (sticky bottom fixed) whose text comes from the i18n entry hover.pdfPageInfo (hover.pdfPageInfoZoom with the percent when zoomed); link-disable hints come from hover.pdfLinkExternalOnly / hover.pdfLinkUnsupported / hover.pdfLinkUnresolved.',
    obsidian: { counterpart: 'None (the PDF presentation of the Obsidian page-preview popover is closed-source and not promised)' },
  },
  'hover-text-view': {
    purpose:
      'The readable-text hover view (#340 / P3-08): when hovering a wikilink that points to a code/config text attachment, the popup content area renders an editor-like read-only presentation — a line-number gutter, layered token coloring (the syntax layer paints first, the semantic layer overlays per character range once it arrives — the same stacking as the native editor), and language-scoped font family/size/ligatures (carried by the payload, falling back to the editor default variable family when absent). Fixed-height virtualization: only visible lines plus a buffer are mounted, keeping the full-text model separate from resident DOM (the #341 embed reuses the same view). Read-only boundary: no input port at all (selection/copy uses the browser-native text selection, and the gutter is user-select:none so copies never sweep line numbers); with a #range hard window, out-of-range lines never enter the payload (structurally unreachable by scrolling). Zero new public CSS variables — colors all follow theme variables or inline token values (computed by the host appearance service). Horizontal scrolling belongs to the host scroll area (2026-10-05 acceptance rework): the code area no longer scrolls by itself — long-line overflow is carried by the popup scrollEl / the embed-card scroll area, so the horizontal scrollbar sits at the viewport bottom edge (the same semantics as the native editor; previously the code area had overflow-x:auto while the view box is as tall as the full text, leaving the bar glued to the end of the content flow, visible only after scrolling to the bottom), and the line-number gutter is sticky-pinned to the viewport left edge with an opaque background masking the text sliding underneath.',
    states:
      'The text shape of the hover popup content state (Markdown result payloads never pass through this view); since #341 (P3-09) the embed-card content state takes the same shape (text loads are permanently read-only — the mode button is hidden, zero edit ports); the gutter can be hidden by the effective editor.lineNumbers value (gutter display:none). Horizontal scrolling appears on the host scroll area only when long lines overflow (a popup/card-level bar, with the gutter pinned left).',
    dom: 'Attached inside the popup .vsidian-hover-popup-scroll content container (mutually exclusive with the Markdown reading container — the virtual reading view is released once text content takes over the mount); since #341 the same view is also attached inside embed-card content areas (the Reading container inside .vsidian-embed-card — container-agnostic across standalone lines, promoted mixed hosts, table cells and Live widgets, with no per-container copy of the view implementation); line elements use white-space:pre with heights computed from the language-scoped font size × a 1.5 line-height factor, and the window layer shifts via translateY; the gutter is position:sticky left:0 (pinned to the viewport left edge while scrolling horizontally, z-index:1 with an editor-background mask covering the sliding text).',
    obsidian: { counterpart: '.hover-popover reading of code files (no standalone class-name promise in Obsidian)' },
  },
  'hover-fm-section': {
    purpose:
      'The note-properties section of referenced reading content (introduced by the #220 hover popup; shared with the #222 embed cards via the common assembly in refReadingContent — selectors list both the .vsidian-hover-popup and .vsidian-embed-card scopes): shown for full-document references only — collapsed by default, the whole header row is the hover hot zone (hovering it or focusing the button reveals the toggle button; hovering never auto-expands), and clicking the button toggles expansion. The expanded state persists for the current open (rebuilds caused by target-content changes do not reset it); reopening the popup restores collapsed, and an embed card keeps it per instance state (viewport recycling does not clear it). A well-formed frontmatter reuses the reading-side header and key-value rows (presentation and type/degradation boundaries follow the frontmatterTable rules, not widened); the degraded form synthesizes a structurally identical header and keeps the escaped raw source (hidden while collapsed). Section/block references and documents without frontmatter show no properties section; there is no add/delete/edit or task-check write-back entry at all. The main reading view properties presentation is unaffected.',
    states:
      'Collapsed (default, vsidian-hover-fm-collapsed — property rows and the degraded source block get display:none, the header row stays) / expanded (modifier removed); the button is opacity:0 + pointer-events:none by default (no wholesale hiding declarations — Tab reachability is preserved), shown and pointer-enabled on header :hover or button :focus-visible; the chevron points down when expanded and rotates -90° (rightward) when collapsed. Internal structure of an interaction-state popup — not part of the static probes; collapse/hot-zone/keyboard interactions and light/dark-theme visibility are verified behaviorally by the browser hoverPreview suite.',
    dom: 'Attached to the frontmatter block (.vsidian-reading-frontmatter) inside the #app popup (.vsidian-hover-popup); the toggle is a real <button type="button"> (Enter/Space activate natively), with aria-expanded following the state and aria-label/title from the i18n entries (hover.content.fmExpand/fmCollapse).',
    obsidian: { counterpart: '.metadata-container and .collapse-indicator (the Obsidian properties-collapse direction; the internal structure is closed-source and not promised)' },
  },

  // ---- #222 Reading 正文嵌入（embed cards）----
  'reading-embed-card': {
    purpose:
      'The in-flow embed card (created for the reading view in #222, mounted identically in the live view since #223 — both containers share the same card assembly and state store): a line-owning ![[…]] is replaced by a reference card — visually aligned with the reading prose (#217 acceptance feedback: only the left accent bar remains; no fill, no full border, no rounding — white background with square corners, the same direction as an in-prose quote block), the file name on top (the target root-relative path once loaded), and an open-target entry at the top right (reusing the existing Vsidian open behavior, never editing the embed source; an inline SVG icon stroked with currentColor so it inherits --vscode-icon-foreground — added by the #217 acceptance feedback, the button used to be an invisible empty shell). The content is a read-only reading view of the target (full document/section/block, loaded through the hover document-access channel); short content keeps its natural height while longer content scrolls internally, capped at 480px by default and adjustable via the embed.maxHeight setting (the inline max-height takes precedence over the rule default). The card lives in the #app content flow — theme variables and CSS snippets match through nesting, and the .markdown-embed alias on the card shell lets embed-container rules match as well. For the live-side mount forms and source reveal, see live-embed-widget (inside the live host the card shell margin is zeroed and spacing is carried by the host padding — the height-accounting semantics). Since P2-04 (#281) the card supports an internal live editor: the header gains a right-hand action group (save target / toggle internal mode / open target, icon buttons sharing the same button rules) and a dirty dot right after the file name (the `·` character, present while the target has unsaved changes, in the theme warning color), and the scroll area gains a sibling .vsidian-embed-card-live editor container (present in the internal live state, capped by the same inline max-height with scrolling carried by the CM6 scroller itself); the default internal mode follows the direct parent view (unless manually overridden), and the internal reading state remains a read-only content view (no write port). Since P2-05 (#282) the header also carries a close-editing entry (visible while an internal live port is attached): explicit exits uniformly check the target B\'s latest authoritative state — a dirty target opens the ref-close-dialog three-action confirmation, a clean target simply switches back to reading. Since T06 (#545) the same card mounts into addon-owned containers via sdk.refViews.mountEmbed (a reference sub-root inside a panel content root or a renderer content root): always read-only (the mode/save/close entries never appear), sharing the in-prose look (the same accent-bar and height-cap rules), released as a group when the container/parent root detaches or the addon deactivates.',
    states:
      'Loading (a state line with the i18n text, content area hidden) / loaded (the content scroll area present, task checkboxes disabled, the properties section collapsed by default) / a failure state (the state line shows the localized error text in place, no host notification). On viewport recycling (reading) and decoration teardown (live) the card DOM and the target content view are released while the properties expansion and scroll position are kept (restored on remount); within the parent session the loaded content is cached and never re-requested; live↔reading mode switches share the same per-instance state (the semantic key is the embed line start plus the raw target). P2-04 internal modes: internal reading (the default — the content view, no write port; the dirty dot and save entry are absent) / internal live (the editor container present, the content view hidden; the dirty dot and save entry visible while the target is dirty; a paused editing state shows an in-place state-line note). P2-05 (#282): the close-editing entry is present in the internal live state (hidden once the port is released); an explicit close against a dirty target opens the ref-close-dialog modal, and a clean target switches straight back to reading.',
    dom: 'Reading: inside the reading-view embed block (.vsidian-reading-embed, with data-vsidian-embed-inner carrying the raw target). Live (#223): inside a .vsidian-live-embed host widget (hidden form = a block-level whole-line replacement, revealed form = a below-line block widget). The card shell .vsidian-embed-card also carries the .markdown-embed alias (same-source table in obsidianAlias); the content area is a nested .vsidian-view-reading container; the open entry is a real <button type="button"> (aria-label from the i18n entry embed.openTarget; the inline SVG icon is aria-hidden, 16-grid, stroked with currentColor — added by the #217 acceptance feedback). P2-04: the save and mode-toggle entries are the same kind of real <button> (aria-label and tooltip from the i18n entries embed.saveTarget / embed.modeToLive / embed.modeToReading, tooltips carried by data-tooltip); the dirty dot is a <span> (aria-label embed.dirtyDot). P2-05: the close-editing entry is the same kind of real <button> (i18n entry embed.closeEditor, an X-shaped inline SVG, tooltip carried by data-tooltip). T06 (#545): addon-container mounts — a platform-managed reference sub-root (a bare div, no public class name) is appended into .vsidian-addon-panel-root (the T11 panel content root) or into a renderer provider container marked data-vsidian-graphic-provider (descendants allowed), with the card shell rule matching both anchors (see the zh example); read-only mounts never carry the mode/save/close entries.',
    obsidian: { counterpart: '.markdown-embed (the Obsidian reading embed container)' },
  },
  'ref-close-dialog': {
    purpose:
      'P2-05 (#282) explicit-close confirmation modal for reference editing: plugin-controlled exit intents (the embed card header close button, Esc inside the embed editor, and the interception of deleting an active reference line) uniformly check the target B\'s latest authoritative state; a dirty target opens this self-drawn three-action dialog — "Save and close" (TextDocument.save; a failure keeps the scene), "Discard changes and close" (the P2-01-verified activate-B + argument-less revert document-level rollback that restores the entire B including unsaved changes from other views), and "Cancel" (the default focus; the scene is kept and a delete intent never completes the deletion in A). The confirmation text spells out the B file name and the document-level discard impact; if B changes while the dialog is open, a re-confirmation is required (a stale notice line plus a fresh baseline, with a version guard on the host side as the second line of defense). Closing a clean target, mode switches and offscreen recycling never open this modal. Self-drawn presentation (role=dialog + aria-modal + Esc cancels), never window.alert; theme variables come from the public VSCode families (backdrop editorWidget-editableBackground / box editor-background + panel-border / save & cancel button family / discard button-secondary family / notice editorWarning left bar), so themes and CSS snippets follow the host appearance. The upcoming hover popup (P2-06) reuses the same target operation and this modal.',
    states:
      'Absent (the default — no exit intent or a clean target) / open (the three action buttons plus the file name and discard-impact notes, focus defaults to cancel) / re-confirm (the target changed while confirming: the -notice line present with the warning left bar, the confirmation baseline refreshed) / action failure keeping the scene (save-failed / discard-failed: the -notice line present, the modal stays open).',
    dom: 'A direct child of body: .vsidian-ref-close-backdrop (a fixed full-screen overlay, z-index above the hover popup and the image popup — modal blocking) containing .vsidian-ref-close-dialog; the title and notes are divs; the three actions are real <button type="button"> elements (labels from the i18n entries embed.closeCancel / embed.closeSave / embed.closeDiscard); the notice line is a div (text from embed.closeStale / embed.closeSaveFailed / embed.closeDiscardFailed, display:none by default). Keyboard semantics: Esc on the modal cancels; Enter lands on the default focus (cancel).',
    obsidian: { counterpart: 'No direct counterpart (Obsidian uses the native host save-confirmation dialog; this project draws its own modal).' },
  },
  'embed-conflict-choices': {
    purpose:
      'P2-12 (#289) write-conflict three choices: when an internal live editor is paused because writing back is unsafe (an external interleaved edit overwrote the requested range, and so on), the paused scene (the state line) shows "Compare and Resolve / Discard Current Version / Cancel" in place — the compare hover text is the user-specified wording "Resolve the conflict in a diff view between the temporary copy and the conflicting version" (carried by data-tooltip, word for word). The three actions: compare sends out the full snapshot of the current input, and the host creates an untitled temporary copy and opens the native VSCode diff (left = the temporary copy, right = the real B; the P2-01 §6 verified route — the diff view belongs to the host and the extension builds no resolution UI of its own); after a successful handoff a sync.request resyncs and lifts the pause (the old uncommitted queue is never replayed). Discard drops only the input that failed to write this time and resyncs B (never a document-level rollback of the whole B — modeled separately from the P2-05 discard). Cancel collapses the choices while keeping the pause and the input (a single -reopen button re-expands them). Non-modal presentation (reading the embedded content stays possible; never window.alert); a failure (the -notice line with the warning left bar) keeps the scene and can be retried. Theme variables come from the public VSCode families (compare as the primary button family / the others button-secondary / in-flight disabled opacity / focus-visible outline / notice editorWarning left bar), so themes and CSS snippets follow the host appearance.',
    states:
      'Absent (the default — not a conflict pause; normal editing, loading and failure states never show the choice bar) / expanded (the paused note plus the three buttons; compare disabled in flight — reduced opacity) / collapsed (after cancel: only the -reopen entry remains, the pause and input kept) / failure keeping the scene (the -notice line present plus the three buttons, retryable) / pause lifted (when doc.resync arrives: the whole choice bar is removed and the state line returns to loading/error handling).',
    dom: 'Inside the embed card state line .vsidian-embed-card-state: the paused note is a <span> (text from the i18n entry embed.livePaused, registered with bindLocale for locale switches); the choice bar is a div.vsidian-embed-card-conflict (a flex wrap container); the buttons are real <button type="button"> elements (visible labels from embed.conflictCompareLabel / embed.conflictDiscardLabel / embed.conflictCancelLabel / embed.conflictReopenLabel, tooltips via data-tooltip from embed.conflictCompareHint / embed.conflictDiscardHint / embed.conflictCancelHint / embed.conflictReopenHint — the compare tooltip is the user-specified wording); the failure note is a div.vsidian-embed-card-conflict-notice (text embed.conflictCompareFailed). The bar buttons, the keybinding operations (conflictCompare/conflictDiscard/conflictCancel, registered in P2-10 with no default binding) and the test hooks share one handler chain.',
    obsidian: { counterpart: 'No direct counterpart (Obsidian conflict handling is closed-source; this project draws its own in-place choice bar and delegates the diff to the native host diff editor).' },
  },
  'live-embed-widget': {
    purpose:
      'The live-view embed host widget (#223 for line-owning embeds; since #247 occurrences inside mixed-run lines, ordered/unordered/task lists, lazy continuations, blockquotes and their combinations mount too — recognition shares the #246 reading-side scanEmbedsInLine; since #248 occurrences inside table content rows (header/data cells) mount via the in-cell decoded scan — inner/target use the decoded semantics (an escaped-pipe alias never leaks into the target path) while the replacement range is the exact raw-source range, and the widget nests inside the grid-cell mark span (a CM6 inline replace widget does not split marks), so the grid column layout and region highlighting survive in-cell cards): a ![[…]] in the live document mounts the same card as reading-embed-card via a CodeMirror decoration — hidden form (cursor/selection not touching the source range) replaces only the exact embed range [from, to] (the ![[…]] itself; before #247 the whole line) with an inline replacement (surrounding text, list markers/numbers, task checkboxes, quote prefixes and existing indentation stay on the line, no newline is ever inserted into the source, and the CSS block-levelized host renders the "leading text → card → trailing text" flow break; the cm-widgetBuffer pair around the replacement is zero-height block-levelized — the acceptance-feedback "no invisible source line" fix that also keeps the layout boxes as CM6 inline-block coordinate anchors: fully removing them (display:none) starves posAtCoords vertical probing at the range end of any rect, so the probing skips the whole block and ArrowDown from above jumps past the embed line — measured during the #217 acceptance round; keeping the replacement inline is the prerequisite for keyboard vertical navigation to enter the embed line, as a block-level replacement gets skipped wholesale by CM6; the in-cell buffer zero-heighting and host width constraints are carried by the grid-cell container rules); revealed form (per the selectionTouchesRange semantics: a collapsed cursor inside or on either end of the range, a non-empty selection strictly overlapping it, or any one selection range hitting it — never widened to adjacent text or the whole line) shows the editable source with the card moved below the line (dynamically shifting down one line to make room; reveal only affects the visual presentation of the source text — the card is not dismissed, and sibling cards reveal independently). The host vertical spacing is carried by its own padding with the in-host card shell margin zeroed — margins collapse out of the line box and CM6 height accounting (which drives the line-number gutter and viewport math) excludes them, which used to accumulate a per-card gutter misalignment (#217 acceptance measurement; padding counts into the box height so accounting matches rendering). The host swallows events (ignoreEvent=true): clicks inside the card never place the parent editor cursor, and browser text selections inside the card are never mistaken for parent-document CM6 source selections; in-card interactions (scrolling/text-selection copy/links/properties buttons) go through the embed card own listeners; since #248 the rectangular cell-region anchor also excludes the embed-card domain (tableRegionSelection — a pointerdown inside a card never starts the parent cell-region selection). An unclosed reference keeps the editable raw text and dismisses the old card (re-closing reloads per the new reference); embeds inside code fences/inline code/HTML comments/frontmatter and link-label runs do not mount (raw source shown). Cross-mode state sharing: the line-owning host key uses the line range while the mixed/in-cell host key uses the exact embed range (matching the two reading-side host conventions).',
    states:
      'Hidden (an exact-embed-range inline replace widget — the line structure plus surrounding text and container markers are kept so keyboard vertical navigation can enter from both directions; the source-line alignment and buffer zero-height block-levelization are carried by CSS, and mixed runs render the leading-text → card → trailing-text flow break; since #248 the in-cell form nests inside the grid-cell mark span with the card bounded by the column width — the in-cell buffers and host width are constrained by the grid-cell container rules) / revealed (a below-line block widget .vsidian-live-embed-below with the source present, dynamically shifting down one line to make room; sibling cards reveal independently); the switch rebuilds the decoration (per-instance card state is kept by the embed-card state store); loading/loaded/failure states reuse the card state line.',
    dom: 'Inside the live view .cm-content: the hidden-form host div sits inside .cm-line (the replacement of an inline replace, block-levelized via CSS display:block, with the surrounding cm-widgetBuffer pair zero-height block-levelized via display:block + height:0 — visually equivalent to hidden while the layout boxes remain as coordinate anchors); the revealed form is a block widget after the line end. The card shell .vsidian-embed-card (carrying the .markdown-embed alias) sits inside; the nested reading container resets white-space: normal (#217 acceptance measurement: the CM6 .cm-content white-space: pre cascade renders the trailing newline of each block innerHTML as a ghost line box, inflating card line spacing). Async card height changes (content loading, late images) wake the CM6 layout via ResizeObserver → view.requestMeasure.',
    obsidian: { counterpart: '.cm-embed-block (the Obsidian live embed container direction; the internal structure is closed-source and not promised)' },
  },
  'live-escape': {
    purpose:
      'Universal escape reveal/hide (generalized from acceptance feedback, Obsidian-aligned): in the live view the backslash of a Markdown escape sequence (backslash + ASCII punctuation, tree-driven Escape nodes) is hidden by default — what you see is the literal character (\\* renders as *, \\\\ renders as \\); when the cursor or a selection touches the line, the reveal class takes over and the backslash is shown in a low-mix tint of the editor foreground (exposing the source, same tint as the block-id dimming). Escapes inside table rows do not use this class: an escaped pipe (\\|) goes through the #42 live-table-escaped-pipe dedicated emission and rules (a degraded table keeps the raw source), while other escapes inside a cell (\\* and the like) get no emission at all — their backslash stays visible in the raw text (a deliberate degraded boundary: the table\'s own cell splitting and this generic emission are mutually exclusive to avoid class collisions), pinned by a liveEscape unit case. No effect inside code blocks/inline code (no Escape nodes). Display only — the source text is never changed.',
    states:
      'Hidden (default — the backslash is display:none) / revealed (touching the line swaps in the reveal class: display:inline plus a 45% low-mix tint of the editor foreground, following light/dark themes and custom font colors); the switch rebuilds with selection transactions, sharing the same predicate semantics as the heading/wikilink mark reveal (a collapsed cursor includes both line ends, a non-empty selection strictly overlaps).',
    dom: 'An inline mark span (covering the first character of the tree-driven Escape node); nests freely with wikilink/emphasis and other inline marks.',
    obsidian: { counterpart: 'the Obsidian live preview inline source exposure of escapes (the touching line shows the backslash in a light tint)' },
  },
  'mod-link-hover': {
    purpose:
      'Modifier-key hover feedback (#217 acceptance feedback: Ctrl+hover over a jumpable link gave no visual cue at all — a discoverability gap): while Ctrl/Cmd is held, hovering a jumpable link (wikilink/embed reference/plain link — source-form marks and rendered widgets alike, reading-view anchors included) underlines it and shows the clickable pointer cursor (instead of the text caret). The state class is maintained by the syncController document-level keydown/keyup (getModifierState handles left/right modifier pairs and alternation precisely) plus a window-blur fallback; the rendered widgets own standing clickable-cursor rule (pre-existing) is unaffected.',
    states:
      'Active (Ctrl/Cmd held — the body carries the class, hovering a link picks up underline + cursor:pointer) / inactive (no class, links render exactly as before); window blur forces the fallback (a keyup may have been lost).',
    dom: 'A class on body; the rule selectors cover .vsidian-wikilink / .vsidian-link / reading anchors under :hover.',
    obsidian: { counterpart: 'the Obsidian pointer and underline feedback while holding Ctrl over internal links' },
  },
  'doc-style-scope': {
    purpose:
      'Isolated loading of in-document <style> (#569/T04, the T01 probe b2 route): styles are collected in full-document source order (block-level and inline, including degraded blocks inside containers; literal <style> inside code/comment/frontmatter contexts is not collected) and rewritten selector-by-selector via CSSOM into :where([data-vsidian-doc-scope=…]) :is(original selector) (:where zeroes the prefix specificity, :is keeps the original, pseudo-elements are split outside :is; @media/@supports/@layer/@container recurse into inner rules, CSS nesting & is substituted, @keyframes/@font-face/@import/@property are kept verbatim — document-level namespaces, nested name collisions are stock CSS semantics). The product style element is appended at the end of head, after the CSS snippet chain (at equal specificity the document wins — proximity intuition; snippet enable/order/contracts are untouched). Scope: only the rendered body content of this document (the render roots of Markdown and native-HTML blocks each carry the marker; system chrome — toolbar, source layer, embed card shells — does not); embedded views each keep to their container via a key derived from canonicalRefTargetKey, multiple instances of the same target share one product, released at zero refcount. **:root/body/html are inert after the rewrite** (selector semantics are not translated — an Obsidian-style document-root mapping is left to user feedback, on record). The :where prefix keeps document-rule specificity equal to the original selector\'s — a snippet class (0,1,0) still beats a document tag (0,0,1). Style mismatch is never reported as an error (a normal CSS outcome); url()/@import resource resolution against the owning Markdown is deferred to a later ticket.',
    states:
      'Loading never depends on the style-block DOM being present (offscreen/reveal/virtualization unmount never removes rules); the view release reclaims them.',
    dom: 'Main-document marker value "doc"; embedded instances use ref:<64bit hex> derived from the canonical fsPath identity; the product element carries the observable attribute data-vsidian-doc-style=<docScope>. Source-provided data-vsidian-* is stripped by the sanitizer — markers cannot be forged.',
    obsidian: { counterpart: 'Obsidian in-document <style> applies globally (no isolation rewrite)' },
  },
  'live-html-widget': {
    purpose:
      'The live-view block-level native HTML fragment-replacement host (#567/T02): a top-level html block derived from the Lezer HTMLBlock node renders as sanitized native semantic DOM in an exact-range [from, to] inline replace widget while the cursor/selection does not touch the source range (merged-cell tables and beyond); when touched (selectionTouchesRange semantics: a collapsed cursor inside or on either end, a non-empty selection strictly overlapping, or any one selection range hitting; find/anchor hits trigger the same way) the widget is withdrawn and the editable source shows, and fully leaving restores the rendering — reveal only affects the visual presentation, zero write-back and no separate undo entry. Since #742 (2026-12-03) the render region is click-protected (paired containers and the Markdown child blocks inside them included): the rendered content is ignoreEvent=true (the interior of an embed card inside the host stays out of the outer editor pipeline — the card carries its own interaction and the host guard does not intervene, and an HTML block rendered by the Live instance inside the card is protected by that instance; the edit button group is ignoreEvent=false and goes to the editor pipeline), so clicks, double clicks, in-region drag selection and modified clicks neither reveal nor move the body selection, and the rendered content carries native interaction (details toggling, typing in form controls, in-frame buttons, Ctrl+C copying the selected rendered text — the clipboard holds both plain text and HTML; the copy/cut/paste items of the context menu follow the same rule as the keys (copy and cut stay disabled after a plain click that selects no text), judged before the menu closes — closing restores focus to the editor through view.focus() so the DOM selection is synced back to the document selection, after which the editor is back to its normal state); while the DOM selection sits in the render region, typing/cut/paste/delete never touch the document and clicking back into the body restores normal input; when the editor is unfocused the first press only hands focus back; a clean single click on a link inside the protected region reports through the activation channel to the host and the editor keeps focus (links and images are made non-draggable — a press-and-drag does not activate, since native dragging would drop the address into the body; Chromium never starts a text selection on a link, so selecting link text requires starting the drag from other text; the webview is never taken over by native navigation in any case); a drag started in the body that crosses the render region still reveals on intersection. The entries into the revealed source are reduced to two: the top-right edit button (reusing the graphic-chrome button family DOM/CSS, edit only) selects the complete source of that fragment; moving the cursor in (keyboard entry keeps the cursor position — the inline replacement is the prerequisite for vertical navigation to enter the line, a block-level replacement gets skipped wholesale by CM6). Hovering shows a border (a focusBorder outline). A pure <style> block always shows its source with no placeholder (Q6A). Since #572 (T07) iframes pass the sanitizer whitelist (sandbox system-enforced: https remote frames get allow-scripts only, every other form zero tokens); after #742 frames inside the block-level render region are directly interactive with no shield, and the shield remains only in the inline host — a sandboxed/cross-origin subdocument is a separate document whose in-frame pointer events never bubble to the parent, so the outer hit structure of inline frames is a structural carrier rather than event self-listening. Since #743, when the setting is on and the fragment is invisible, the host also contains a read-only source copy (.vsidian-html-faded-source, see the html-faded-source entry) that sits outside the click protection. The content root carries the data-vsidian-doc-scope document identity marker (the isolation substrate; source-provided data-vsidian-* is stripped by the sanitizer and cannot be forged); a fragment that sanitizes to nothing falls back to escaped source (.vsidian-html-source-fallback, the same class as the reading-html-block degraded state).',
    states:
      'Hidden form (untouched: an inline replacement widget with the surrounding cm-widgetBuffer pair zero-height block-levelized — visually hidden while the layout boxes remain as coordinate anchors) / revealed form (touched: no widget, the source is present); the hover border and button visibility are carried by CSS :hover (the button also has a :focus-visible keyboard-reachable state). Since #742 the block-level host has no shield state (frames are directly interactive); the shield is always present only in the inline host (covers while an inline iframe is mounted, transparent, no visual state).',
    dom: 'A block-levelized host div inside a .cm-line in the live-view .cm-content (position:relative provides the button positioning context); the inner .vsidian-live-html-content holds the sanitized native HTML and the .vsidian-graphic-chrome button group is a trailing child (edit only); since #743 a faded copy .vsidian-html-faded-source (optional) may follow the content when the setting is on and the fragment is invisible. Since #572 each iframe in the content is wrapped in a .vsidian-live-html-frame (position:relative; mounted in both host forms — the block-level wrap survives #742); since #742 the block-level host (Markdown child blocks inside paired containers included) no longer mounts the .vsidian-live-html-frame-shield top cover, which is kept only inside the inline host .vsidian-live-inline-html (inline form as inline-block to avoid breaking the line flow). Mounted identically in the main document and inside embedded live editors (B document html blocks render too).',
    obsidian: { counterpart: 'No dedicated class (Obsidian live HTML blocks toggle between source and rendering; internal structure is closed-source and not promised)' },
  },
  'live-inline-html-widget': {
    purpose:
      'The live-view inline native HTML fragment-replacement host (#568/T03): a complete inline fragment derived from the Lezer HTMLTag tree (paired via shared/htmlInline — same-line, outermost; nested pairs take the outermost, void/self-closing tags are single-tag fragments) renders as sanitized native semantic DOM in an exact-range [from, to] inline replace widget while the cursor/selection does not touch the source range (span inline colors, br line breaks and beyond); the host is display:inline — surrounding body text stays in the same line flow, never hidden. When touched (selectionTouchesRange semantics: a collapsed cursor inside or on either end, a non-empty selection strictly overlapping, or any one selection range hitting; find/anchor hits trigger the same way) the widget is withdrawn and the editable source shows, and fully leaving restores the rendering — reveal only affects the visual presentation, zero write-back and no separate undo entry. A plain click on the rendered content selects the complete source of that fragment (sharing the block-level mousedown interceptor factory; modified clicks pass through so cross-fragment selections never extend); the #742 click protection of render regions covers only the block-level host and paired containers — inline fragments are out of scope (they are body text flow, click means reveal); keyboard entry keeps the cursor position. The click/reveal granularity of nested fragments is the outermost complete source (deterministic ranges). No hover border or edit button (the spec hover-chrome row covers block-level render regions only — inline fragments are body text flow). Since #743, when the setting is on and the fragment is invisible, the inline host also contains a read-only source copy (.vsidian-html-faded-source, in the text flow, see the html-faded-source entry) whose click goes through the same interceptor. The content root carries the data-vsidian-doc-scope document identity marker (consuming the #567 channel); a fragment that sanitizes to nothing (inline script and the like) falls back to an escaped source span (.vsidian-html-source-fallback).',
    states:
      'Hidden form (untouched: an inline replacement widget in the line flow) / revealed form (touched: no widget, the source is present); no hover state (chrome is block-level only); the shield of inline iframes is always present (kept here only after #742).',
    dom: 'An inline host span (display:inline) inside a .cm-line in the live-view .cm-content; the inner .vsidian-live-inline-html-content holds the sanitized native HTML; since #572 iframes in the content get the same .vsidian-live-html-frame wrap (inline form as inline-block to avoid breaking the line flow) plus a .vsidian-live-html-frame-shield trailing child (absolute + inset:0 + z-index:1 transparent top cover; after #742 the shield is mounted only in the inline host — delivering "plain click on an inline frame selects the complete source"). Mounted identically in the main document and inside embedded live editors.',
    obsidian: { counterpart: 'No dedicated class (Obsidian inline HTML toggles between source and rendering; internal structure is closed-source and not promised)' },
  },
  'html-native-media': {
    purpose:
      'Column-width constraint for video elements inside native HTML fragments (#571/T06): an oversized video is clamped inside the body column instead of overflowing (the same family of semantics as the image-slot max-width:100%; author width/height attributes are preserved, only overflow is clamped). Audio control bars have no overflow surface, so no rule is added. Media loading surface: local resources resolve against the owning source document (asWebviewUri products), remote https URLs load directly, and CSP media-src admits them (#571); both Reading and Live carry native play/pause interaction (since #742 the block-level live render region is click-protected — previously a plain click on the Live hit area prioritized source reveal; inline fragments still reveal on click), and block unmount / widget teardown / mode switch stop playback immediately (DOM removal does not auto-pause).',
    states:
      'Clamped presentation by default; revealed source (Live touched) releases the media as the widget withdraws (pause + stream cut); Reading virtualization recycling releases the same way, and remounting rebuilds from the block source text.',
    dom: 'Native <video> elements inside HTML blocks/inline fragments (sanitizer products; controls/autoplay/loop/muted/preload/poster and other attributes survive the sanitizer whitelist); an inline-fragment video in Reading lives inside its content block (a paragraph, for example).',
    obsidian: { counterpart: '.markdown-preview-view video (reading) / inline video in live (no public stable Obsidian class)' },
  },
  'reading-embed-ref': {
    purpose:
      'The openable placeholder form of an embed reference (#222): a line-owning embed inside referenced reading content first parses into a recognizable ![[display]] reference. Since #244/#245 it mounts as a body card or hover-internal card when depth and budgets allow; excessive depth, a cycle, or budget rejection retains an in-place explanation and an open-target entry. The target always resolves relative to its direct source document.',
    states:
      'Inside referenced content, the line upgrades to a card or an in-place placeholder according to depth and budgets; clicks navigate by direct source without stacking another hover popup (the embed content domain stops mouseover/mouseout propagation).',
    dom: 'An <a class="vsidian-wikilink vsidian-embed-ref" href="raw target"> inside the embed block html (the href is the raw text before |, same convention as the reading wikilink anchor); when the parent-document embed block mounts it is replaced wholesale by the embed card (the placeholder line never appears there).',
    obsidian: { counterpart: '(Obsidian expands embeds recursively; there is no placeholder form)' },
  },
  'reading-embed-mixed': {
    purpose:
      'Reading mixed-run embed host (#246): a ![[…]] mixed with text ("lead ![[B]] trail") or inside a list/blockquote container is promoted from its inline placeholder (embed-slot) into an in-flow block host after the block mounts, carrying the same reading-embed-card — rendered as "lead text → block card → trail text" with no newlines inserted into the source. Promotion inside a p splits the paragraph (lead p + host + trail p, classes and attributes cloned, empty halves dropped — valid DOM, never a block node inside p); bold/italic/highlight spanning the embed is unwrapped into two complete inline tags on each side (visual semantics preserved); list items (bullet/ordered/task/lazy continuation) and blockquotes host the card in place — list numbering, indentation, and the quote bar container stay intact; the host width follows its column/indentation area (block-level, filling the parent content box without crossing the indent). One shared recognition/mounting adapter covers the main reading document, card content, and hover content (RefContentMount and EmbedCardManager share the embedSlots assembly); multiple embeds in one paragraph each own an occurrence-keyed card in source order. Since #248, table cells (th/td) upgrade the same way — the placeholder is replaced in place by an in-cell host (the table row/column structure stays intact, the width follows the column; escaped-pipe alias forms produce their placeholder via the in-cell decoded re-parse, with data-vsidian-embed-inner in decoded semantics and the src anchors on the raw-source range).',
    states:
      'Upgrade path mirrors the line-owning card (loading/success/failure states, capped scrolling, depth and budget rejection, recursion and source leases all reuse the #244/#245 infrastructure); non-promotable forms (inside an anchor, pairing-failure degradation) keep the .vsidian-embed-slot placeholder text; since #248 table-cell placeholders upgrade to in-cell hosts (escaped-pipe alias forms included).',
    dom:
      'Main reading document: produced inside a block element (.vsidian-reading-block) by the mounting adapter (embedSlots.promoteEmbedSlot), the host div carries classes .vsidian-reading-embed .vsidian-reading-embed-mixed; card and hover content produce it the same way via the RefContentMount block-mounted hook (direct-source/occurrence semantics follow the parent instance); since #248 table blocks (the table kind) produce in-cell hosts inside td/th the same way (in-place placeholder replacement). Unmounting pairs via the data-vsidian-embed-promoted query (the host is reclaimed with its owning block; instance state stays in the card state store).',
    obsidian: { counterpart: '(Obsidian inserts mixed-run embeds as blocks too; container rules are closed-source and not promised)' },
  },
  'embed-slot': {
    purpose:
      'Reading mixed-run inline placeholder (#246): a span emitted by a markdown-it inline rule (the embedAtPosition check, same source as the shared/wikilink scanner) in the inline content of paragraphs/lists/blockquotes/tables — promoted into a reading-embed-mixed in-flow host after the block mounts (since #248 including table td/th cells); when not promoted or not promotable (inside an anchor — nested anchors are invalid DOM; pairing-failure degradation) it renders as placeholder text (body text in the muted description color, keeping the ![[ ]] form recognizable). The placeholder is a span rather than an anchor: it can sit inside link label text without breaking DOM validity, and clicks inside link labels follow the enclosing anchor semantics. Since #248, table-cell embeds containing an escaped pipe produce their placeholder via the in-cell decoded re-parse (data-vsidian-embed-inner in decoded semantics, e.g. B|alias), pairing against the in-cell decoded occurrence scan.',
    states:
      'Promoted (block mounted and the placeholder is promotable — replaced by the in-flow/in-cell host, the span leaves) / placeholder kept (all other forms; rebuilt whenever the block html is rebuilt).',
    dom:
      'Inline content of a block container (p/li/td/th): <span class="vsidian-embed-slot" data-vsidian-embed-inner="raw">![[display]]</span>; attribute values are HTML-escaped and survive the sanitizeReadingDom deep sanitization (data attributes are kept).',
    obsidian: { counterpart: '(Obsidian renders mixed-run embeds directly; there is no placeholder form)' },
  },
  'find-panel': {
    purpose:
      'Floating find panel over the editing area (three-toggle panel since #236, powered by the @codemirror/search engine in external-drive mode): two-column grid layout since 2026-10, matching the native VSCode widget — the left column is the replace-bar expander (full height across rows: as tall as the main row when collapsed, spanning both rows via :has when expanded; no border at rest, the accent ring appears only on focus and stays mutually exclusive with the input focus ring — clicking hands focus back to the input; the icon is a self-drawn SVG from quick-action-icons.py on an embedded glyph layer, rotating 90° with aria-expanded when expanded: > to a downward chevron), and the right column stacks the main row (input, the case/whole-word/regexp toggles, the "n of total / No results" counter, previous/next/close — same order as the native VSCode widget) and the replace row. The three toggles are the find-options single source of truth (shared/findOptions; also consumed by #238 "select next same word") and persist per workspace across sessions; the panel is available in both live and reading views (reading keeps block-level hits and positioning), while the replace entry points are disabled entirely in reading view (2026-10 user decision — the toggle is disabled and grayed out, and Ctrl+H is not consumed).',
    states:
      'The panel DOM is always present; visibility is controlled by .vsidian-find-open (display:none when closed, so probes are unaffected). A lit toggle means the option is on (e.g. Aa lit when match-case is enabled). An invalid regexp shows a red border on the input container (the invalid class marks the input as the state source and :has lifts the coloring onto the container; an empty query is not flagged and shows no red; no crash, counter reads "No results"). An empty query collapses the whole counter area via the -hidden class (display:none — nothing searched yet reserves no "n of total" blank, #241 acceptance revision). Find-in-selection (#241 asset wiring, the native ☰): a panel-local non-persisted state (reset on panel close or entering reading view) — the button is disabled without a user-selection anchor (grayed, hover unresponsive); when on it joins the lit family and matches/navigation/replacement are confined to the range (the range maps through edits and follows user reselection), with the range marked in the body text by a .vsidian-find-selection-range low-emphasis background mark (inactive-selection color, may span lines). The replace-bar toggle is disabled in reading view (grayed via the disabled attribute — the shared hover rule carries a :not(:disabled) guard, and a disabled control cannot take focus so the focus ring never appears). Open/close and toggle interactions are verified by the browser suite along behavior paths.',
    dom: 'Attached inside the editor container (position:relative containing block), below #app; buttons are real <button type="button"> elements (aria-pressed/aria-expanded follow state; aria-label/title from the find.* i18n entries). Since #241 the navigate/close/replace buttons are icon-shaped — the button body shows its light- or dark-theme SVG icon, while the words live solely in aria-label and the hover title; the input border/background/focus ring live on .vsidian-find-inputwrap, which embeds the three toggles at its right edge like the native widget.',
    obsidian: { counterpart: 'None (the Obsidian find widget is an application-level part, not a document styling surface)' },
  },
  'find-options-bar': {
    purpose:
      'The find options bar (#238): a mini floating strip present while a "select next occurrence" session is active — just the three toggle buttons, no search box and no counter (user decision: every Ctrl+D press opens it directly). The button states share the main panel toggle memory (shared/findOptions; aria-pressed in sync); clicking toggles and rebuilds the session with the new options. Non-modal: it never takes editor focus (button mousedown is preventDefault-ed to keep focus), never claims the popup mutex slot, and Esc is consumed once after the find panel (closes the bar only, leaving selections intact). While the main find panel is open it does not appear (the panel toggle buttons blink via .vsidian-find-flash instead); the session end (external selection change / focus loss / Esc / mode switch) fades it out.',
    states:
      'The bar DOM is always present; visibility is controlled by .vsidian-occurrence-bar-open (display:none by default, so probes are unaffected). A lit toggle means the option is on (same lit language as the main panel -active states). The panel toggle blink state is .vsidian-find-flash (a 0.45s opacity pulse animation; it lives on the find-panel buttons, not on the selectors of this entry).',
    dom: 'Attached inside the editor container (same positioning containing block and top-right corner as .vsidian-find; the two appear exclusively); buttons are real <button type="button"> elements (aria-pressed follows state; aria-label/title reuse the find.matchCase / find.wholeWord / find.regexp entries, the container aria-label uses find.optionsBar).',
    obsidian: { counterpart: 'None (the Obsidian Ctrl+D option hint is an application-level part, not a document styling surface)' },
  },
  'find-panel-replace': {
    purpose:
      'The expandable replace bar of the find panel (#236): collapsed by default, expanded via the left-edge toggle (find-panel entry, .vsidian-find-toggle) or Ctrl+H (the findReplace operation); "Replace" replaces the current match and moves to the next one, "Replace All" replaces the whole batch — both are explicit write operations (a single CM6 transaction through the standard write-back chain; one edit.request = one host undo). Replacing is a live-editing capability, disabled entirely in reading view (2026-10 user decision): an open instruction carrying replace does not open the panel (silently ignored), Ctrl+H is not consumed (the registry lists the operation as live-only), and the toggle is disabled and grayed; the live-side expanded state is untouched by reading view and restored as-is when switching back to live (closing the panel ends the session in either mode alike).',
    states:
      'The replace-row DOM is always present; visibility is controlled by .vsidian-find-replace-open (display:none by default; permanently collapsed in reading view, where the toggle is also disabled). The expanded state is observable via FindSessionProbe.replaceOpen.',
    dom: 'Third section inside the panel (.vsidian-find); Enter in the input is a panel-local key (replace next); buttons are real <button type="button"> elements (icon-shaped since #241 — the words live in aria-label/title, i18n entries find.replaceNext / find.replaceAll).',
    obsidian: { counterpart: 'None (the Obsidian replace widget is application-level)' },
  },
  'find-match-highlight': {
    purpose:
      'Matches come from the @codemirror/search engine and are counted and located in the full source text. Live uses direct current-match and viewport match decorations. Reading maps source positions to visible text in mounted blocks: all hits are pale yellow and the current hit orange, including within callouts and blockquotes. Hidden link targets, image attributes, and rendered formula source still count without highlighting unrelated identical visible text. The current block retains .vsidian-reading-find-hit for existing snippets; default rendering adds no block tint or side bar.',
    states:
      'Interactive-state decoration (present only while a find session is open and has hits) — excluded from static probes; hit counting, the current index and positioning are verified by the integration find cases along behavior paths.',
    dom: 'Live: inline decorations inside #app .cm-editor .cm-content; reading: spans around matching text inside #app .vsidian-view-reading. The current block retains .vsidian-reading-block.vsidian-reading-find-hit.',
    obsidian: { counterpart: 'None (Obsidian match highlighting is application-level)' },
  },
  'var-find-highlight': {
    purpose:
      'Four find-highlight variables: --match-background colors all matches (semi-transparent yellow by default); --match-current-background colors the current match (orange by default, shared by both views); --match-current-outline sets its outline. --hit-block-background remains the reading current-block background entry for existing snippets, transparent by default and still effective when explicitly set.',
    dom: 'Consumed by the live match decorations and the reading hit-block rules; defaults are inlined as var() fallbacks in the rules (no root value defined on #app — a snippet overriding at :root takes effect globally).',
    obsidian: { counterpart: 'None (Obsidian highlight colors are application settings, not CSS variables)' },
  },
  'reading-find-source': {
    purpose: 'Reading find feedback for hidden source: when the current match cannot be fully mapped to visible text, keep the rendered content and show its starting source line. Table delimiters, hidden link targets, formulas and comments remain locatable without switching modes. Match counts and order stay unchanged. Source is plain text with no editing or writeback path.',
    states: 'Interactive state, mounted only for hidden or partially hidden current hits. Removed on visible hits, closing find, switching to Live, or disposal. Offscreen anchors hide it; virtual remounts restore it, and resizing repositions it. Fixed positioning leaves paragraph positions, block heights and scroll height unchanged; it never steals find focus, avoids the find panel and flips or shrinks at viewport edges. Long lines show about 320 UTF-16 units near the hit without splitting emoji. Multiline matches show the starting line, with trailing LF represented as \\n.',
    dom: 'Inside #app but outside the reading scroll container. An aside[role=region] contains a header with source-hit, source line/column and read-only labels, followed by pre > code with precise span highlights. No input, textarea, contenteditable or new keyboard action; existing find navigation and close keys apply.',
    obsidian: { counterpart: 'None (Vsidian reading find source feedback)' },
  },

  // ---- 悬停提示（tooltip，#300：统一自绘悬停提示，原生 title 退役）----
  'tooltip-card': {
    purpose: 'The unified self-drawn hover hint card (#300): every hover hint in the editor and settings webviews (operation names, user-content literals like raw TeX or image alt, disabled-state reasons, and keybinding badges). A document-level delegate listens on [data-tooltip] — the native title attribute is retired fleet-wide and a contract scan blocks regressions. Appears after the --vsidian-tooltip-show-delay on hover and immediately on keyboard focus; focusable (tabindex=0) with selectable, copyable text; no buttons or interactive logic. Fixed positioning goes through tooltipGeometry (below-first with above flip, center-first horizontal alignment flipping at viewport edges, clamping) at z-index 10500, above modals so buttons inside popups keep hints; it never claims the popup mutex — visibility is purely pointer/focus driven. The settings webview shares the same mechanism and class names.',
    dom: 'Appended to #app (falling back to body); a persistent singleton whose shown modifier class drives visibility.',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'tooltip-key': {
    purpose: 'A keybinding badge inside the hover hint (#300): operations with shortcuts split into a two-part hint — the name travels in data-tooltip and the keys in data-tooltip-keys (internally \\n-separated), one badge per chord segment. The display connector is the badge form itself, not the common.keySeparator text join.',
    dom: 'Direct children of the .vsidian-tooltip-keys area inside .vsidian-tooltip (an internal layout shell, not a public entry).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-background': {
    purpose: 'The hover hint card background (#300): defaults to the host --vscode-editorHoverWidget-background — light text on a dark card in dark themes and the inverse in light themes, adapting in step with native host hovers. A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-foreground': {
    purpose: 'The hover hint text foreground (#300): defaults to the host editorHover foreground, adapting across themes. A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-border': {
    purpose: 'The hover hint border (#300): defaults to the host editorHover border — a hairline in light themes, nearly none in dark ones, strengthened automatically in high-contrast themes. A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-radius': {
    purpose: 'The hover hint corner radius (#300). A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-font-size': {
    purpose: 'The hover hint font size (#300). A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-max-width': {
    purpose: 'The hover hint max width (#300): longer copy such as error reasons wraps past this bound. A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-key-background': {
    purpose: 'The keybinding badge background (#300): defaults to the host editorHover status-bar tint. A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-key-foreground': {
    purpose: 'The keybinding badge foreground (#300): defaults to the host description foreground. A public variable overridable by CSS snippets.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  'var-tooltip-show-delay': {
    purpose: 'The hover hint show delay in unitless milliseconds (#300): the controller reads it via getComputedStyle; published as a behavioral variable so snippets can tune the pacing.',
    dom: 'Defined on #app (the same-named container in both the editor and settings webviews).',
    obsidian: { counterpart: 'None (Obsidian tooltips expose no customization interface)' },
  },
  "toast-container": {
    "purpose": "Independent lightweight notification channel centered at the bottom of the editor viewport; preserves focus and does not block input.",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    },
    "states": "At most one visible message; independent from host notifications."
  },
  "toast": {
    "purpose": "Local notification card; text wraps without truncating action guidance.",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    },
    "states": "data-severity is neutral, warning or error; animation states are internal."
  },
  "toast-severity": {
    "purpose": "Severity selectors: neutral follows the theme, warning is pale yellow, error pale red; high contrast uses theme foreground and borders.",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-background": {
    "purpose": "Neutral background, follows the current theme",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-foreground": {
    "purpose": "Neutral text color, follows the current theme",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-border": {
    "purpose": "Neutral border, follows the current theme",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-warning-background": {
    "purpose": "Pale yellow warning background, adapted to light/dark and high contrast themes",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-warning-foreground": {
    "purpose": "Warning text color, adapted to light/dark and high contrast themes",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-warning-border": {
    "purpose": "Warning border color, adapted to light/dark and high contrast themes",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-error-background": {
    "purpose": "Pale red error background, adapted to light/dark and high contrast themes",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-error-foreground": {
    "purpose": "Error text color, adapted to light/dark and high contrast themes",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-error-border": {
    "purpose": "Error border color, adapted to light/dark and high contrast themes",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-radius": {
    "purpose": "Notification corner radius",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-font-size": {
    "purpose": "Notification font size",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-padding-inline": {
    "purpose": "Notification horizontal padding",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-padding-block": {
    "purpose": "Notification vertical padding",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-max-width": {
    "purpose": "Maximum width, also clamped by viewport margins",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-viewport-margin": {
    "purpose": "Horizontal viewport margin",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-bottom-offset": {
    "purpose": "Offset from the editor viewport bottom, plus safe area",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-shadow": {
    "purpose": "Notification shadow",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-enter-distance": {
    "purpose": "Upward entrance distance; removed when reduced motion is preferred",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-enter-duration": {
    "purpose": "Entrance animation duration (CSS time)",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-exit-duration": {
    "purpose": "Exit animation duration (CSS time)",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-duration": {
    "purpose": "Neutral display duration in unitless milliseconds",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-warning-duration": {
    "purpose": "Warning display duration in unitless milliseconds",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "var-toast-error-duration": {
    "purpose": "Error display duration in unitless milliseconds",
    "dom": "Defined on #app; the container is a direct child and does not scroll with the document.",
    "obsidian": {
      "counterpart": "None (Vsidian local lightweight notifications)"
    }
  },
  "paste-dialog-overlay": {
    "purpose": "Overlay for the paste-formatting prompt; cancellation creates no edit.",
    "states": "Mounted only when formatting can be converted and prompting is enabled; stale results cannot insert after mode or target changes.",
    "dom": "Direct child of #app, covering the current editor viewport.",
    "obsidian": {
      "counterpart": "None (Vsidian paste prompt)"
    }
  },
  "paste-dialog": {
    "purpose": "Dialog with Keep formatting, Paste text only, Cancel and a Do not show again checkbox; Tab cycles focus and Escape cancels.",
    "states": "Choice applies to this paste; checking Remember saves two preferences only when not cancelled.",
    "dom": "Direct child of .vsidian-paste-dialog-overlay; role=dialog and aria-modal=true.",
    "obsidian": {
      "counterpart": "None (Vsidian paste prompt)"
    }
  },
  // ==== 双链联想候选（#376 T01）====
  'suggestion-list': {
    purpose: 'Standard input suggestion list, anchored to the active editor with internal scrolling.',
    states: 'Mounted when triggered. Removed on acceptance, cancellation, focus loss, mode switch or add-on deactivation.',
    dom: 'Popup under document.body. A plain list is a listbox; when controls are present, the inner .vsidian-suggestion-list is the listbox. Group labels and the empty state are not selectable.',
    obsidian: { counterpart: 'None (Vsidian input suggestions)' },
  },
  'suggestion-item': {
    purpose: 'Standard option with a label, optional icon, subtitle, badge and highlighted matches.',
    states: 'aria-selected=true marks the keyboard selection. Without a selection, Enter and Tab stay with the editor.',
    dom: 'Option in the listbox. The .vsidian-suggestion-label contains .vsidian-suggestion-highlight spans around matches.',
    obsidian: { counterpart: 'None (Vsidian input suggestions)' },
  },
  'suggestion-controls': {
    purpose: 'Suggestion controls: separate search, filters, preview, buttons and keyboard hints.',
    states: 'Shown as requested by the add-on. The active filter has aria-pressed=true; accept buttons are disabled without a highlighted item.',
    dom: 'On the .vsidian-suggestion root. Optional sections: .vsidian-suggestion-search, .vsidian-suggestion-filters, .vsidian-suggestion-preview, .vsidian-suggestion-buttons and .vsidian-suggestion-hints.',
    obsidian: { counterpart: 'None (Vsidian suggestion controls)' },
  },
  "wikilink-suggest-popup": {
    "purpose": "Popup container for wikilink suggestions: anchored at the wikilink fence opening, listing candidates and the real states (searching / no matches / not ready / no folder open; the heading stage additionally distinguishes target-not-found / not-Markdown / read-error, #379 T04; the block stage shares those states and adds the 'inserting block ID' state while an ID-less block acceptance is in flight, #380 T05).",
    "states": "Mounted while the main-body Live cursor sits inside the target field of a closed wikilink [[]] / ![[ ] (file field, or a heading/block anchor field); removed on confirm, Esc, leaving the field or switching mode. Both the heading and block stages query outbound: with an explicit file target the target document is read, and with the file name omitted (empty target) the current document is enumerated - the same-file anchor semantics (revised 2026-10-14; previously the empty target only kept a placeholder hint without reading any document).",
    "dom": "Direct child of document.body (outside #app); role=listbox with the wikilinkSuggest.list.ariaLabel message; never steals editor focus. Two-segment structure: candidates and status rows live in the .vsidian-wikilink-suggest-list scroll region while the fixed .vsidian-wikilink-suggest-hints key-hint bar sits at the bottom; max-height stays on the container (the override example keeps its shape). Positioning: horizontally centered on the caret (8px viewport clamping, falling back to the field start when caret coords are unavailable), vertically attached to the field line and flipped above it when it would overflow the bottom edge.",
    "obsidian": {
      "counterpart": "None (Vsidian wikilink suggestions)"
    }
  },
  "wikilink-suggest-item": {
    "purpose": "Candidate row: in the file stage the file name is the primary text and its folder is right-aligned in a muted tone to disambiguate same-named files; in the heading stage (#379 T04) the heading text is the primary text and the level/line meta is right-aligned in the same muted slot; in the block stage (#380 T05) the first-line snippet is the primary text (an existing id trails as ' ^id' on the same row and ID-less blocks are listed as-is) with the block start line / line-count meta right-aligned; matched ranges are marked by the child .vsidian-wikilink-suggest-hl element (file stage).",
    "dom": "Option rows of the listbox container; child structure: .vsidian-wikilink-suggest-name (file name / heading text / block snippet), .vsidian-wikilink-suggest-dir (folder / heading level-and-line / block line-and-count meta), .vsidian-wikilink-suggest-hl (matched ranges).",
    "obsidian": {
      "counterpart": "None (Vsidian wikilink suggestions)"
    }
  },
  "wikilink-suggest-item-active": {
    "purpose": "Keyboard-highlighted row (the Enter/Tab confirmation target): moved with arrow keys, auto-lands on the first item for non-empty queries, no highlight for empty queries.",
    "states": "A modifier class on the same element as .vsidian-wikilink-suggest-item; aria-selected=true is kept in sync.",
    "dom": "Modifier class on a candidate row (not a separate node).",
    "obsidian": {
      "counterpart": "None (Vsidian wikilink suggestions)"
    }
  },
  "wikilink-suggest-status": {
    "purpose": "Status row: textual presentation of real states - searching, no matching files, index not ready, no folder open, 'index still updating (partial results)' and the pagination hint (#377 - 'N more, press ArrowDown to load more'); not confirmable, never writes to the document.",
    "states": "Switches with query results and index readiness; can coexist with candidate rows (usable items remain listed while the index is still building); appends a remaining-count row at the list tail when the match total is not exhausted (#377 load-more hint).",
    "dom": "Direct child rows of the list scroll region (.vsidian-wikilink-suggest-list), not option semantics - status rows are not confirmable.",
    "obsidian": {
      "counterpart": "None (Vsidian wikilink suggestions)"
    }
  },
  "wikilink-suggest-hints": {
    "purpose": "Bottom key-hint bar (acceptance feedback 2026-10-06): hints the advanced keys still available in the current stage - three segments in the file stage (# links a heading, ^ links a text block, | sets display text), two in the heading stage (# already consumed), only | in the block stage; muted small text, never scrolls with the list and is never confirmable.",
    "states": "Segment count switches with the session stage; coexists with candidate and status rows (also present for no-result and loading states).",
    "dom": "Last direct child row of the container (outside the .vsidian-wikilink-suggest-list scroll region); one child span per key hint; separated from the item body by a 1px solid border-top.",
    "obsidian": {
      "counterpart": "None (Vsidian wikilink suggestions)"
    }
  },

  // ---- 标题折叠（heading-fold，9 条，#414 T03）----
  "fold-gutter": {
    "purpose": "Carrier column for the heading-fold arrow (#414 T03): a custom CM6 gutter that stays at zero width (its markers are absolutely positioned out of flow, taking no share of the .cm-gutters inline width) - hover show/hide and the collapsed-state always-on arrow cause zero layout shift, and the readable-line-width whole-group centering contract [.cm-gutters + gap + .cm-content] is preserved. With the line-number column on or off, the arrow always reaches into the existing gap between the line numbers and the body text.",
    "dom": "Last column inside .cm-gutters (after the line-number column); its .cm-gutterElement row cells host the arrow buttons.",
    "obsidian": {
      "counterpart": "None (Obsidian fold controls ship with its editor theme, no public customization hook)"
    }
  },
  "fold-arrow": {
    "purpose": "Gutter fold-arrow button (#414 T03): the folding entry at the gutter position of foldable heading lines - a downward chevron (click to fold); hidden by default via visibility (no interference and not clickable until hovered, mirroring VSCode's default alwaysShowFoldControls=off), shown when hovering the editor's left edge arms the state (.vsidian-fold-hover) or always shown in the collapsed state (.vsidian-fold-arrow-collapsed). Accessibility mirrors the code-card buildFoldButton precedent: aria-label + aria-expanded + data-tooltip hover word, with the keybinding badge on the structured data-tooltip-keys channel.",
    "states": "Unfolded: visible under the hover-armed class (downward chevron, click folds); collapsed: always visible and pointing right (-collapsed modifier, click unfolds). Show/hide goes through visibility (no layout effect).",
    "dom": "A button inside a .vsidian-fold-gutter row cell, absolutely positioned (left: 100% reaching into the gap, vertically centered on the line block); the SVG chevron shares the code-card fold button's stroke.",
    "obsidian": {
      "counterpart": "None (Obsidian fold controls have no public customization hook)"
    }
  },
  "fold-arrow-collapsed": {
    "purpose": "Collapsed-state arrow modifier (#414 T03): the arrow of a folded heading is always shown (independent of hover arming) and points right (chevron rotated -90deg), click to unfold - the standing discoverable entry for 'already folded'.",
    "states": "Always visible while folded; removed on unfold.",
    "dom": "A modifier class on .vsidian-fold-arrow (same button).",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "fold-hover": {
    "purpose": "Hover-reveal arming class (#414 T03): applied to .cm-editor while the pointer is left of the body column's left edge (line-number column plus the gap, same judgement for both line-number on/off states), driving the unfolded arrows' visibility; leaving the editor disarms it. The reveal switch of VSCode's default fold-control policy.",
    "states": "Toggles in real time with pointer movement (foldHoverArmed pure-function judgement); collapsed arrows do not depend on it.",
    "dom": "Modifier class on the .cm-editor container.",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "fold-ellipsis": {
    "purpose": "Collapsed-state ellipsis placeholder (#414 T03): the placeholder widget of the folded range's Decoration.replace (VSCode's fold '...' preview marker, Obsidian's '...' alike), a standing inline hint at the heading line's end that folded content lives here; click unfolds the section. Division of labor with the always-on arrow: the arrow lives in the gutter (structural-operation mental model), the ellipsis inline (content-hint mental model). Accessibility mirrors the arrow (aria-expanded=false + hover word + keybinding badge).",
    "states": "Materialized at the heading line's end while folded; removed with the decoration on unfold.",
    "dom": "A button inside the heading line's .cm-line (materialized replace widget, events swallowed - CM6 does not treat clicks as body-text clicks).",
    "obsidian": {
      "counterpart": "None (Obsidian's fold ellipsis is an editor built-in presentation)"
    }
  },
  "fold-arrow-reading": {
    "purpose": "Reading-mode heading fold-arrow button (#419): after the reading view consumes the Live fold state set, the folding entry that appears on hover over foldable heading blocks - a downward chevron (click folds); in the collapsed state it is always shown and rotated right (driven by the block-level -collapsed modifier, click unfolds). The look shares provenance with the Live arrow (same --vsidian-fold-arrow-* variable family and chevron stroke, DOM via the createHeadingFoldControlButton factory); the click callback toggles the Live StateField (reading and Live share one fold state set).",
    "states": "Unfolded: shown on heading-block hover (CSS :hover driven - reading mode has no gutter arming band); collapsed: always shown pointing right (.vsidian-reading-fold-collapsed block modifier). Show/hide goes through visibility (no layout effect).",
    "dom": "A button as the first child of h1..h6 inside the heading block, absolutely positioned (right:100% reaching into the container's --vsidian-content-padding-inline whitespace band, vertically centered on the heading line); the heading element is the positioning context (driven by the foldTarget block marker).",
    "obsidian": {
      "counterpart": "None (Obsidian's reading-view fold controls follow its built-in theme)"
    }
  },
  "fold-collapsed-reading": {
    "purpose": "Reading-mode collapsed-heading block modifier (#419): the block-level marker of a folded heading - drives the always-shown right-pointing arrow and the standing ellipsis placeholder; re-established with the mount decoration after block remounts (viewport recycling / scroll-window shifts).",
    "states": "Present while folded; removed on unfold (the rebuilt block carries no such class).",
    "dom": "A modifier class on .vsidian-reading-block.vsidian-reading-fold-target (same block element).",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "fold-ellipsis-reading": {
    "purpose": "Reading-mode collapsed-heading trailing ellipsis placeholder (#419): the standing 'folded content lives here' hint on a folded heading (click unfolds), shaped like the Live ellipsis (same --vsidian-fold-ellipsis-color variable, inline append does not push the heading text); blocks inside the folded range drop out of the visible sequence entirely (block-level filtering, not inline hiding).",
    "states": "Materialized inline after the heading text while folded; removed with the decoration on unfold.",
    "dom": "A button as the last child of h1..h6 inside the folded heading block (inline-block).",
    "obsidian": {
      "counterpart": "None (Obsidian's reading-view fold hint is a built-in presentation)"
    }
  },
  "var-fold-arrow-color": {
    "purpose": "Arrow color (#414 T03): defaults to the line-number foreground family (shared gutter-area look); light/dark themes adapt through the host variables.",
    "dom": "Defined on #app.",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "var-fold-arrow-hover-color": {
    "purpose": "Arrow hover feedback color (#414 T03): defaults to the line-number active foreground family, an immediate confirmation of clickability on hover.",
    "dom": "Defined on #app.",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "var-fold-arrow-width": {
    "purpose": "Arrow area width (#414 T03): the out-of-flow button's footprint width (default 16px) - the arrow reaches into the gap between the line-number column and the body text (ln-gap + content padding baseline), never taking part in inline width distribution.",
    "dom": "Defined on #app.",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "var-fold-ellipsis-color": {
    "purpose": "Ellipsis placeholder color (#414 T03): defaults to the host descriptive foreground (muted, not competing with body text for attention).",
    "dom": "Defined on #app.",
    "obsidian": {
      "counterpart": "None"
    }
  },
  "git-gutter": {
    "purpose": "Column for Git changes in the main live editor. It does not contribute to the body column width.",
    "states": "Mounted only when Show line-level Git changes is on. Not mounted in reading, embeds, or hover previews.",
    "dom": "Zero-width column inside .cm-gutters before the heading-fold gutter, after .cm-lineNumbers when present.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "git-gutter-marker": {
    "purpose": "Positioning container for the visible line block. It combines changes across source lines when content is folded or replaced.",
    "states": "data-line and data-end-line are the inclusive, 1-based source line range.",
    "dom": "Absolutely positioned inside a .cm-gutterElement in .vsidian-git-gutter; takes no width.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "git-gutter-bar": {
    "purpose": "Added or modified bar. It widens on hover without moving the body.",
    "states": "data-kind is added or modified; data-layer is unstaged (solid) or staged (striped). The unstaged bar is in front when both layers are present, leaving the staged stripes visible along the side.",
    "dom": "Child of .vsidian-git-gutter-marker, with space for a triangle at each occupied edge.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "git-gutter-deletion-slot": {
    "purpose": "Hit area and unified data-tooltip anchor for deletion triangles.",
    "states": "data-edge is top for deletion before the first line, bottom otherwise. Both layers share the same anchor when they coincide.",
    "dom": "At the top or bottom edge of .vsidian-git-gutter-marker.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "git-gutter-deletion": {
    "purpose": "SVG deletion triangle, separate from the added or modified bar.",
    "states": "data-layer is unstaged (solid) or staged (outline). When both layers coincide, the solid triangle sits inside the outline.",
    "dom": "SVG inside .vsidian-git-gutter-deletion-slot.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "var-git-gutter-added": {
    "purpose": "Color for unstaged added lines. Defaults to --vscode-editorGutter-addedBackground.",
    "states": "Solid bar.",
    "dom": "Defined on #app; can be overridden within the main live gutter.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "var-git-gutter-added-staged": {
    "purpose": "Color for staged added lines. Defaults to --vscode-editorGutter-addedSecondaryBackground; falls back to --vsidian-git-gutter-added if unavailable.",
    "states": "Striped bar.",
    "dom": "Defined on #app; can be overridden within the main live gutter.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "var-git-gutter-modified": {
    "purpose": "Color for unstaged modified lines. Defaults to --vscode-editorGutter-modifiedBackground.",
    "states": "Solid bar.",
    "dom": "Defined on #app; can be overridden within the main live gutter.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "var-git-gutter-modified-staged": {
    "purpose": "Color for staged modified lines. Defaults to --vscode-editorGutter-modifiedSecondaryBackground; falls back to --vsidian-git-gutter-modified if unavailable.",
    "states": "Striped bar.",
    "dom": "Defined on #app; can be overridden within the main live gutter.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "var-git-gutter-deleted": {
    "purpose": "Color for unstaged deleted lines. Defaults to --vscode-editorGutter-deletedBackground.",
    "states": "Solid triangle.",
    "dom": "Defined on #app; can be overridden within the main live gutter.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
  "var-git-gutter-deleted-staged": {
    "purpose": "Color for staged deleted lines. Defaults to --vscode-editorGutter-deletedSecondaryBackground; falls back to --vsidian-git-gutter-deleted if unavailable.",
    "states": "Outlined triangle.",
    "dom": "Defined on #app; can be overridden within the main live gutter.",
    "obsidian": {
      "counterpart": "None (Vsidian Git change indicators)."
    }
  },
}

/**
 * 按目标语言应用条目英文覆盖（参数化取词，覆盖表由调用方传入）：
 * - lang 非 en 开头（或条目无覆盖）→ 原样返回同一引用（中文基准零开销）；
 * - 有覆盖 → 字段级 merge 生成新条目：覆盖字段用英文，其余字段（含不译
 *   字段与 obsidian.support）回退中文基准；不原地改写入参。
 */
export function applyStyleContractEntryOverride(
  entry: StyleContractEntry,
  lang: string,
  overrides: Readonly<Record<string, StyleContractEntryOverride>>,
): StyleContractEntry {
  if (!lang.startsWith('en')) return entry
  const override = overrides[entry.id]
  if (!override) return entry
  return {
    ...entry,
    ...(override.purpose !== undefined ? { purpose: override.purpose } : {}),
    ...(override.states !== undefined ? { states: override.states } : {}),
    ...(override.dom !== undefined ? { dom: override.dom } : {}),
    ...(override.deprecated !== undefined ? { deprecated: override.deprecated } : {}),
    ...(override.removed !== undefined ? { removed: override.removed } : {}),
    ...(override.obsidian !== undefined
      ? { obsidian: { ...entry.obsidian, counterpart: override.obsidian.counterpart } }
      : {}),
  }
}
