/**
 * RSI pledge-store catalog + CCU math. Read endpoint (public, no CSRF/context token needed — verified 2026-10):
 * `POST /pledge-store/api/upgrade/graphql` (batched array body). `ships` works with no session; `to` (upgrade
 * targets) needs `POST /api/account/v2/setAuthToken` first (verified with curl 2026-10).
 * - `initShipUpgrade.ships[]`: every ship with `msrp` (USD cents) and its currently sold `skus`.
 * - `filterShips(fromId)`: upgrade targets from a ship; each target sku `{price, upgradePrice}` where
 *   upgradePrice = sku.price − msrp(from) (checked: 16500 − 3500 = 13000). So one query gives every target sku.
 * A CCU A→B costs `sku(B).price − msrp(A)` and is only allowed when that is > 0.
 * Warbond SKUs need new money (no store credit) — tracked as `warbond` so the planner can report cash vs credit.
 */
import { token } from './api';
import { SPECTRUM_ORIGIN } from './types';
import { sleep } from './utils';

/** RSI kept answering 429 after the retries below: said in plain words wherever a store read fails. */
export class RateLimited extends Error {
  constructor() {
    super('RSI is limiting requests right now. Wait a few minutes, then try again.');
  }
}
/** Pause between pages / categories of a store listing, so a refresh is not one burst (the hangar loader paces the same way). */
const PAGE_GAP = 350;
const RETRIES = 3;
/** How long to wait after a 429: RSI's `Retry-After` (seconds) when it sends one, else 5 s, 10 s, 15 s; never over 30 s. */
export function retryAfterMs(retryAfter: string | null, tries: number): number {
  const s = Number(retryAfter);
  const ms = retryAfter && Number.isFinite(s) && s > 0 ? s * 1000 : 5000 * (tries + 1);
  return Math.min(ms, 30_000);
}
/** `fetch` for RSI's store: a 429 waits and retries (up to 3 times), then throws `RateLimited`. */
export async function rsiFetch(url: string, init: RequestInit, tries = 0): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status !== 429) return res;
  if (tries >= RETRIES) throw new RateLimited();
  await sleep(retryAfterMs(res.headers.get('Retry-After'), tries));
  return rsiFetch(url, init, tries + 1);
}
import { EXTRA_SHIPS } from './data/extra-ships';
import GAME_SHIPS from './data/game-ships.json';
import { fmtUsd } from './currency';

export interface Sku {
  id: number;
  title: string;
  /** USD cents */
  price: number;
  available: boolean;
  /** Limited stock left (null = unlimited / hidden). */
  stock: number | null;
}

export interface CatalogShip {
  id: number;
  name: string;
  manufacturer: string;
  focus: string;
  /** USD cents; 0 = no price (concept not on sale). */
  msrp: number;
  flyable: string;
  /** RSI's size class: Vehicle, Snub, Small, Medium, Large, Capital ('' on old saves). */
  size?: string;
  link: string;
  thumb: string | null;
  /** Standalone ship SKUs on sale right now. */
  standalone: Sku[];
  /** CCU target SKUs on sale right now (Standard / Warbond / limited). */
  ccu: Sku[];
  /** `wiki`: a hull RSI's upgrade catalog doesn't list (Kraken, Javelin…), MSRP from starcitizen.tools (`EXTRA_SHIPS`). */
  msrpSource?: 'wiki';
  /**
   * Set on a stand-in `matchShip` makes for a hangar hull no catalog ship is (a model code no catalog name has:
   * F7A Hornet Mk I, C8 Pisces): named as the hangar names it, with maker / role / MSRP / picture borrowed from `near`,
   * the catalog hull of the same line. Never in the catalog array; its id is negative and stable per name.
   */
  near?: { id: number; name: string };
  /**
   * Stand-in for a variant earned only in the game (Wikelo trades, PYAM executive hangars: "F8C Lightning Wikelo War
   * Special"): the hull's paints and data, but no pledge value — `msrp` 0.
   */
  inGame?: true;
  /**
   * Stand-in from the game's own vehicle list (`data/game-ships.json`, sc-gamedata dumps) for a hangar hull RSI's
   * catalog matches nothing to (Mustang Omega, PTV, Vanduul Scythe): maker and role from the game files, no MSRP.
   */
  fromGame?: true;
  /**
   * Last CCU price seen below MSRP (`lib/price-history.ts` `withExpected`): what a "wait for a sale" step is priced
   * at. Never saved with the catalog — set on the copy the planner works with.
   */
  expect?: { std?: { price: number; at: number }; wb?: { price: number; at: number } };
}

export interface Catalog {
  at: number;
  ships: CatalogShip[];
}

const GQL = `${SPECTRUM_ORIGIN}/pledge-store/api/upgrade/graphql`;

/** One operation against the upgrade-tool GraphQL (array body, like RSI's own page). */
export async function gql<T>(operationName: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  // RSI's own pages send the Rsi-Token cookie as a header too; harmless when absent (public reads work without).
  const rsi = await token().catch(() => '');
  const res = await rsiFetch(GQL, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(rsi ? { 'X-Rsi-Token': rsi } : {}) },
    body: JSON.stringify([{ operationName, variables, query }]),
  });
  if (!res.ok) throw new Error(`RSI store ${operationName}: HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: { message: string }[] }[];
  const first = body[0];
  if (!first?.data) throw new Error(`RSI store ${operationName}: ${first?.errors?.[0]?.message ?? 'no data'}`);
  return first.data;
}

type RawSku = { id: number; title?: string; price: number; available: boolean; unlimitedStock?: boolean; showStock?: boolean; availableStock?: number };
const sku = (s: RawSku): Sku => ({
  id: s.id,
  title: s.title ?? '',
  price: s.price,
  available: !!s.available,
  stock: s.unlimitedStock || !s.showStock ? null : (s.availableStock ?? null),
});

/**
 * Account context for the upgrade API: `setAuthToken` mints the short-lived `Rsi-Account-Auth` JWT cookie (≈30 min)
 * from the main login — without it the API treats even a signed-in browser as anonymous; `setContextToken` opens an
 * upgrade context. Both work anonymously too (no CSRF).
 */
export async function session() {
  // RSI's own bootstrap posts these with `X-Rsi-Token: <Rsi-Token cookie>` (attachStoreHeader); without the header the
  // platform API mints an *anonymous* account token even for a signed-in browser.
  const rsi = await token().catch(() => '');
  for (const path of ['/api/account/v2/setAuthToken', '/api/ship-upgrades/setContextToken']) {
    const res = await fetch(`${SPECTRUM_ORIGIN}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(rsi ? { 'X-Rsi-Token': rsi } : {}) },
      body: '{}',
    });
    if (!res.ok) throw new Error(`RSI store session ${path}: HTTP ${res.status}`);
  }
}

export async function fetchCatalog(): Promise<Catalog> {
  const init = await gql<{ ships: any[] }>(
    'initShipUpgrade',
    'query initShipUpgrade { ships { id name medias { productThumbMediumAndSmall } manufacturer { name } focus type flyableStatus size msrp link skus { id title price available unlimitedStock showStock availableStock } } }',
  );
  const ships = init.ships.map(
    (s): CatalogShip => ({
      id: s.id,
      name: s.name,
      manufacturer: s.manufacturer?.name ?? '',
      focus: s.focus ?? '',
      msrp: s.msrp ?? 0,
      flyable: s.flyableStatus ?? '',
      size: s.size ?? '',
      link: s.link ? new URL(s.link, SPECTRUM_ORIGIN).href : '',
      thumb: s.medias?.productThumbMediumAndSmall ?? null,
      standalone: (s.skus ?? []).map(sku),
      ccu: [],
    }),
  );
  // Upgrade targets from the cheapest priced ship cover (nearly) every target. `to` needs an account context:
  // setAuthToken sets the Rsi-Account-Auth cookie (works anonymously, no CSRF), setContextToken the upgrade context.
  await session();
  const cheapest = ships.filter((s) => s.msrp > 0).sort((a, b) => a.msrp - b.msrp)[0];
  if (cheapest) {
    const to = await gql<{ to: { ships: { id: number; skus: RawSku[] }[] } }>(
      'filterShips',
      // GraphQL rejects declared-but-unused variables (HTTP 400), so declare only what `to` uses.
      'query filterShips($fromId: Int, $toFilters: [FilterConstraintValues]) { to(from: $fromId, filters: $toFilters) { ships { id skus { id title price available unlimitedStock showStock availableStock } } } }',
      { fromId: cheapest.id, toFilters: [] },
    );
    const byId = new Map(ships.map((s) => [s.id, s]));
    for (const t of to.to.ships) {
      const s = byId.get(t.id);
      if (s) s.ccu = t.skus.map(sku).filter((k) => k.available);
    }
  }
  // RSI's upgrade API calls nearly every hull's standalone SKU available (Razor …) — even ones the store doesn't sell,
  // so adding them to the cart is refused. The store's own ship listing is the truth; unread → keep the API's word.
  const listed = await fetchShipListings().then((r) => r.items, (e) => (console.warn('[RSI+] ship listing', e), null));
  return { at: Date.now(), ships: withExtraShips(listed ? markListed(ships, listed) : ships) };
}

/**
 * Standalone SKUs on sale = the hull is in the store's ship listing (`fetchShipListings`) with a listing in stock at
 * that SKU's price. A listed hull none of whose SKU prices match any listing (a price just moved) keeps the catalog's
 * flags. Stand-in (`near`) name matches never count.
 */
export function markListed(ships: CatalogShip[], listings: Pick<StorePaint, 'name' | 'price' | 'discounted' | 'available'>[]): CatalogShip[] {
  const prices = new Map<number, Set<number>>();
  for (const l of listings) {
    if (!l.available) continue;
    const m = matchInfo(l.name, ships);
    if (!m || m.how === 'near') continue;
    const set = prices.get(m.ship.id) ?? new Set<number>();
    set.add(l.price).add(l.discounted);
    prices.set(m.ship.id, set);
  }
  return ships.map((s) => {
    if (!s.standalone.some((k) => k.available)) return s;
    const set = prices.get(s.id);
    if (set && !s.standalone.some((k) => set.has(k.price))) return s;
    return { ...s, standalone: s.standalone.map((k) => (k.available && !set?.has(k.price) ? { ...k, available: false } : k)) };
  });
}

/** Add the hulls RSI's upgrade catalog never lists (`EXTRA_SHIPS`) unless it lists that name itself. */
export function withExtraShips(ships: CatalogShip[]): CatalogShip[] {
  const have = new Set(ships.map((s) => shipKey(s.name)));
  return [...ships, ...EXTRA_SHIPS.filter((x) => !have.has(shipKey(x.name)) && !ships.some((s) => s.id === x.id)).map((x) => ({ ...x, standalone: [], ccu: [] }))];
}

export const isWarbondSku = (k: Pick<Sku, 'title'>) => /warbond/i.test(k.title);
/** Cents → `$40` / `$40.50` (or the display currency, `lib/currency.ts`). */
export const usd = (cents: number) => fmtUsd(cents / 100);
/** `$40 (was $50)` when discounted, else the list price. */
/** RSI's ribbon tests, so pages never match the strings themselves. */
export const isLimitedTime = (it: Pick<StoreItem, 'tags'>) => (it.tags ?? []).some((g) => /limited/i.test(g));
export const isNewListing = (it: Pick<StoreItem, 'tags'>) => (it.tags ?? []).some((g) => /^new$/i.test(g));
export const isBestValue = (it: Pick<StoreItem, 'tags'>) => (it.tags ?? []).some((g) => /best value/i.test(g));
export const bonusOf = (it: Pick<StoreItem, 'tags'>): string | null => (it.tags ?? []).find((g) => /^bonus/i.test(g)) ?? null;
export const fitsOf = (it: Pick<StoreItem, 'tags'>): string | null => (it.tags ?? []).map((g) => g.match(/^fits\s+(.+)$/i)?.[1] ?? null).find((x): x is string => !!x) ?? null;
export const isLowStock = (it: Pick<StoreItem, 'stockLevel' | 'available'>) => it.available && !!it.stockLevel && it.stockLevel !== 'high';
/** `limited` CCU SKU (not standard, not warbond) — RSI's time- or quantity-limited upgrades. */
export const isLimitedSku = (k: Pick<Sku, 'title'>) => /limited/i.test(k.title);
export const priceLabel = (discounted: number, price: number) => (discounted < price ? `${usd(discounted)} (was ${usd(price)})` : usd(price));

const keys = new Map<string, string>();
/** Normalize a ship name for matching hangar/buyback text against catalog names. Memoized: matching walks the whole catalog per name. */
export function shipKey(name: string): string {
  let k = keys.get(name);
  if (k === undefined) {
    k = name
      .toLowerCase()
      .replace(/\b(warbond|standard|edition|lti|wb|best in show|bis \d{4}|\d{4} best in show)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (keys.size > 50_000) keys.clear();
    keys.set(name, k);
  }
  return k;
}

/** Per-catalog memo for name → match lookups (the catalog array is the key, so a new catalog starts fresh). */
export function memoFor<T>(cache: WeakMap<object, Map<string, T>>, ships: object, name: string, find: () => T): T {
  let m = cache.get(ships);
  if (!m) cache.set(ships, (m = new Map()));
  if (m.has(name)) return m.get(name)!;
  const v = find();
  m.set(name, v);
  return v;
}

/**
 * Find the catalog ship a free-text name refers to: exact key, then the longest catalog name contained in it, then
 * (hangar names drop model codes: "Wolf" for "L-21 Wolf") the catalog name that is the text with only a model code
 * in front — shortest wins ("Wolf" → L-21 Wolf, not L-22 Alpha Wolf).
 */
export function matchShip(name: string, ships: CatalogShip[]): CatalogShip | null {
  return matchInfo(name, ships)?.ship ?? null;
}

/**
 * How `matchShip` got its answer: `exact` (same name), `contains` (a catalog name inside the text: "Cutlass Black -
 * LTI"), `words` (the catalog name only adds model-code bits: "Wolf" → L-21 Wolf), `near` (no catalog hull has the
 * text's model code: a stand-in, see `CatalogShip.near`). Anything but `exact` is worth a look when a ship is wrong.
 */
export type MatchHow = 'exact' | 'contains' | 'words' | 'near';
export interface ShipMatch {
  ship: CatalogShip;
  how: MatchHow;
}
const matchedInfo = new WeakMap<object, Map<string, ShipMatch | null>>();
export function matchInfo(name: string, ships: CatalogShip[]): ShipMatch | null {
  return memoFor(matchedInfo, ships, name, () => inGameCheck(name, findShip(name, ships) ?? gameShip(name, ships)));
}
interface GameShip {
  name: string;
  /** The game's own spelling when `name` is RSI's (the game's "600i" is RSI's 600i Explorer). */
  game?: string;
  rec: string;
  maker: string;
  role: string;
  earned?: 'wikelo' | 'exec';
}
let gameIx: Map<string, GameShip> | null = null;
/**
 * The game's vehicle list by `shipKey`, for names RSI's catalog matches nothing to: an exact name, else the longest
 * game name inside the text ("Mustang Omega LTI" → Mustang Omega). Never in the catalog array, so the CCU planner,
 * store pages and exports keep RSI's hulls only.
 */
function gameShip(name: string, ships: CatalogShip[]): ShipMatch | null {
  gameIx ??= new Map((GAME_SHIPS as { ships: GameShip[] }).ships.flatMap((g) => [[shipKey(g.name), g] as const, ...(g.game ? [[shipKey(g.game), g] as const] : [])]));
  const k = shipKey(name);
  if (!k) return null;
  let g = gameIx.get(k);
  if (!g) {
    const padded = ` ${k} `;
    for (const [gk, x] of gameIx) if (gk && padded.includes(` ${gk} `) && (!g || gk.length > shipKey(g.name).length)) g = x;
  }
  if (!g) return null;
  // The game's spelling of a hull RSI lists under another name: that catalog hull.
  if (g.game) {
    const rsi = findShip(g.name, ships);
    if (rsi) return rsi;
  }
  const ship: CatalogShip = { id: standInId(`game:${g.rec}`), name: g.name, manufacturer: g.maker, focus: g.role, msrp: 0, flyable: '', link: '', thumb: null, standalone: [], ccu: [], fromGame: true, ...(g.earned ? { inGame: true as const } : {}) };
  return { ship, how: 'near' };
}
/** Variants only earned in the game (never pledged): Wikelo trade specials, PYAM executive-hangar ships. */
const IN_GAME = /\b(wikelo|pyam)\b/i;
/**
 * A match on the base hull ("F8C Lightning Wikelo War Special" → F8C Lightning) is the hull, but not what was pledged
 * for it: a stand-in under its own name with no MSRP, so fleet value and melt maths don't count $300 nobody paid.
 */
function inGameCheck(name: string, m: ShipMatch | null): ShipMatch | null {
  if (!m || !IN_GAME.test(name) || IN_GAME.test(m.ship.name)) return m;
  const base = m.ship.near ? { id: m.ship.near.id, name: m.ship.near.name } : { id: m.ship.id, name: m.ship.name };
  const k = shipKey(name);
  const ship: CatalogShip = { ...m.ship, id: standInId(k), name: name.trim().replace(/\s+/g, ' '), msrp: 0, link: '', standalone: [], ccu: [], near: base, inGame: true };
  delete ship.expect;
  delete ship.msrpSource;
  return { ship, how: 'near' };
}
/** Model codes in a key: "f7a", "c8r", "hm6", "a2" (letters then digits); "l 21" splits into bits and counts as none. */
const codesOf = (toks: string[]) => toks.filter((t) => /^[a-z]+\d+[a-z]*$/.test(t));
/** Stable negative id per stand-in name, clear of RSI's ids and `EXTRA_SHIPS` (-9xxx). */
function standInId(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return -(1_000_000 + ((h >>> 0) % 1_000_000_000));
}
function findShip(name: string, ships: CatalogShip[]): ShipMatch | null {
  const k = shipKey(name);
  if (!k) return null;
  const ix = indexOf(ships);
  const exact = ix.byKey.get(k);
  if (exact) return { ship: exact, how: 'exact' };
  let best: ShipEntry | null = null;
  const padded = ` ${k} `;
  for (const e of ix.entries) if (e.key && padded.includes(e.padded) && (!best || e.key.length > best.key.length)) best = e;
  if (best) return { ship: best.ship, how: 'contains' };
  // Every word of the text is in the catalog name and what the catalog adds is only model-code bits ("Wolf" or
  // "Wolf L-21" → "L-21 Wolf"; never "L-22 Alpha Wolf", which adds a real word). Shortest catalog name wins.
  // Words no catalog name uses ("Starlifter" in "Hercules Starlifter C2", RSI's older hangar spelling) can't decide
  // anything — drop them, as long as a real word is left.
  const known = k.split(' ').filter((t) => ix.vocab.has(t));
  const want = known.some((t) => t.length >= 3 && !/^\d+$/.test(t)) ? known : k.split(' ');
  if (!want.some((t) => t.length >= 3 && !/^\d+$/.test(t))) return null;
  for (const e of ix.entries) {
    if (!want.every((t) => e.toks.includes(t))) continue;
    if (!e.toks.filter((t) => !want.includes(t)).every((t) => MODEL_BIT.test(t))) continue;
    if (!best || e.toks.length < best.toks.length || (e.toks.length === best.toks.length && e.ship.name.length < best.ship.name.length)) best = e;
  }
  if (best) return codeCheck(name, k, best);
  // Last resort: same words once model codes are dropped on both sides ("F7A Hornet Mk I", a hull the store doesn't
  // sell, → F7C Hornet Mk I — same line, same paints; never a Mk II). Shortest catalog name wins. When the text has a
  // model code the catalog hull doesn't, it is another hull: a stand-in under the text's own name, not the F7C.
  const wantBare = bareOf(want);
  if (!wantBare) return null;
  for (const e of ix.entries) {
    if (e.bare !== wantBare) continue;
    if (!best || e.ship.name.length < best.ship.name.length) best = e;
  }
  return best ? codeCheck(name, k, best) : null;
}
/**
 * A word-level match stands only if the text's model codes are the catalog hull's: "F7A Hornet Mk I" (f7a, a code no
 * catalog name uses, so the word match drops it) is not the F7C Hornet Mk I. Then it's a stand-in under its own name.
 */
function codeCheck(name: string, k: string, best: ShipEntry): ShipMatch {
  const mine = codesOf(k.split(' '));
  const theirs = codesOf(best.toks);
  if (!mine.length || mine.every((c) => theirs.includes(c))) return { ship: best.ship, how: 'words' };
  const near = best.ship;
  const standIn: CatalogShip = { ...near, id: standInId(k), name: name.trim().replace(/\s+/g, ' '), link: '', standalone: [], ccu: [], near: { id: near.id, name: near.name } };
  delete standIn.expect;
  return { ship: standIn, how: 'near' };
}
const bareOf = (toks: string[]) => toks.filter((t) => !CODE_BIT.test(t)).join(' ');
interface ShipEntry {
  ship: CatalogShip;
  key: string;
  padded: string;
  toks: string[];
  bare: string;
}
const indexes = new WeakMap<object, { byKey: Map<string, CatalogShip>; entries: ShipEntry[]; vocab: Set<string> }>();
/**
 * Once per catalog array: every ship's key, words and model-code-free words, the exact-key map and the vocabulary.
 * `findShip` runs for every distinct item title of a hangar (thousands) and re-split each catalog name per title:
 * ~300 ms each time Pledges opened.
 */
function indexOf(ships: CatalogShip[]) {
  let ix = indexes.get(ships);
  if (!ix) {
    const byKey = new Map<string, CatalogShip>();
    const entries = ships.map((ship) => {
      const key = shipKey(ship.name);
      if (key && !byKey.has(key)) byKey.set(key, ship); // first in catalog order wins, as the scan did
      const toks = key.split(' ');
      return { ship, key, padded: ` ${key} `, toks, bare: bareOf(toks) };
    });
    indexes.set(ships, (ix = { byKey, entries, vocab: new Set(entries.flatMap((e) => e.toks)) }));
  }
  return ix;
}
/** A model code or its fragments: "f7c", "a2", "l", "21" — not "mk" / "ii" / variant suffixes like "es", which tell hulls apart. */
const CODE_BIT = /^([a-z]|\d{1,3}|[a-z]\d{1,3}[a-z]?)$/;
/** A model-code fragment: "l", "21", "f7c", "mk", "ii", "a2", "m". */
const MODEL_BIT = /^([a-z]{1,2}|\d{1,3}|[a-z]\d{1,3}[a-z]?|mk|ii|iii|iv)$/;

/** Cheapest thing on sale for a ship right now (CCU target SKU or standalone), cents. */
export function lowestOffer(s: CatalogShip): { price: number; title: string; kind: 'ccu' | 'standalone' } | null {
  let best: { price: number; title: string; kind: 'ccu' | 'standalone' } | null = null;
  for (const k of s.ccu) if (k.available && k.stock !== 0 && (!best || k.price < best.price)) best = { price: k.price, title: k.title || 'CCU', kind: 'ccu' };
  for (const k of s.standalone) if (k.available && k.stock !== 0 && (!best || k.price < best.price)) best = { price: k.price, title: k.title || 'Standalone', kind: 'standalone' };
  return best;
}

/**
 * Wishlist alerts: a wished ship now has an offer cheaper than the last one seen (or any offer when there was none),
 * e.g. a warbond CCU going on sale. Returns events + the updated `lowest` per ship (null when nothing on sale,
 * so the next sale alerts again).
 */
export function wishlistEvents(
  wish: { id: number; name: string; lowest: number | null }[],
  catalog: CatalogShip[],
  now: number,
): { events: import('./watch').FeedEvent[]; lowest: Map<number, number | null> } {
  const byId = new Map(catalog.map((s) => [s.id, s]));
  const events: import('./watch').FeedEvent[] = [];
  const lowest = new Map<number, number | null>();
  for (const w of wish) {
    const s = byId.get(w.id);
    if (!s) continue;
    const o = lowestOffer(s);
    lowest.set(w.id, o?.price ?? null);
    if (!o || (w.lowest != null && o.price >= w.lowest)) continue;
    events.push({
      key: `store:${s.id}:${o.price}:${now - (now % 86_400_000)}`,
      kind: 'store',
      title: `${s.name}: ${o.title} ${usd(o.price)}`,
      body: `${o.kind === 'ccu' ? 'CCU target on sale' : 'Standalone on sale'} — MSRP ${usd(s.msrp)}`,
      url: s.link || 'https://robertsspaceindustries.com/pledge',
      at: now,
      seen: false,
    });
  }
  return { events, lowest };
}

/**
 * When each ship was last seen on sale (ms), per ship id, from the catalog refreshes since install — RSI publishes
 * no sale calendar, so this is the only "it usually comes back at…" signal we have. `ccu` = any CCU to it, `standalone`.
 */
export type SaleHistory = Record<string, { ccu?: number; standalone?: number }>;

/** Stamp today's on-sale ships into the history (new object; untouched entries are kept). */
export function recordSales(history: SaleHistory, ships: CatalogShip[], now: number): SaleHistory {
  const out: SaleHistory = { ...history };
  for (const s of ships) {
    const ccu = s.ccu.some((k) => k.available && k.stock !== 0);
    const standalone = s.standalone.some((k) => k.available && k.stock !== 0);
    if (!ccu && !standalone) continue;
    out[s.id] = { ...out[s.id], ...(ccu ? { ccu: now } : {}), ...(standalone ? { standalone: now } : {}) };
  }
  return out;
}

/** Last time a ship was on sale in any form (ms), or null when never seen since install. */
export function lastSale(history: SaleHistory, id: number): number | null {
  const h = history[id];
  if (!h) return null;
  return Math.max(h.ccu ?? 0, h.standalone ?? 0) || null;
}

/**
 * Store paints RSI+ has seen on sale: `paintKey(name)` → the price then (cents) and when (ms), stamped on every paint
 * refresh. RSI keeps no history, so this only knows what was on sale since install — what *last at RSI* reads for a
 * paint the store no longer sells.
 */
export type PaintSeen = Record<string, { p: number; at: number }>;
export function recordPaintSeen(seen: PaintSeen, paints: StorePaint[], now: number): PaintSeen {
  const out: PaintSeen = { ...seen };
  for (const sp of paints) if (sp.available) out[paintKey(sp.name)] = { p: sp.discounted || sp.price, at: now };
  return out;
}

/** A paint (or paint pack) on the pledge store — public browse listing, no login needed. */
export interface StorePaint {
  id: number;
  name: string;
  /** Absolute store URL. */
  url: string;
  /** USD cents; `discounted` when on sale (else same as `price`). */
  price: number;
  discounted: number;
  available: boolean;
  thumb: string | null;
  /** RSI's "Limited Time" ribbon on the listing (leaves the store when the window closes). Absent = not limited, or saved before it was read. */
  limited?: true;
}
export interface PaintCatalog {
  at: number;
  paints: StorePaint[];
}

/**
 * Store search API (`/graphql`, not the upgrade one): `GetBrowseListingQuery` filtered by product-type ids, pages of
 * 100. Ids from the store's own `browseFilter` (checked 2026-10-15): 268 Paints, 270 Packs, 289 Gear, 3 Add-Ons,
 * 72 Standalone Ships, 241 Upgrades, 9 / 45 / 46 LTI packages / Package / Combo, 65 Subscribers Store, 41 UEC,
 * 60 Gift Cards, 67 Event Tickets. `isVip` marks Concierge-only listings — they only come back on a Concierge
 * account's session, so the all-categories catalog is stored per account.
 */
const SEARCH = `${SPECTRUM_ORIGIN}/graphql`;
const PAINT_PRODUCT = '268';
type RawListing = {
  id: string;
  name: string;
  subtitle?: string | null;
  url: string;
  price: { amount: number; discounted: number | null };
  stock: { available: boolean; level?: string | null };
  media?: { thumbnail?: { storeSmall?: string } };
  isVip?: boolean;
  isWarbond?: boolean;
  isPackage?: boolean;
  /** RSI's own ribbons: "Limited Time", "New", "Best Value", "Bonus Paints", "FITS STINGRAY" … */
  tags?: { name: string }[] | null;
  /** What the SKU grants: `ShipGameItem` (a hull) or `BaseGameItem` (paint, armor, weapon, insurance, hangar, UEC …). */
  gameItems?: { __typename?: string; name: string }[] | null;
};
/** `gameItems` is what RSI's own *Details* modal (`DetailsItemModalQuery`) shows as a listing's contents — verified 2026-10-20. */
const LISTING_QUERY =
  'query GetBrowseListingQuery($query: SearchQuery) { store(browse: true) { listing: search(query: $query) { resources { id name subtitle url price { amount discounted } stock { available level } media { thumbnail { storeSmall } } ... on TySku { isVip isWarbond isPackage tags { name } gameItems { __typename name } } ... on TyProduct { isVip } } totalCount } } }';

export type StoreCategory = 'paints' | 'packs' | 'gear' | 'addons' | 'ships' | 'packages' | 'subscribers';
export const STORE_CATEGORIES: { id: StoreCategory; label: string; products: string[] }[] = [
  { id: 'ships', label: 'Standalone ships', products: ['72'] },
  { id: 'paints', label: 'Paints', products: ['268'] },
  { id: 'packs', label: 'Packs', products: ['270'] },
  { id: 'packages', label: 'Game packages', products: ['9', '45', '46'] },
  { id: 'gear', label: 'Gear', products: ['289'] },
  { id: 'addons', label: 'Add-ons', products: ['3'] },
  { id: 'subscribers', label: 'Subscribers store', products: ['65'] },
];
/** One thing inside a listing, as RSI names it ("ATLS GEO", "24 Month Insurance", "890 Jump - Penumbra Paint"). */
export interface StoreContent {
  name: string;
  /** A hull (`ShipGameItem`) — priced from the ship catalog's MSRP. */
  ship?: true;
}
export interface StoreItem extends StorePaint {
  category: StoreCategory;
  /** RSI's own label ("Standalone Ships", "Packs" …). */
  subtitle: string;
  /** Concierge-only listing. */
  vip: boolean;
  warbond: boolean;
  /** RSI's ribbons on the listing, as written ("Limited Time", "New", "Best Value", "Bonus Paints", "FITS WOLF"). Absent on old saves. */
  tags?: string[];
  /** RSI's stock level ("high" normally; anything else = running low). Absent on old saves. */
  stockLevel?: string;
  /** Everything the listing grants (`gameItems`); missing on copies saved before it was read. Two or more = a bundle. */
  contents?: StoreContent[];
}
export interface StoreListing {
  at: number;
  items: StoreItem[];
  /** Session has RSI's subscriber badge (the Subscribers Store only lists for those); null = not logged in / unknown. */
  subscriber?: boolean | null;
}

/** RSI's `AccountBadgesQuery` (what the store's Subscribers Store page checks): badge id 5 = active subscriber. */
const SUBSCRIBER_BADGE = 5;
const BADGES_QUERY = 'query AccountBadgesQuery { account { ... on RsiAuthenticatedAccount { badges { id title } } } }';
export async function fetchSubscriberBadge(): Promise<boolean | null> {
  const res = await fetch(SEARCH, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ operationName: 'AccountBadgesQuery', variables: {}, query: BADGES_QUERY }]),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: { account?: { badges?: { id: number | string }[] } | null } }[];
  const badges = body[0]?.data?.account?.badges;
  return badges ? badges.some((b) => Number(b.id) === SUBSCRIBER_BADGE) : null;
}

export const mapListing = (r: RawListing): StorePaint => ({
  id: Number(r.id),
  name: r.name.replace(/\s+/g, ' ').trim(),
  url: new URL(r.url, SPECTRUM_ORIGIN).href,
  price: r.price.amount,
  discounted: r.price.discounted ?? r.price.amount,
  available: !!r.stock?.available,
  thumb: r.media?.thumbnail?.storeSmall ? new URL(r.media.thumbnail.storeSmall, SPECTRUM_ORIGIN).href : null,
  ...((r.tags ?? []).some((g) => /limited/i.test(g.name)) ? { limited: true as const } : {}),
});

/**
 * Limited waves (`lib/waves.ts`): the standalone-ship listings, with RSI's clock. One request per 100 listings;
 * `serverAt` is the `Date` header of the last answer (ms, whole seconds) — how far this PC's clock is off.
 */
export type ShipListing = StorePaint & { /** Warbond: new money only, store credit cannot pay it. */ warbond: boolean };
/** `ids`: only those SKUs (`skus.ids`, one small request) — the wave watch polls just the listing you watch. */
export async function fetchShipListings(ids?: number[]): Promise<{ items: ShipListing[]; serverAt: number | null }> {
  let serverAt: number | null = null;
  const items: ShipListing[] = [];
  for (let page = 1; page < 10; page++) {
    if (page > 1) await sleep(PAGE_GAP);
    const res = await fetch(SEARCH, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ operationName: 'GetBrowseListingQuery', variables: { query: { page, limit: 100, skus: { products: ['72'], ...(ids?.length ? { ids: ids.map(String) } : {}) } } }, query: LISTING_QUERY }]),
    });
    if (!res.ok) throw new Error(`RSI store: HTTP ${res.status}`);
    const d = Date.parse(res.headers.get('date') ?? '');
    if (Number.isFinite(d)) serverAt = d;
    const body = (await res.json()) as { data?: { store: { listing: { resources: RawListing[]; totalCount: number } } }; errors?: { message: string }[] }[];
    const listing = body[0]?.data?.store.listing;
    if (!listing) throw new Error(`RSI store: ${body[0]?.errors?.[0]?.message ?? 'no data'}`);
    items.push(...listing.resources.map((r) => ({ ...mapListing(r), warbond: !!r.isWarbond || /warbond/i.test(r.name) })));
    if (listing.resources.length < 100 || items.length >= listing.totalCount) break;
  }
  return { items, serverAt };
}

/** Every listing for the given product-type ids (all pages). */
async function fetchListing(products: string[], what = 'listing'): Promise<RawListing[]> {
  const out: RawListing[] = [];
  for (let page = 1; page < 30; page++) {
    if (page > 1) await sleep(PAGE_GAP);
    const res = await rsiFetch(SEARCH, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ operationName: 'GetBrowseListingQuery', variables: { query: { page, limit: 100, skus: { products } } }, query: LISTING_QUERY }]),
    });
    if (!res.ok) throw new Error(`RSI store ${what}: HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { store: { listing: { resources: RawListing[]; totalCount: number } } }; errors?: { message: string }[] }[];
    const listing = body[0]?.data?.store.listing;
    if (!listing) throw new Error(`RSI store ${what}: ${body[0]?.errors?.[0]?.message ?? 'no data'}`);
    out.push(...listing.resources);
    if (listing.resources.length < 100 || out.length >= listing.totalCount) break;
  }
  return out;
}

export async function fetchPaints(): Promise<PaintCatalog> {
  return { at: Date.now(), paints: (await fetchListing([PAINT_PRODUCT], 'paints')).map(mapListing) };
}

/** Everything the pledge store lists in the categories above (one request per 100 items per category, paced `PAGE_GAP` apart). */
export async function fetchStoreItems(): Promise<StoreListing> {
  const items: StoreItem[] = [];
  const seen = new Set<number>();
  for (const [i, c] of STORE_CATEGORIES.entries()) {
    if (i) await sleep(PAGE_GAP);
    for (const r of await fetchListing(c.products, c.label.toLowerCase())) {
      const it = mapListing(r);
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      const contents: StoreContent[] = (r.gameItems ?? []).filter((g) => g?.name).map((g) => ({ name: g.name.replace(/\s+/g, ' ').trim(), ...(g.__typename === 'ShipGameItem' ? { ship: true as const } : {}) }));
      items.push({ ...it, category: c.id, subtitle: (r.subtitle ?? '').trim(), vip: !!r.isVip, warbond: !!r.isWarbond || /warbond/i.test(it.name), tags: (r.tags ?? []).map((g) => g.name.trim()).filter(Boolean), stockLevel: r.stock?.level ?? undefined, contents });
    }
  }
  return { at: Date.now(), items, subscriber: await fetchSubscriberBadge().catch(() => null) };
}

/** Same paint in the hangar and the store? Titles differ in suffix only ("… Livery" vs "… Paint"). */
/** Manufacturer names RSI sometimes puts in front of the hull ("Drake Dragonfly - Coalfire Paint" vs "Dragonfly - Coalfire Paint"). */
const MAKERS =
  /^(drake( interplanetary)?|anvil( aerospace)?|aegis( dynamics)?|origin( jumpworks)?|roberts space industries|rsi|misc|musashi industrial (and|&) starflight concern|crusader( industries)?|argo( astronautics)?|consolidated outland|cnou|c\.o\.|kruger( intergalactic)?|tumbril( land systems)?|greycat( industrial)?|banu|esperia|gatac( manufacture)?|mirai|aopoa|vanduul|xi'?an|xnaa|kastak( arms)?) /;
const paintKeys = new Map<string, string>();
/** Memoized like `shipKey`: paint matching keys every hangar / store title against every other. */
export function paintKey(title: string): string {
  let k = paintKeys.get(title);
  if (k !== undefined) return k;
  k = title
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*[-–—:]\s*/g, ' ')
    .replace(/\b(paint|livery|skin)\b/g, ' ')
    .replace(/[^a-z0-9']+/g, ' ')
    .trim()
    .replace(MAKERS, '')
    .replace(/^f7[a-z]? (?=hornet\b)/, '') // "F7 Hornet Mk II - Tigerveil Paint" on the store, "Hornet Mk II - Tigerveil Paint" in the hangar
    .replace(/'/g, '')
    .trim();
  if (paintKeys.size > 5000) paintKeys.clear();
  paintKeys.set(title, k);
  return k;
}
/** RSI cuts long item titles short on the hangar page ("Lightning Bolt Co. Atzkav 'Starwalker' Sniper R..."). */
const CUT = /\s*(?:\.{3}|…)\s*$/;
/** A hangar title RSI cut short → the `paintKey` of what is left (matched as a prefix); null for a whole title. */
export const cutKey = (title: string): string | null => (CUT.test(title) ? paintKey(title.replace(CUT, '')) || null : null);
