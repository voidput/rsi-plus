# RSI+

[![CI](https://github.com/voidput/rsi-plus/actions/workflows/ci.yml/badge.svg)](https://github.com/voidput/rsi-plus/actions/workflows/ci.yml) [![Security](https://github.com/voidput/rsi-plus/actions/workflows/security.yml/badge.svg)](https://github.com/voidput/rsi-plus/actions/workflows/security.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/voidput/rsi-plus/badge)](https://scorecard.dev/viewer/?uri=github.com/voidput/rsi-plus) [![Release](https://img.shields.io/github/v/release/voidput/rsi-plus?sort=semver)](https://github.com/voidput/rsi-plus/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Browser extension (Chrome, Edge, Brave — MV3; Firefox — MV2) for the whole [Roberts Space Industries](https://robertsspaceindustries.com) site — Spectrum, hangar, buyback and the pledge store. Sibling of Crunchy+ (same stack: WXT + Svelte 5 + TS; hub UI on shadcn-svelte + Tailwind v4, charts on LayerChart). Ideas from [Hangar XPLORer](https://github.com/dolkensp/HangarXPLOR) (MIT) and [CCU Game](https://ccugame.app); no data is sent anywhere but RSI, unless you connect StarOrg Tools.

Part of the [StarOrg Tools](https://starorg.tools) family, with [StarOrg Codex](https://github.com/voidput/starorg-codex) and [Snares](https://snare.starorg.tools). RSI+ works on its own; a StarOrg account is optional.

## RSI site
- **Guided flows** — *Guide me* steppers on Paint rebuy and the CCU planner walk the safe order (cart confirmed with RSI before anything is melted; chain verified with RSI before anything is bought) and tick steps off from real data.
- **Hangar** (hub) — loads every hangar page: melt value totals, counts by type, ships / CCUs / LTI / giftable, search + filters (LTI, warbond, giftable, meltable, upgraded, game package), CSV / JSON / **HangarXPLOR fleet JSON** (imports into FleetYards, myfleet.gg, Starjump) export; **Group by ship** nests paints, parts and CCUs under their hull; **Hide sets** keeps event rewards and flair out of the way; a **Melt calculator** page picks what to melt and shows what you'd lose; **My ships** lists the **loaners** your concept ships get (RSI's Loaner Ship Matrix, searchable). Stays in your browser. One sidebar entry per page: Pledges, Melt calculator, My ships, Paints by ship, My items, Buyback, Wallet.
- **Buyback** (hub) — every buyback page, search, type filter, buy-back links; buyback CCUs feed the planner.
- **Ship catalog** (hub) — every ship in the pledge store, on sale or not (last-seen-on-sale dates once RSI+ has watched a sale): MSRP, CCU SKUs (standard / warbond / limited + stock), standalone sales, biggest discounts, Concierge-only hulls flagged; ★ wishlist. **Browse**: paints, packs, game packages, gear, add-ons, standalone ships and the Subscribers Store, by category × audience (Everyone / Concierge / Subscribers), sortable by price / discount, flagged when already in your hangar.
- **Chairman's Club** (Wallet, Hangar) — your Concierge level, RSI's % to the next level, a rough $ to go, levels earned, Concierge specials.
- **Wishlist alerts** — store checked every 30 min; a warbond CCU or lower price on a wished ship → feed + desktop notification.
- **CCU planner** (hub) — cheapest upgrade chain from a ship (yours or any) to a target using CCUs on sale now + CCUs already in your hangar (free steps) + optional buyback CCUs; shows total, new-money (warbond) part, savings vs MSRP. **Plan ahead** routes through hulls not on sale today (at MSRP, marked *later*) for long-term goals across event sales; save the chain and the Feed alerts when a waited-for CCU is in the store.
- **Paint rebuy** (hub → Store → Paint rebuy) — RSI's multi-paint discount (2 → 15 % … 10+ → 35 %) applied to paints you already own: melt the ones you can melt *and* the store sells today, buy them back in one cart, keep the difference as store credit; ranked by gain within the ~50-paint cart cap, new paints you want ride along; adds the lines to your RSI cart.
- **Settings** (hub) — dark / light / system theme, surface palette and accent colour for the extension pages; Spectrum, notification and site switches.
- **StarOrg Tools sync** (Settings → Integrations, opt-in: turn on *StarOrg Tools*, then press *Connect*; production or dev site from the *Site* dropdown) — sign in to [StarOrg Tools](https://starorg.tools) and send your RSI handle and ship list (hull, the name you gave each ship, LTI / warbond / insurance, pledge id and pledge name, plus your in-game ships; never pledge values; *What is sent* on the card lists every field and *Preview* shows the exact list) with *Send hangar now*, or with *Auto-sync* after each full hangar load and weekly (RSI+ re-reads your hangar and sends it if it changed). Only a hangar read as the RSI handle logged in now is sent; hulls StarOrg doesn't know yet are listed on the card. A StarOrg account with a verified RSI handle only accepts that handle; the card shows the handle's level (*Verified+* by RSI bio code on StarOrg, *RSI+ linked* from RSI+ sends, or *unverified*) with a *Get Verified+* link to StarOrg's page — RSI+ never touches the bio. *Disconnect* signs out and removes the permission.
- **Issue Council** (Settings → Integrations, opt-in; asks for access to RSI's Issue Council) — issue cards show *+N new* and status changes since your last visit, ☆ watches an issue, changes on tracked issues reach the Feed; a hub page lists the issues you track with filters, private notes, history and CSV / JSON export; *Report new issue* keeps a draft and lists similar issues RSI+ has seen; on Spectrum, STARC chips, patch-notes lines about tracked issues and thread ↔ issue links. Reads only the pages you open; nothing is sent.
- **StarOrg Lab** (Settings → Integrations, opt-in; asks for access to lab.starorg.tools) — *Load from RSI+* on [StarOrg Lab](https://lab.starorg.tools) fills in your ships (model names only) when you click it there.
- **The Impound** (Settings → Integrations, opt-in; asks for access to theimpound.com) — on that resale store: RSI's price and the markup on every listing, what you already own, a filter / sort toolbar and a whole-collection table. Reads its pages and public product data only; never the cart or account, and sends nothing about you.
- **Screenshare mode** (eye button in the hub header, Settings, popup) — hides your spend, melt values, store credit, buyback prices, spend charts and account names; store prices and ship names stay readable.
- **RSI+ bar** on store ship pages (MSRP, warbond price, wishlist, Plan CCU) and on hangar / buyback / ship-upgrade pages (open the full views).

## Spectrum

- **Read tracking** — "+N new" badges on thread rows, read threads dimmed (or hidden), "+N new since last visit → Jump to first new" on thread pages, mark read/unread, mark a whole channel page read.
- **Mutes** — authors (handle), subject keywords (`/regex/` ok), labels. Threads dimmed or removed from lists before Spectrum renders them; muted authors' replies collapse. One-click **Mute** on any reply (with Undo).
- **Watch + notify** — ☆ on any thread row, watch channels (dev threads/replies, watched authors, or all new threads), watch authors, **follow keywords / regex** (new threads whose subject matches, in watched channels), friends-online bells. Background poll (default 5 min, or passive: Check now only) → desktop notifications + **Feed** in the hub, unseen count on the toolbar icon.
- **Friend requests** — always-visible list: accept / decline / cancel, accept all, *accept as party*, notification when a new request arrives.
- **Friends manager** (hub → Friends) — search/filter/sort, status + activity + last seen, **orgs** (main org free from badges; *Load all orgs* reads each friend's public RSI citizen page incl. affiliations and rank, cached 24 h), group by org, tags + notes, bulk tag / unfriend (two-click confirm), accept/decline all requests, CSV export.
- **Org lookup** (hub → Org lookup) — look up a player or an org from RSI's public pages (orgs and rank with links to each org's RSI page and Discord, RSI's probation notice, org details, the org's Discord invite if its page has one, member list; cached 24 h), tag players and orgs *hostile … ally* with notes and labels, open a player's Spectrum posts, note orgs you suspect a player is in when RSI shows *REDACTED* (flagged with a `?`, always marked as your guess), see the flags on Spectrum replies and Friends rows, export / import tags as JSON to share with your org. Local only.
- **When a friend was added + party cleanup** — Spectrum doesn't store a friendship date, so Spectrum+ records it: first snapshot = baseline ("before Spectrum+"), anyone added later is timestamped (within one poll). Filter "Added: last hour / 6 h / 24 h / 7 days", flag people as **party**, get a reminder after N hours (default 12), filter *Party friends* → select all → Unfriend.
- **UI** — modern theme, full-width threads, compact replies, dev-post highlight, keyboard nav (`j/k` move, `o` open, `w` watch, `m/u` read/unread, `n` first new, `?` help).

## Setup
```sh
npm install
npm run dev          # Chrome with the extension + HMR
npm run build        # .output/chrome-mv3 → chrome://extensions → Load unpacked
npm run zip:all      # .output/rsi-plus-<v>-{chrome,edge,brave,firefox}.zip (+ -sources.zip for AMO)
npm test             # vitest
npm run check        # svelte-check / tsc
```
Install from a [release](https://github.com/voidput/rsi-plus/releases): **Chrome** → `rsi-plus-<v>-chrome.zip`, **Edge** → `-edge.zip`, **Brave** → `-brave.zip` (all three the same MV3 code, named per browser; Brave also runs the Chrome zip), unzip → extensions page (`brave://extensions`, `edge://extensions`) → Developer mode → *Load unpacked*. **Firefox** → `-firefox.zip` via `about:debugging` → *This Firefox* → *Load Temporary Add-on* (unsigned builds last until Firefox restarts; a signed AMO build is pending). Firefox runs the MV2 build: no offscreen page (the background page plays sounds itself) and no incognito split — private windows share the normal login, like Chrome's dev build.
Log in on robertsspaceindustries.com in the same browser profile — the extension uses your session (`Rsi-Token` cookie). Public reads (threads, channels) also work logged out.

## Security
Runs only in your browser, talks only to RSI, and to StarOrg Tools if you connect it (an optional host permission, asked for on *Connect* and dropped on *Disconnect*; the optional Issue Council and The Impound integrations each ask for their one site the same way, read it and send nothing about you), loads no remote code, has no analytics ([PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md)). Don't take that on faith:
- **Every change** is scanned — CodeQL, `npm audit`, dependency review, gitleaks, and an extension audit that fails the build if a manifest permission, host or content-script match leaves the allowlist or `eval` shows up in the bundle ([docs/ci.md](docs/ci.md)). Actions are pinned by commit SHA; Dependabot bumps weekly; OpenSSF Scorecard grades the repo (badge above).
- **Every release** zip has a SLSA build-provenance attestation (the release workflow built it on GitHub Actions) and a `SHA256SUMS`; the Chrome Web Store gets that same CI artifact. Builds are reproducible — verify one yourself:
  ```sh
  scripts/verify-release.sh <version>     # checksums + attestation + version + rebuild from the tag and diff; non-zero exit on any failure
  ```
- Found something? [Report it privately](https://github.com/voidput/rsi-plus/security/advisories/new) — see [SECURITY.md](SECURITY.md).

Store listing: [store/LISTING.md](store/LISTING.md) · privacy: [PRIVACY.md](PRIVACY.md) · security: [SECURITY.md](SECURITY.md) · license: [MIT](LICENSE).

Docs: [docs/README.md](docs/README.md) · [architecture](docs/architecture.md) · [changelog](docs/changelog.md).

---
RSI+ is an unofficial Star Citizen fan tool, not affiliated with or endorsed by the Cloud Imperium group of companies. Star Citizen®, Roberts Space Industries® and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC. The *Made By The Community* logo is from the official [Star Citizen Fankit](https://robertsspaceindustries.com/fankit), used under its terms. Store prices and listings are read from the official RSI pledge store and can lag or differ; RSI+ sells nothing and takes no payment — purchases happen on robertsspaceindustries.com under RSI's terms.

