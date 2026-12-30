---
title: UI components and page conventions
tags: [ui, shadcn, conventions]
updated: 2026-11-14
---
# UI components and page conventions

Hub and popup pages are shadcn-svelte (`src/components/ui/`, see [architecture](architecture.md) → Hub styling) plus the shared pieces below. The rule: **if a shared piece exists, use it** — a page never re-implements a chip, a tooltip, a cart button or an empty state.

## Rules
- **Buttons**: always `Button` (variants `default | outline | secondary | ghost | destructive | link`, sizes `xs | sm | default | lg | icon-xs | icon-sm | icon`). No raw `<button>`. A link-looking action is `Button variant="link" size="xs" class="h-auto p-0"`. Icon-only buttons carry `aria-label`.
- **Hints**: anything explanatory, multi-line or on a focusable control is a Tooltip — `TipButton` (Button + tip), `HintBadge` (Badge + tip, focusable), `LazyTip` (any trigger: Checkbox, ToggleGroup item, a `<button type="button">` for text) elsewhere. All three mount the bits-ui Tooltip on the first hover / focus only: never put a bare `Tooltip.Root` inside an `{#each}` of rows — one per row cost a second per 500 rows. Native `title=` only on plain `<a>` links to say where they go. Never put a `title` on a Badge (it is a span: mouse-only).
- **Badges**: tones are variants — `success | warning | info | muted` (outline-tinted) and `success-soft | warning-soft | destructive` (filled). No inline `border-warning/40 text-warning`.
- **Store / hangar tags**: `Tag kind=…` — one wording and tooltip per kind; `size="xs"` on tiles. Kinds: `warbond standard insurance owned concierge subscribers oos ship sale limited new bestvalue bonus fits lowstock stage size discount gifted giftable meltable upgraded game` (RSI's ribbons come from `StoreItem.tags`, see `lib/store.ts` helpers).
- **Errors**: `Alert variant="destructive"` (`warning` for caveats). Not a bare `<span class="text-destructive">`.
- **Empty state**: `<Empty>Nothing matches.</Empty>`; inside a table `<Empty colspan={n}>`. Every list with filters has one.
- **Card titles**: `Card.Title` is an `<h3 class="text-lg font-semibold">` by default (the hub header owns the page `<h2>`). Do not nest an `<h2>` or add `class="text-lg font-semibold"`. Drop the title when it only repeats the page label.
- **List filters**: `FacetBar` + `lib/facets.ts` — declare facets (options with predicates) and ranges, bind `values`, derive `applyFacets(...)`. The bar is a toolbar of filter buttons (each opens its options with live counts; ranges open a slider + min/max), *+ Filter* for the non-`primary` ones, and the applied filters as removable chips with *Clear all*; `defaults` is what Clear returns to. Spec: [filters and labels](plans/specs/filters-and-labels.md).
- **Segmented choices** (2–5 text options): `Segmented` (hints become Tooltips; `size="sm"` in toolbars). Filter chips with counts: `FilterChips`. Raw `ToggleGroup` only for swatch pickers.
- **Switch settings**: `SwitchRow` (id, label, hint, checked, onchange). Booleans are Switches everywhere, never a Checkbox on one page and a Switch on another; the wording comes from `lib/settings-ui.ts`.
- **Theme tokens only**: `bg-muted`, `bg-accent`, `border-border`, `text-success|warning|info|accent-2`, `chart-1…10`. No `bg-white/…`, hex or `rgb()` in class names (light palettes exist).
- **Toolbar heights**: one per toolbar — controls `size="sm"` (h-7) together, or default (h-8) together; `Input` is h-8 by default, do not add `h-7`/`h-8` classes.
- **Conditional classes**: `cn()`, not Svelte class arrays.
- **Icons**: `@lucide/svelte/icons/<name>`, never the barrel.
- **Destructive one-click actions**: `ConfirmButton` (first click arms "Sure?"). No page re-rolls its own two-click confirm. Reset / clear buttons are `ghost`; `destructive` only when data is lost (and then ConfirmButton).
- **Tables**: sortable heads are `SortTh`; money / count columns are `SortTh numeric` (or `Table.Head class="text-right"`) with cells `class="text-right tabular-nums"`. The actions column is last, head `<Table.Head><span class="sr-only">Actions</span></Table.Head>`, cells `text-right`. Column heads join words with "·", never "/".
- **Links in text**: `LINK` / `LINK_QUIET` / `LINK_ICON` from `lib/ui.ts` — no per-page `link` consts, no inline `text-primary hover:underline` strings.
- **Dates**: `fmtDate` in table cells, `fmtDateTime` on "loaded / read …" lines, `ago` in the feed (`lib/dates.ts`). No raw `toLocaleDateString` / `toLocaleString` in pages.
- **Money**: `usd(cents)` for store prices, `ownDollars` (masked in screenshare) for the user's own numbers, `usd0` for whole-dollar bars and facts (`lib/money.ts`). The two unit systems are `Usd` (floats, hangar / billing) and `Cents` (ints, store / buyback); convert with `cents` / `dollars`.
- **Wording**: "MSRP" (never "list price"), "Warbond" via `Tag kind="warbond"` (never "WB"), "store credit", "melt value".
- **Long lists**: render in chunks — a `budget` that starts at 40 and grows 60 per frame, reset when the list is swapped (see `StorePanel`); key rows by a stable id, never by index. Per-row work (`fitsLabel`, ownership, store links) lives in one `$derived` Map, not in the template.

## Shared components (`src/components/`)
| Component | Props | Use |
|---|---|---|
| `TipButton` | ButtonProps + `tip`, `side`, `align` | Button with a Tooltip |
| `HintBadge` | Badge props + `hint`, `variant`, `size: 'default'\|'xs'` | Badge with a Tooltip, keyboard-focusable; `xs` for counts in titles / row corners |
| `LazyTip` | `tip`, `side`, `trigger` snippet `({ props })` | Tooltip around anything; spread `props` on the trigger. Mounts on first hover / focus |
| `Tag` | `kind`, `value` (insurance/sale), `count` (owned), `size`, `label`, `hint` | Warbond / LTI / owned / Concierge / … |
| `CartButton` | `state` (ledger entry), `inCart` (ledger `qtyOf`), `onadd`, `name`, `available`, `busy`, `qty`, `text` | + cart / adding… / in cart / error; *in cart ×n* badge, first click arms *Add another?* |
| `OpenCartButton` | `count`, `total` (ledger `snapshot.qty`), `always`, `size` | "Open RSI cart (n added · m in cart)" header button |
| `CartView` | `cart` (ledger) | the RSI cart as last read: lines, qty, discounts, total, *Check cart*. Read-only |
| `Empty` | `colspan?` | the empty state |
| `LoadStatus` | `loading`, `data`, `count`, `noun`, `empty`, children | "Loading page 3 / 12…" + progress / "n pledges · loaded …" |
| `LoadActions` | `loading`, `data`, `noun`, `onstop`, `onload(resume)`, `onupdate`, `updateHint`, `size`, children | Stop / Resume / Update / Reload ladder |
| `Stat` | `value`, `label`, `delta`, `tone`, `valueTone`, `icon`, `sub`, `context` (hover line), `hint`, `trend` (sparkline), `size` | KPI tile; counts up in view |
| `StatGrid` | `min`, `layout: 'plain'\|'divided'` | auto-fit row of `Stat`s; divided = hairline band |
| `Timeline` | `events {id, at, title, meta, href, detail, icon, tone, muted, kind}`, `now`, `label`, `onopen`, `empty` | day-grouped activity feed (Feed) |
| `SkeletonSwap` | `ready`, `lines`, `lineHeight`, `reserve`, `delay`, `minVisible`, `label`, `skeleton` | crossfade placeholder, no layout shift |
| `NewItemsPill` | `count`, `label`, `threshold`, `onjump` | "n new ↑" when items arrive while scrolled |
| `ProductTour` | `steps {icon, title, description, href, linkLabel}`, `storageKey` | first-run tour popover (hub header) |
| `Chip` | `onremove`, `removeLabel`, `variant` | removable chip |
| `FilterChips` | `options {id,label,hint,count}`, `bind:value` (id or Set), `multiple`, `ariaLabel` | pledge-type / category / feed-kind chips; hint = lazy tooltip, count = muted number |
| `FacetBar` | `facets`, `ranges`, `rows`, `shown`, `bind:values`, `primary`, `keep`, `hideEmpty`, children (search/sort) | the filter bar of every list page |
| `SwitchRow` | `id`, `label`, `hint`, `checked`, `onchange`, `disabled`, children | one setting as a switch |
| `ConfirmButton` | ButtonProps + `onconfirm`, `confirmLabel`, `ms` | two-click delete |
| `Segmented` | `options {id,label,hint}`, `bind:value`, `ariaLabel`, `size`, `disabled`, `class` | radio pill |
| `Thumb` | `src`, `name`, `width`, `height`, `placeholder: 'icon'\|'block'` | thumbnail + hover preview |
| `SortTh` | `key`, `bind:sort`, `firstDir`, `numeric`, `class` | sortable head; `numeric` right-aligns |
| `WikiLink` | `href` (null → nothing), `name`, `class` | muted globe `TipButton` (ghost, `icon-xs`, new tab) to the Star Citizen Wiki, right after a ship / item name; tooltip + label "<name> on the Star Citizen Wiki". URL from `lib/wiki.ts`; pass the catalog / RSI item name, never a custom ship name. In dense text lists add `class="-my-1"` so the row keeps its height |
| `LabLink` | `href` (null → nothing), `name`, `class` | muted chart `TipButton`, right after `WikiLink`, to the ship's stats page on StarOrg Lab; ships only. URL from `lib/lab.ts`; same naming rule as `WikiLink` |
| `Section`, `Combobox`, `ShipSelect`, `Wizard`, `LabelEdit`, `FanNotice`, `WidgetGrid` | unchanged | — |

## Shared helpers (`src/lib/`)
- `cart-ui.svelte.ts` — `createCartLedger()` → `{ state, busy, added, snapshot, syncing, syncError, of(key), qtyOf(sku), sync(), add(key, task, sku?), addAll(lines, gapMs, past), hold(key), reset() }`, `cartErrorLabel(code)`. Pages keep the call (`addStandalone`, `addStep`) and hand it to the ledger. Pass the line's `sku`: a refusal while the cart holds that SKU becomes the `limit` error (*One per cart*). `past` = error codes `addAll` carries on after. For a batch, read the cart, split it with `batchPlan` (`lib/cart.ts`) and `hold` the lines already there (CCU planner `addLines`).
- `deep-link.svelte.ts` — `useDeepLink({ hash, idParam, elId, apply, rendered })` → `{ flash }`; `hashParam(k)`.
- `hub-pages.ts` — `HUB_GROUPS`, `HUB_PAGES`, `SETTINGS_PAGE`, `pageOf(tab)`, `isHubTab(s)`: the one list of pages (sidebar, popup, links).
- `settings-ui.ts` — `SETTING_TOGGLES` (+ `quick` for the popup), `QUICK_TOGGLES`, `MUTE_MODES`, `STARORG_SWITCH` (the opt-in switch on Settings → Integrations that shows the card), `STARORG_TOGGLES` (the StarOrg Tools card, `StarOrgCard.svelte`).
- `download.ts` — `downloadFile(name, body, type)`, `dateStamp()`.
- `flash.svelte.ts` — `transient(ms)` → `{ text, show(msg), clear() }` for "Saved …" messages.
- `store.ts` — `priceLabel(discounted, price)`, ribbon tests `isLimitedTime`, `isNewListing`, `isBestValue`, `bonusOf`, `fitsOf`, `isLowStock`, `isLimitedSku`.
- `money.ts` — `parseMoney`, `r2`, `cents`, `dollars`, `usd0`, types `Usd` / `Cents`. `dates.ts` — `MONTHS`, `monthKey`, `monthKeys`, `monthsSince`, `parseRsiDate`, `fmtDate`, `fmtDateTime`, `ago`. `dom.ts` — `clean`, `text`, `textNodes` for parsed RSI pages. `ui.ts` — `LINK`, `LINK_QUIET`, `LINK_ICON`.
- `lab.ts` — `labShipUrl(name)` (StarOrg Lab stats page, `ship.html#ship=<RSI name>`, only for names in the bundled `data/lab-ships.json`, else null), `itemLabUrl(category, title, ship)` for hangar / buyback / store items (ships only). List written by `scripts/lab-ships.mjs <starorg-lab checkout>` with the Lab's own matching; re-run before a release.
- `wiki.ts` — `wikiUrl(title)` (page URL for a MediaWiki title), `wikiPageUrl(name)` (that URL only when the wiki has a page or redirect by that name, case and spacing ignored, else null), `itemWikiUrl(category, title, ship)` for hangar / buyback items (by `items.categorize`; ships try `CatalogShip.name`, then the title), `storeWikiUrl(category, name, ship)` for store listings; null = no wiki page (missing from the wiki, or packages, insurance, flair, hangars, credits, CCUs, subscriber items). Existence comes from `wiki-pages.svelte.ts`: the bundled `data/wiki-titles.json` (every main-namespace title incl. redirects, written by `scripts/wiki-titles.mjs`; re-run before a release), loaded as its own chunk on the first lookup — no link until it has loaded, then callers re-render.
- `facets.ts` — `Facet`, `RangeFacet`, `applyFacets`, `facetCounts`, `toggleFacet`, `clearFacets`, `INSURANCE_OPTIONS`, `STAGE_OPTIONS`, `SIZE_OPTIONS`, `yesNo`, `insuranceBucket`, `stageOf`.

## Page scaffold
```svelte
<Card.Root>
  <Card.Header>
    <Card.Title>Pledges</Card.Title>                      <!-- h3, text-lg -->
    <LoadStatus … /> or <Card.Description>…</Card.Description>
    <Card.Action class="flex flex-wrap items-center gap-2"><LoadActions … /><OpenCartButton count={cart.added} /></Card.Action>
  </Card.Header>
  <Card.Content class="grid gap-4">
    {#if error}<Alert variant="destructive"><Alert.Description>{error}</Alert.Description></Alert>{/if}
    <div class="flex flex-wrap items-center gap-2">  <!-- toolbar: Segmented sm · Input · Select sm · Reset -->
    <StatGrid>…</StatGrid>
    <Table.Root> … <SortTh/> … {#if !shown.length}<Empty colspan={n}>Nothing matches.</Empty>{/if}
  </Card.Content>
</Card.Root>
```
