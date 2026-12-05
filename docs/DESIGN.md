# Design: Reconciliation and Exceptions Agent

One visual identity for the app (`app/`, `components/`) and the landing page (`docs/index.html`).

## Idea
Reconciliation is two columns of records that should agree. The look borrows from a matching sheet: two sides, a seam between them, and a clear mark for what agreed (mint) and what did not (rose). The brand mark is two overlapping rounded tiles, ledger and statement, whose overlap is the match.

```svg
<svg viewBox="0 0 32 32" aria-hidden="true">
  <rect width="32" height="32" rx="9" fill="#2F2A8A"/>
  <rect x="6" y="9" width="12" height="14" rx="3.5" fill="none" stroke="#FFFFFF" stroke-width="2.2"/>
  <rect x="14" y="9" width="12" height="14" rx="3.5" fill="none" stroke="#3DDC9F" stroke-width="2.2"/>
  <path d="M14 13h4M14 16h4M14 19h4" stroke="#3DDC9F" stroke-width="1.6" stroke-linecap="round"/>
</svg>
```

## Palette
| Token | Light | Dark | Use |
|---|---|---|---|
| `--canvas` | `#F3F4F8` | `#0D0E1C` | Page background (cool paper) with faint horizontal ledger rules in the header band |
| `--paper` | `#FFFFFF` | `#16172E` | Cards |
| `--surface-2` | `#ECEEF5` | `#1F2140` | Insets, table headers |
| `--text` | `#17163A` | `#ECEDF7` | Body text |
| `--text-2` | `#454A66` | `#B6B9D2` | Secondary text |
| `--muted` | `#636884` | `#9397B6` | Captions |
| `--border` | `#DADDE9` | `#2C2F52` | Rules |
| `--ink` | `#2F2A8A` | `#A39DFF` | Brand, primary buttons, active tab |
| `--match` | `#0B7A57` | `#3DDC9F` | Matched, resolved, within SLA |
| `--break` | `#B4235A` | `#FF7AA6` | Breaks, breached SLA |
| `--amber` | `#9A5206` | `#FFB45C` | Due today, Sample mode |

Text tokens pass WCAG AA on `--paper` and `--surface-2` in both schemes. The two sides of a break are always drawn as a ledger card (ink edge) and a statement card (mint edge) with the difference in the seam between them.

## Type
Figtree (UI, headings and amounts with tabular figures, 400 to 800) and Red Hat Mono (break IDs, resolution codes and raw statement text), both self-hosted with `next/font`. The landing page reuses the same woff2 files from `docs/fonts/` (SIL Open Font License, `docs/fonts/OFL-*.txt`).

## Layout
- A top bar with the mark, the plain title "Reconciliation and Exceptions Agent", the statement date and the Sample/Live switch, and a row of tabs under it (Overview, Matching, Exception queue, Ask). No sidebar. On phones the tab row scrolls sideways inside itself.
- Break detail opens as its own page with the two-sided "seam" layout: ledger left, statement right, confirm fields below, AI root cause on the right rail on desktop and below on phones.
- Wide tables scroll inside their card; KPI tiles wrap.

## Motion
Short fades on page change (`animation-fill-mode: backwards`), a pulsing seam while matching reruns, skeleton rows while loading, and staged "Reasoning" steps for AI calls. Respects `prefers-reduced-motion`.

## What it avoids from the live packs
No dark sidebar shell, no amber, lime, navy-and-pink or vermilion palette, no serif display type, no grid-paper background. The indigo-plus-mint pairing and the two-tile mark are not used elsewhere in the catalog.

## Phone and accessibility
- Below `md` the exception queue and the similar-breaks list render as stacked rows (counterparty, value, age and SLA on every row); the full tables return at `md`. Only small tables (fuzzy and tolerance examples) still scroll inside their card, and their long statement text wraps.
- The page never scrolls sideways at 390 px; the tab row scrolls inside itself.
- Dialogs (the Live-setup help) use `lib/use-dialog-keys.ts`: Escape closes, focus moves into the dialog and returns to the opener. The dialog caps its height to the viewport and scrolls inside.
- Clickable queue rows are a mouse shortcut; the break ID in the first cell is a real link, and on phones the whole stacked row is a link.
- Chart legends use `--text-2`, not the series colour (mint and lilac fail contrast as text). Input placeholders use `--muted`.
- 11 px is the smallest text (eyebrows, table headers, captions). Dark `--muted` was lifted to `#9397B6` so captions pass 4.5:1 on the mint and rose tints too.
