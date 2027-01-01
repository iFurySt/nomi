# Desktop design baseline imported from AIFi

2026-10-18: this is the source application's design reference, retained under
LICENSE.aifi. Its investment-specific product scope and AIFi branding describe
the source baseline. Nomi's current positioning is defined in
[personal workbench](../product-specs/personal-workbench.md); use this reference
for the inherited desktop layout, tokens, interaction and component behavior.

# Design System Inspiration of AIFi

Reference review: 2026-10-12; shell refined from user screenshots on 2026-10-13.
Apply this system to the shared React renderer.

## 1. Visual Theme & Atmosphere

A quiet investment research workspace: white canvas, a soft neutral sidebar,
clear typography, rounded inputs, and compact research cards. Combine ChatGPT's
conversation-first shell with Rallies' agents and financial activity surfaces.
Use AIFi's own navigation, copy, icons, and data; this is a style application.

Observed in the supplied Codex desktop and ChatGPT Web screenshots: a neutral
outer frame wraps the left tool rail and native desktop toolbar. A single inset
rounded panel contains the sidebar and white document canvas. Desktop places
traffic lights and back/forward controls outside that panel; Web uses its own
browser chrome. Apply this hierarchy to AIFi without copying private screenshot
content. Exact dimensions below are AIFi choices.

Observed: ChatGPT's public desktop shell has a 260px sidebar, system sans-serif
text, a 24px regular empty-state heading, dark pill actions, and generous space.
Rallies' Agents route, inspected through the user's Chrome Default profile, uses
a narrow icon rail, a compact toolbar, a centered agent-creation hero, and three
columns of popular agent cards. Cards have thin neutral borders, colored circular
icons, short descriptions, and compact metadata. Private account data was not
used as a design reference.

Sources: [ChatGPT](https://chatgpt.com/),
[Rallies Agents](https://rallies.ai/agents), and
[public Agents screenshot](https://rallies.ai/features/agents).
The adjacent DESIGN.md collection informed this document's structure, not a
third product's branding. Values below are AIFi choices unless marked observed.

## Workspace icons

Use OpenAI Apps SDK UI for desktop, web and Duo reader actions. Import
from `packages/ui/src/components/icons.ts`. Check the actual drawing and use the
same icon for each action across navigation, menus, search and keyboard hints.
Primary navigation uses `--ui-nav-icon` (18px) and leading menu icons use
`--ui-menu-icon` (16px). Preserve the original button dimensions and names.
Use separate Pin and PinFilled drawings for the two states. Keep the Nomi mark,
user artwork, channel logos and native controls. Keep specialist fallbacks in
the catalog only where the SDK lacks an equivalent, such as rich text, cropping
or formula tools. Avoid direct Lucide imports and custom redrawings in views.

The [toolbar comparison](typography/toolbar-icons.html) shows Share and
Messaging at 16px in 32px buttons. The reader uses the same Share drawing
at 19pt in a 44pt attachment button. The standalone web reader ships its own
license notice and the offline reader includes the notice in its bundle.

The [Apps SDK UI icon set](https://github.com/openai/apps-sdk-ui/blob/main/src/Icons.mdx)
is available under the [MIT license](https://github.com/openai/apps-sdk-ui/blob/main/LICENSE).
To add an icon, export the upstream name or an alias from the OpenAI block of
the catalog, then run `node scripts/sync-openai-icons.mjs` from the repo root.
An optional local npm tarball path supports offline regeneration. The script
checks the pinned SHA-512 digest before reading the paths, preserves view boxes
and uses currentColor for both themes. Update the version and digest together
when upgrading. Commit the generated TSX and license. Vite copies the notice
from `apps/web/public/licenses` to the renderer included in desktop builds.
Regular builds do not fetch the SDK.

## Shared hover hints (2026-12-25)

Use `HintButton` for a plain button with a macOS hint and `Tooltip` around an
existing menu trigger. Both live in `components/Tooltip.tsx`. Pass the current
workspace binding so the key badge and accessible shortcut stay in sync.
Keep editor commands local to the editor.

On macOS, single-icon toolbar controls have circular hover backgrounds. The
34px title-bar targets contain 28px circles, or 32px for the sidebar toggle.
A one-line hint is 30px high with 13px type, an 18px line height and a
translucent shortcut badge. Downward hints sit 1px from the hit box. All
other directions use a 4px gap. Other platforms retain the 12px corner
radius, 8px × 12px padding and 4px gap. Radix handles positioning, collision
avoidance and Escape. Disable hints while the action menu is open.

Default hints open after 200ms or on keyboard focus. Hover-only controls
such as New note, updates and the account avatar require 500ms and suppress
hints on focus restoration. Hints close immediately on pointer leave.
Adjacent shape and line choices must never overlap during rapid pointer movement.
Both creation and selected-shape palettes reuse the same hint. Keep menus separate
from non-interactive hints.

## 2. Color Palette & Roles

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| frame | #F9F9F9 | #161616 | Outer application chrome |
| frame-border | #EFEFEF | #363636 | Inset workspace outline |
| canvas | #FFFFFF | #191919 | Main page |
| sidebar | frame on desktop, #FCFCFC on Web | frame on desktop, #212121 on Web | Navigation |
| panel-divider | frame-border | border | Sidebar boundaries, settings cards and row dividers |
| panel-divider-active | #CBCACB | border 65%, muted 35% | Sidebar resize handle on keyboard focus, also on hover and drag outside the macOS app |
| sidebar-selected | #EDEEEF | #303032 | Selected sidebar item, including document row actions |
| surface | #FFFFFF | #242424 | Cards and dialogs |
| surface-muted | #F5F5F5 | #2C2C2C | Resting chips and inset areas |
| interaction-hover | text at 6% | text at 6% | Shared neutral hover, open and highlighted controls |
| text | #202020 | #ECECEC | Main text and headings |
| secondary | #636363 | #B5B5B5 | Descriptions |
| muted | #777777 | #A0A0A0 | Metadata |
| border | #E8E8E8 | #393939 | 1px separators |
| primary | #202020 | #ECECEC | Primary action background |
| on-primary | #FFFFFF | #202020 | Primary action text |
| positive | #217A54 | #83CCA7 | Positive movement and active status |
| positive-soft | #EDF6F0 | #263A2F | Positive badge background |
| negative | #B34C47 | #EC9C97 | Negative movement |

No decorative gradients, blue navigation rails, or colored page backgrounds.
Use green and red for financial direction or explicit states, paired with text.
Chart colors are semantic; they do not indicate recommendations.

## 3. Typography Rules

### Nomi desktop

Use [desktop-metrics.css](../../packages/ui/src/desktop-metrics.css) for the shared
Electron and web renderer. Default navigation uses 13px text on a 20px line, with
28px rows and 2px between rows. In macOS windows with a
fine pointer, the Notes and Canvas sidebar uses 14px text on a 20px line,
30px rows and 1px gaps. On macOS, manuscripts use 15px text on a 24px line
and a 28px title on a 32px line at all window widths. Web and other desktop
platforms keep 16px text on a 25px line and a 28px title (24px on narrow
screens). The maximum text column is 656px. Each Return in ordinary prose
writes one LF. Two LFs leave a full editable row between the two lines.
Keep the extra 16px gap only between independent prose blocks. Use the [shared type scale](../../packages/ui/manuscript-metrics.mjs)
and run `pnpm typography` for desktop, Duo and the [comparison table](../generated/manuscript-metrics.md).
The macOS app uses DM Sans for interface labels and numbers and DM Sans
Bold for the Nomi wordmark. Manuscript titles, headings and body text use
Spectral as on Duo, including protected Markdown. The macOS manuscript keeps
88% ascent and 20% descent for the native caret across all four Spectral faces.
Web and other desktop platforms keep Spectral
throughout. Use PingFang SC for Chinese on macOS. The shared renderer bundles
both fonts and their OFL notices locally.
See [the current desktop type scale](../UIUX_REFERENCE.md#桌面字体) for the
full hierarchy. The following font family and hierarchy describe the AIFi baseline.

### Font Family

- Primary: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif.
- Secondary: same family; no remote font dependency.
- Monospace: ui-monospace, SFMono-Regular, Menlo, monospace.
- Enable tabular figures on prices, percentages, dates, and summary values.

### Hierarchy

| Role | Size | Weight | Line height | Tracking |
| --- | --- | --- | --- | --- |
| Page hero | 32px | 550 | 1.25 | -0.9px |
| Chat welcome | 30px | 500 | 1.3 | -0.7px |
| Section heading | 18px | 600 | 1.4 | -0.3px |
| Card title | 15px | 600 | 1.45 | -0.15px |
| Body | 14px | 400 | 1.6 | normal |
| Navigation and button | 14px | 500 | 1.4 | normal |
| Metadata | 12px | 400 | 1.5 | normal |

## 4. Component Stylings

### Buttons

Primary: dark pill, 36–40px high, 16px horizontal padding. Secondary:
transparent or surface fill, 1px border, same height. Icon buttons: 32–36px
square, 8px radius, muted text, named accessible label. Hover uses the shared `--interaction-hover` token (6% text tint over the current
surface); keyboard focus uses the same neutral feedback with no outline. Disabled
buttons keep a clear disabled appearance.

### Cards & Containers

Research cards: 1px border, 16px radius, 20px padding, no resting shadow.
Hover may strengthen the border but must not move the card. Two columns of
agent cards on wide screens, one on smaller screens. Financial data tables use
row separators, aligned numbers, and a horizontally scrollable inner wrapper.

### Inputs & Forms

The prompt composer is a rounded 20px bordered surface with a 16px textarea and
a bottom toolbar. Never place the placeholder over a label required to operate
a dialog form. Textareas support keyboard submission and multiline entry.
Selected ticker chips are small outlined pills. Forms show validation inline.

### Navigation

The current Nomi desktop shell shares a single resizable sidebar across Notes and Canvas.
The following stock navigation describes the earlier AIFi layout. Stocks, Chat, Agents,
Watchlist, Portfolio, and Library live only in that single column; Settings
lives in the avatar popup. Stocks is the starting route. The inner sidebar
contains searchable stock rows with ticker/security name and exchange label, never a second
app menu. A visible toolbar control collapses/restores it. Keep the avatar at
the rail bottom. Use the selected original three-part symbol and the exact wordmark AIFi. The
shared alpha mask inherits the theme foreground; rail marks are 32px, compact
marks 24px. Use the dark rounded tile for native/browser app icons. Do not reuse
reference product logos. See [brand assets](packages/ui/src/assets/brand/README.md).

### Badges / Tags

Neutral tags: 11–12px text, 6px radius, muted background. Active badge: small
green dot plus text on positive-soft. Paused badge: neutral. Mark the workspace
as demo data in the shell; name simulated checks explicitly as previews.

### Links / Interactive States

Interactive text inherits the main color, with underline on hover when needed.
Use real buttons for actions and links for navigation. Dialogs and menus must
support Escape, keyboard traversal, focus containment, and focus restoration.
Use Radix primitives for those behaviors, not a large visual component library.

## 5. Layout Principles

### Page Composition

- The Nomi sidebar defaults to 260px and respects stored widths. On macOS
  the brand is a static label without a tooltip or navigation action.
  Workspace search sits beside it. Place New note
  and Canvas above the Notes group, with a 16px gap. Reserve the bottom 48px
  for the account menu. On macOS the full row opens the menu, which
  includes Settings even when signed out. When collapsed, the sidebar still offers both
  actions on left-edge hover. The search shortcut remains available.
- For macOS notes, pair the 20px Sparkles icon with a 40px circular surface
  and a 44px hit target. Keep the launcher 20px from the bottom and right
  edges. Preserve a visible focus ring for keyboard navigation.
- Show the Notes disclosure, note search and creation controls on hover and
  keyboard focus. Keep the collapsed chevron visible. Persist group visibility
  independently of each subtree, the full sidebar and document history.
- The 40px draggable toolbar reserves 88px for native controls in the split macOS layout.
  Interactive buttons are excluded from dragging. The sidebar toggle uses a
  16px Sidebar icon with a 13.3 × 11.5px outline inside a 34px square button.
  On macOS, keep its center at (105px, 20px) throughout collapse and expansion.
  Slide the full-width tree and account footer together over 200ms while the
  main pane resizes. Skip motion for reduced motion and manual resizing.
  On macOS, keep the top corner aligned with the open sidebar down to its
  minimum width of 240px. Dragging 24px farther left collapses the sidebar.
  Drag back to 240px before release to reopen it. Other desktop platforms
  switch to a continuous toolbar below 208px. In a split toolbar the breadcrumb
  starts 16px inside the main pane.
  Use a 10px radius for the macOS document rows described above,
  9px for other navigation rows and 14px for dropdowns.
  Notes supply their document breadcrumb here through `WorkspaceTitle`; do not
  repeat it inside the writing pane. Only custom document icons appear in this
  breadcrumb. A reserved, subtle breathing dot follows the path while saving,
  and disappears on success; save errors retain their explicit retry notice.
- Web: 8px top gap, no desktop window toolbar; a 52px page toolbar lives inside
  the main panel with sidebar toggle, page title, search, and theme.
- Agents: short functional heading, natural-language composer, template chips,
  agent filters, agent cards, and a compact recent-update feed.
- Research: centered welcome and composer; after submission show a conversation
  and an explicitly illustrative response with evidence-shaped sections.
- Watchlist: compact ticker list, sparklines, and local add/remove controls.
- Portfolio: illustrative allocation chart and position table.
- Library: reusable skill categories and mock report previews.
- Settings: category sidebar and centered grouped rows for Appearance,
  Data sources, Sync, Storage; short labels and neutral switches.

### Spacing System

Use 4, 8, 12, 16, 20, 24, 32, 40, and 48px. Keep long descriptions within 65ch.

### Grid & Container

Main content max-width: 1040px; chat reading width: 760px. Desktop horizontal
padding: 40px, tablet: 24px, mobile: 20px. Keep primary controls within the main
reading column instead of stretching them across the whole screen.

### Section Rhythm

Hero to composer: 24px. Composer to content: 32px. Card gaps: 16px. Data sections:
28–32px. Reserve whitespace for hierarchy, not giant marketing hero artwork.

### Border Radius Scale

8px: navigation and menus. 12px: small panels. 16px: cards. 20px: composer and
dialogs. 999px: pill buttons and ticker chips.

### Workspace Menu

The stock heading selects All US listings, S&P 500, Nasdaq-100 or My watchlist;
the selected collection replaces the heading label with its actual filtered count.
Keep provider names in Settings, snapshot dates compact and incomplete coverage
explicit. Built-in definitions have no user edit/rename/delete controls. Hide
vertical scrollbar chrome while preserving normal scrolling; horizontal table
wrappers retain their own scroll affordance.

Keep the sidebar focused on stock selection; chats remain selectable inside
Chat. Center 64px icon+text buttons in the 76px rail with equal 6px side margins;
keep no extra gutter before the inset panel. The bottom account control uses a
44px trigger and 36px avatar: a person icon before sign-in, verified name initial
after connection. Its 272px popup uses 6px padding, a 14px radius and 30px desktop
rows. Before sign-in use the identity area itself as Sign in to Nomi;
after connection show the Nomi email, with a static identity header and a direct Log out menu item. No account dialog or device UI is shown. Signed-out identity opens website sign-in in the default browser, returning via App Link; there is no Account settings category.
ChatGPT connection and official usage are separate, inside Settings → ChatGPT;
show no unverified remaining percentage. Theme lives in the toolbar/Appearance.
Command/Ctrl+, opens Settings and dismisses an open account menu. At mobile widths move the same avatar menu into the page toolbar;
avoid duplicating sidebar footers. Menus support keyboard navigation, Escape,
outside dismissal, and focus return. All controls suppress browser/default focus
outlines. Keyboard focus uses the existing neutral hover background, text,
underline, or form-border treatment. Keep Tab navigation, focused inputs, menu
selection, and Escape focus return. Never add blue outlines or ring utilities to
individual components.

## 6. Depth & Elevation

| Level | Treatment | Use |
| --- | --- | --- |
| Flat | Background and border only | App shell and cards |
| Floating | 0 8px 30px rgba(0,0,0,.08) | Menus |
| Modal | 0 20px 70px rgba(0,0,0,.16), dim backdrop | Forms and search |

Respect reduced motion. Default transitions: color/background 140ms; panel
entry 160ms. Never animate prices or imply a live market feed.

## 7. Do's and Don'ts

### Do

- Use thin separators, limited color, and short explanatory copy.
- Make every primary action work locally and persist useful demo changes.
- Keep demo status visible and distinguish previews from real execution.
- Share the renderer between browser and Electron.
- Keep desktop drag regions separate from buttons and input fields.

### Don't

- Add cloud login, fake broker connection success, or fabricated live quotes.
- Put technical runtime details into routine investment flows.
- Mix saturated dashboard themes, decorative gradients, or stock imagery.
- Add a second desktop component tree or duplicate this design system.

## 8. Responsive Behavior

The desktop main window has a minimum size of 480 × 600px. Notes and Canvas
automatically collapse the left sidebar at 720px or below. Above 720px they
restore an automatically collapsed sidebar and respect manual closure. Users
can reopen the sidebar while narrow. The next crossing from wide to narrow
collapses it again. Web keeps its drawer at 600px and below. Settings uses
its own navigation. See the [window comparison](typography/index.html#sidebar).

Inferred AIFi adaptation: below 900px use a collapsible sidebar drawer and one
column of agent cards. Below 600px reduce hero type to 26px, stack settings
controls, and let chip rows wrap. Touch targets should be at least 40px.
Below 600px hide the outer tool rail, keep an 8px inset and a 12px workspace
radius, and retain drawer navigation in the page toolbar. The body never scrolls;
main content and financial table wrappers scroll inside the workspace.
Tables scroll inside their panel without causing page overflow. Dialogs retain
20px viewport margins; detail drawers become full-width on mobile.

Provide light and dark themes using the same tokens. The reference review used
light surfaces; AIFi's dark palette is an inferred complementary implementation.

## 9. Agent Prompt Guide

- Primary colors: neutral white/charcoal; green and red only for state/data.
- Key type rules: system sans, 14px body, 32px hero, tabular numeric values.
- Core components: thin borders, 16px cards, 20px composer, dark pill action.
- Page structure: outer chrome surrounds an inset sidebar/document panel;
  Stocks is the entry; the rail owns global navigation.
- Short prompt: Build a local investment research workspace with ChatGPT's
  readable shell and Rallies' agent/update organization. Follow these tokens,
  use original AIFi content, and implement all visible primary actions locally.

Validation note (2026-10-13): reviewed the rendered app in Chrome at desktop and
390px mobile widths, plus the actual Electron renderer. Keep financial tables
inside a scroll wrapper, wrap long user text, provide 40px mobile controls, and
restore the opening control's focus after dialogs. Still screenshots disable
motion so transient navigation colors are not mistaken for final states.

## 10. Product Copy

- Use short, functional titles and action labels. Add help only when it changes
  what the user should do; avoid automatic page subtitles and repeated summaries.
- Keep one visible Demo entry in the toolbar, with details available on demand.
  Label financial examples and sample replies where their provenance matters.
- Keep roadmap, provider eligibility, repository paths, implementation details,
  and development conversations in repository docs, outside routine product UI.
- Errors explain the impact and recovery action. Destructive confirmations name
  what will be removed or replaced.
- Seed copy can improve for new workspaces; never rewrite saved user content or
  conversations to enforce a new writing style.

## 11. Stock Detail Page

Reference reviewed on 2026-10-13 through Chrome Default / OBU: Rallies AAPL has
six underline tabs, a three-column Chart view, and Financials with a Metrics
selector plus Quarter/Yearly controls. Missing-data layouts and responsive
rearrangement below are AIFi choices.

- Reuse the shared frame, rail, stock sidebar, avatar, and native toolbar.
- Company header: compact company mark, name and ticker/exchange on one row,
  with the Watchlist toggle aligned right. Use the global Command/Ctrl+K search
  instead of a second company-page search. Separate this header from the tabs
  with a thin border; wrap identity metadata only on narrow screens.
- Six main tabs: Chart, Financials, Funds, Politicians, Insiders, Analyst. Tabs
  are 15px/500, selected 600 with a 2px underline and 40px minimum height.
  Filings is a Financials view; no separate Overview tab.
- Chart: quote/company/analyst/earnings column; metrics/peers column; wide
  daily price/volume chart followed by Digest and recent filings. Thin vertical
  dividers separate columns. Quote is 32px; metrics use tabular figures.
- At content widths below 1,000px move metrics below identity beside the chart;
  at 700px and below keep quote, About, Analyst and Earnings together before
  metrics/Peers and the price chart. Tabs and tables scroll internally.
- Chart controls: 1M/3M/1Y/2Y and Line/Candle; hover/keyboard details use the same
  persisted daily OHLCV observations. SVG dimensions follow rendered width to keep
  labels legible. Use a compact dark crosshair tooltip for session date, OHLC and
  volume; the footer stays static. Render every session in calendar ranges, without
  dropping volume/candle bars. Line and candle modes use appropriate value bounds.
- Financials: Metrics/Income/Balance/Cash flow/Filings selector, Quarter/Yearly,
  period/unit labels, sparse tables. Fixtures say Sample financials.
- Funds, Politicians, Insiders: relevant summary metrics, filters, disclosure
  table, concise empty state. Analyst: targets, unmarked rating scale, rating table.
  Unsupported values stay an em dash; no fictional holdings/trades/ratings/news.
- Short missing-data copy replaces explanatory roadmap text. Unknown tickers can
  be bookmarked but have no invented company, exchange, quote, or financials.
- All hosts use one React implementation; the former standalone preview is an
  entry link. Preserve neutral keyboard focus and native window controls.

Detailed scope: [stock page design](docs/design-docs/stock-research-page.md).

### Financial Statements

Financials uses a compact heading/source chip, a 230px comparison plot, a view
selector and Quarter/Yearly toggle. Start with quarterly history when available;
annual-only issuers display available annual data. Use up to 20 collected
quarters/ten annual period ends, showing exact source dates rather than inferred
fiscal labels. SEC and vendor-standardized dates must remain distinguishable.

A 13-row summary precedes expandable Income statement, Balance sheet, Cash flows,
Comprehensive income, Key performance indicators and Derived metrics groups.
Keep missing source concepts as em dashes with optional explanations. Preserve
Corporate actions and Filings views. Metric columns stay fixed while dates scroll
horizontally; expanded groups preserve the scroll position.

Row controls select up to three comparable series; a different unit replaces the
selection. Shares, dollars, per-share values and percentages must not share one
scale. Keep all available period bars, signed zero baselines, endpoint labels,
neutral/green series and red losses. A bounded dark tooltip follows the crosshair
with dates/values, including keyboard inspection. Calculated cells carry an
asterisk and inspectable source/filing/calculation details; missing operands are
never replaced with zero. Keep custom KPIs and historical valuation unavailable
until a real, coherent source exists.

### Fund Ownership

Funds pairs a selectable reported-share ring with a sticky-name quarterly table.
Keep the tracked-manager denominator explicit; separate vendor-wide aggregates
from sampled holders. A source chip contains collection details. Use compact
rounded position pills: Added green, New dark, Trimmed purple, Same neutral and
Exited red. Missing reports remain em dashes; only complete reports prove zero.

The selected manager appears beside the ring with a locally cached logo. The
center shows exact reported holding changes when known, otherwise shares held.
Reporting-period controls update both ring and position labels. Preserve keyboard
selection and a bounded dark holder tooltip. Monthly Yahoo fund dates stay exact;
never invent quarter ends or previous shares from rounded percentages. Narrow
containers keep the ring compact and the wide table inside a horizontal scroller.

### Reported Activity and Analyst Ratings

Politicians and Insiders pair a signed daily bar chart with a cumulative line and
a compact source-linked event table. Purchases use green, sales red, and event
type pills remain small. Keep readable axes on narrow screens and bounded dark
hover/keyboard details. Person/firm search, scopes and period filters stay local.
Politician amounts remain disclosed ranges; its chart/ranking counts disclosures
and excludes ambiguous duplicate lines. Never display estimated dollar gains.
Use initials when a public identity/portrait has not been verified.

Insider default scope shows non-derivative P/S purchases/sales. Other SEC events,
derivatives and amendments remain separately inspectable; keep reported shares
after the transaction, ownership and filing source. Analyst uses a five-axis
recommendation radar with source counts, consensus and average target beneath it.
The historical table includes firm, optional analyst, action, rating, target and
signed upside. Missing targets/names are em dashes. Upside references a stored
price/date, not an assumed investment return.

## 12. Settings

Use a 260px sidebar with a return link, a 32px outlined search field and
Personal and Data categories. In macOS windows at least 900px wide, use 14px
labels, 16px icons, 30px rows, 1px row gaps and 16px between groups. Move
navigation above the content on narrow windows. In macOS settings, hide the
account footer and history arrows while keeping Back to app visible.
Limit the content column to 720px. Leave 48px at the top above 1100px and 24px
after the 20px page title.

Use `SettingGroup` for every group, including pages with just one group.
Align the 13px heading to the left and optional actions to the right.
Leave 6px below the heading and 20px between groups. At 600px and below, reduce
the title gap to 20px and the group gap to 16px. Separate rows with a 1px
top border. Keep the group unframed. Rows start at 40px with 13px labels and
12px descriptions. Right-align controls and center them vertically. Standard
buttons, selects and inline fields share a 24px minimum height on desktop
and 38px for coarse pointers. Switches and theme previews keep their own sizes.

General is the
default category and precedes Appearance, with the document-directory setting and native folder picker. Avoid duplicate service/status rows. Appearance
contains one Visual style group and a Mode row with three compact app previews:
System (split light/dark), Light, Dark. Use a neutral selected outline, shared
hover tint, named radio semantics and arrow-key selection. Preview names appear
in a compact dark tooltip above the card on hover or focus; Escape dismisses it.
Keep extra themes,
accents, fonts and explanatory copy out of this surface.

Saved credentials show only presence; blank password inputs replace values on
explicit Save, and Remove clears saved fields. Data adapters that are not active
say Not syncing; do not imply remote authentication success. Keep neutral focus,
Escape/dismissal, and actual enabled/disabled states.

Stock quote refinement (2026-10-17): keep market state, currency, price and
change compact. The visible clock is current exchange-local time (US listings:
America/New_York, DST aware) and advances automatically. Stored regular and
after-hours observation times remain in source details; the clock never implies
that prices stream. Keep the native breadcrumb next to the sidebar toggle with
a vertical divider, independent of the sidebar's width/collapse state.

## 13. Workspace Search And Shortcuts

Workspace search opens with focus in a full-width input at the top of a translucent panel. Page destinations share a Pages heading and use their navigation icons. Desktop results are 35px high and mobile results are 44px high. The results scroll independently of the input and shortcut-help footer. Typing filters the pages. Arrow keys move the highlight while focus stays in the input, Enter opens the highlighted page and Escape dismisses search.

Command/Control+[ and ] use the existing session-bounded history. B toggles the
sidebar (drawer on narrow screens), K opens search and comma opens Settings.
Desktop-only N opens New chat and focuses its composer; Web preserves browser
New Window. Ignore composition/additional modifiers and retain input formatting
for B. Held commands do not repeatedly toggle/navigate. Utility shortcuts are
listed in one small help dialog rather than additional navigation items.


## 14. Responsive Stocks

Below a 1280px viewport, move the stock list into a left drawer opened by the
sidebar button or Command/Control+B. Keep the wide sidebar preference independent
of this automatic mode. Restore the mounted list when returning to a wide window;
share its filter with the drawer. The rail remains visible above phone widths.

Use the actual document container to reflow content. Above 1000px keep the three
columns. Between 701 and 1000px, pair quote/About with the chart, followed by
metrics/peers and paired secondary panels. Below 701px, show quote, About,
Analyst, Earnings, metrics/Peers, price chart, Digest and filings. Keep every
section and a single mounted chart; resizing must preserve its range and mode.

Keep company identity compact, ellipsize long names and retain the watch action.
Below a 440px document, use a 40px icon-only watch button with an accessible name,
16px content padding and stacked summary rows. Tabs use horizontal scrolling and
automatically reveal the selected label. Dense tables retain internal scrolling;
they must not widen the document or the window.

Below a 440px detail body, put the selected fund identity above its ownership
ring. Let holder search and activity search use their own row, with filters
following in source order. Keep period controls and long selected values bounded.
Financial tables compact their pinned metric column based on document width so
at least part of the period data stays visible. Research tabs keep overview or
visualization before their data headings, filters and internally scrolling tables.

## Shared value selectors

Use the shared `Select` for value choices. Desktop triggers fit their content
with a 24px minimum height, 4px label/chevron gap and 8px corner radius.
Menus have a 16px radius, 30px rows and a 396px height cap. Coarse pointers
get 38px targets. Keep the check on the saved value and use a neutral fill
only on the row under the pointer or keyboard cursor.

Language and translation model pickers focus a borderless search field on
open. Only the options scroll. Reveal the current choice when reopening.
Arrow keys move through results, Enter selects and Escape cancels. Return
focus to the trigger after selection or cancellation.

### Account management

Settings → ChatGPT contains one compact account list. Show name/email and an
Active check, an explicit Use account action on other authorized profiles, and
Sign in/Reconnect on profiles that need authorization. Keep per-account Sign out
in the row's more menu. Put Add account in the section heading, cancellation in
its place while sign-in is pending, and official ChatGPT usage below as a subtle
external link. Keep model selection in Chat. Avoid Connected/Connections/status
explanations and duplicated login or usage rows; errors remain actionable.

Account action menus align icons and labels horizontally in one compact row.
Secondary usage links keep 10px horizontal padding inside their hover surface.

### Loading

Use the shared Skeleton primitives for initial data reads. Match the content's
layout with neutral, softly shimmering blocks; honor reduced motion with static
shapes. Retain cached content on refresh and existing rows during pagination.
See [loading states](docs/design-docs/loading-states.md).

### Stock chart controls

Keep watch actions beside company identity as labeled icon controls. Divide tab
spacing between outer gaps and hover padding. Chart controls form one wrapping,
left-aligned row: range, style, source, studies and comparison. Technical coverage
belongs in source details; chart hover owns point-in-time values. See
[stock chart tools](docs/design-docs/stock-chart-tools.md).
