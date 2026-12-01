/**
 * RSI account pages → data. Server-rendered HTML fetched page by page (logged-in session cookies):
 * - Hangar `/account/pledges?page=N` — `.list-items > li`, hidden inputs `.js-pledge-id|name|value`,
 *   `.js-upgrade-data` (JSON: match_items / target_items) for CCUs, `.items .item` with `.title` + `.kind`.
 *   Structure as used by HangarXPLOR (MIT, updated 2026-04).
 * - Buyback `/account/buy-back-pledges?page=N` — **unverified**: `article.pledge` / list items with a heading,
 *   `dt/dd` pairs (Last Modified, Contained) and buyback links/buttons carrying data-* ids for CCUs.
 * Parsers take a ParentNode (DOMParser output in the hub page; happy-dom in tests). Pure otherwise.
 */

export type PledgeType = 'ship' | 'package' | 'combo' | 'upgrade' | 'paint' | 'gear' | 'hangar' | 'subscriber' | 'other';

export interface PledgeItem {
  title: string;
  kind: string;
  /** RSI's own thumbnail for the item on the hangar page (media.robertsspaceindustries.com) — the only picture of a paint the store no longer lists. */
  image?: string;
  /** The name you gave this ship (`.custom-name-text` inside the item); absent when unnamed and on saves from before it was read. */
  customName?: string;
}

/** A ship in a pledge RSI lets you name (its Rename button): one entry of `js-pledge-nameable-ships`. */
export interface NameableShip {
  /** RSI's `membership_id` — keys the reservation map and the rename form. '' on a bare-string entry. */
  id: string;
  /** `default_name`: the hull as RSI lists it. */
  ship: string;
  /** `custom_name`: the name the ship carries now. */
  customName?: string;
  /** The unique name reserved for this ship (`js-pledge-name-reservations[membership_id]`) — lost if you rename it. */
  reservedName?: string;
  /** From a `<Hull> Name Reservation` item in the pledge, with no matching RSI rename entry. */
  token?: boolean;
}

export interface Upgrade {
  fromId: number | null;
  fromName: string;
  toId: number | null;
  toName: string;
}

export interface Pledge {
  id: number;
  name: string;
  /** Melt value in USD (0 for gifted / no-value items, and for items bought in game — see `uec`). */
  value: number;
  /** Price in UEC when RSI lists the pledge in UEC (bought in game with aUEC/UEC, not real money); `value` is 0 then. */
  uec?: number;
  /** "Created" date text as shown (e.g. "October 01, 2026"). */
  date: string;
  type: PledgeType;
  items: PledgeItem[];
  /** Ship titles inside the pledge (as listed, not normalized). */
  ships: string[];
  upgrade: Upgrade | null;
  lti: boolean;
  /** Insurance as listed: 'LTI', '120 mo', '6 mo', … or '' when the pledge lists none. */
  insurance: string;
  warbond: boolean;
  giftable: boolean;
  meltable: boolean;
  /** Contains a Star Citizen / Squadron 42 game package. */
  hasGame: boolean;
  /** Upgraded ship (a CCU was applied — RSI marks it `.upgraded`). */
  upgraded: boolean;
  /** Every ship name in the pledge, joined with ", " (search, CSV). Per ship: `PledgeItem.customName`. */
  nickname: string;
  /** Hangar page it was read from (`/account/pledges?page=N&pagesize=50`) — for "open in hangar" links. */
  page?: number;
  /** The pledge's own picture on the hangar row (`.image` outside `.items`); for a one-paint pledge that is the paint. */
  image?: string;
  /** RSI's `js-pledge-not-buybackable`: melting it gives credit but it never shows up in buyback. */
  noBuyback?: boolean;
  /**
   * RSI's `js-pledge-currency`: the currency a melt pays out in — "Store Credit" → credit, anything else → cash. It is
   * NOT how the pledge was paid (every meltable pledge, even a $0 flair, says "Store Credit"). Absent on old saves.
   */
  paidWith?: 'credit' | 'cash';
  /** RSI's `js-pledge-configuration-value` in USD when above 0 (paid customization on top of the pledge). */
  configValue?: number;
  /** RSI's `.availability` text when it isn't the normal "Attributed" (e.g. still processing). */
  availability?: string;
  /**
   * Ships in the pledge RSI lets you name (`js-pledge-nameable-ships`: `[{membership_id, default_name, custom_name}]`)
   * with each one's reserved unique name. Saves before 0.16 hold none (the old reader missed `default_name`).
   */
  nameable?: NameableShip[];
  /** Every reserved unique name in the pledge (`js-pledge-name-reservations`: `{membership_id: name}`). */
  reservedNames?: string[];
  /** RSI's hidden fields as read, untouched (empty ones left out) — for the debug export. Absent on old saves. */
  raw?: Record<string, string>;
}

export interface BuybackItem {
  id: number;
  name: string;
  date: string;
  /** Contents as text: the *Also Contains* item titles joined with ", " when the page lists them, else RSI's summary ("5 items"). */
  contained: string;
  /** The *Also Contains* items (title + kind) when the page lists them. */
  items?: PledgeItem[];
  /** From the entry's own page (`/pledge/buyback/<id>`): buy-back price today, cents, and the list price it is discounted from. */
  price?: number;
  listPrice?: number;
  /** Store SKU of the buy-back (the Add to cart button's `data-sku`). */
  sku?: number;
  /** When the detail page was read (ms). */
  detailAt?: number;
  type: PledgeType;
  upgrade: Upgrade | null;
  /** Link to buy it back (null when RSI shows no action, e.g. token limit). */
  url: string | null;
}

import { csvCell } from './download';
import { text, textNodes } from './dom';
import { parseAmount, parseMoney, r2 } from './money';
export { parseMoney };
const val = (root: ParentNode, sel: string) => (root.querySelector(sel) as HTMLInputElement | null)?.value?.trim() ?? '';

const PREFIX = /^(add-ons|standalone ships?|combo|package|packages|ship upgrades|extras|paints|gear|subscribers?) - /i;
export const cleanName = (s: string) => s.replace(/\s{2,}/g, ' ').replace(PREFIX, '').trim();

/** "Warbond" in a pledge / SKU / order-line name (RSI also abbreviates to WB). */
export const isWarbond = (s: string) => /\b(warbond|war bond|wb)\b/i.test(s);

export function parseUpgradeJson(raw: string | null | undefined): Upgrade | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    const from = d?.match_items?.[0];
    const to = d?.target_items?.[0];
    if (!from || !to) return null;
    return { fromId: from.id != null ? Number(from.id) : null, fromName: String(from.name ?? ''), toId: to.id != null ? Number(to.id) : null, toName: String(to.name ?? '') };
  } catch {
    return null;
  }
}

/** "Upgrade - Cutlass Black to Constellation Andromeda Warbond Edition" → names (fallback when no JSON). */
export function upgradeFromName(name: string): Upgrade | null {
  const m = cleanName(name).match(/^(?:upgrade\s*-\s*)?(.+?)\s+to\s+(.+?)(?:\s+(?:warbond edition|standard edition|warbond|wb))?$/i);
  return m ? { fromId: null, fromName: m[1]!.trim(), toId: null, toName: m[2]!.trim() } : null;
}

/** FPS gear by its name, for the rows RSI gives no item kind: armour sets, weapons, career kits. */
const GEAR_NAME = /\b(armou?r|helmet|undersuit|backpack|rifle|pistol|smg|shotgun|sniper|lmg|carbine|knife|multi-?tool|medical device|career kit|(exploration|flight|pressure) suit)\b/i;

export function classify(name: string, items: PledgeItem[], upgrade: Upgrade | null): PledgeType {
  const kinds = items.map((i) => i.kind.toLowerCase());
  const shipCount = kinds.filter((k) => k === 'ship').length;
  const lower = name.toLowerCase();
  if (upgrade || /^upgrade\b/.test(lower)) return 'upgrade';
  if (items.some((i) => /digital download/i.test(i.title))) return 'package';
  if (shipCount > 1) return 'combo';
  if (shipCount === 1) return 'ship';
  if (/subscri/.test(lower)) return 'subscriber';
  if (/paint|livery|skin/.test(lower) || kinds.includes('skin')) return 'paint';
  if (/hangar/.test(lower) || kinds.includes('hangar decoration')) return 'hangar';
  if (kinds.some((k) => /fps|armor|weapon|component|equipment/.test(k))) return 'gear';
  if (GEAR_NAME.test(name) || items.some((i) => GEAR_NAME.test(i.title))) return 'gear';
  return 'other';
}

/** JSON in a `<script type="application/json">` the hangar row carries; [] when missing / null / unparsable. Strings or objects with a name-ish field. */
function jsonOf(root: ParentNode, sel: string): unknown {
  try {
    return JSON.parse(root.querySelector(sel)?.textContent?.trim() || 'null') as unknown;
  } catch {
    return null;
  }
}

/** RSI's rename data on a hangar row → one entry per nameable ship, reserved name joined in by `membership_id`. */
export function nameableShips(root: ParentNode): NameableShip[] {
  const list = jsonOf(root, '.js-pledge-nameable-ships');
  const res = jsonOf(root, '.js-pledge-name-reservations');
  const reserved = res && typeof res === 'object' && !Array.isArray(res) ? (res as Record<string, unknown>) : {};
  const str = (x: unknown) => (typeof x === 'string' || typeof x === 'number' ? String(x).trim() : '');
  return (Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list) : []).flatMap((x): NameableShip[] => {
    if (typeof x === 'string') return x.trim() ? [{ id: '', ship: x.trim() }] : [];
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const id = str(o.membership_id ?? o.id);
    const ship = str(o.default_name ?? o.name ?? o.title);
    if (!ship) return [];
    const customName = str(o.custom_name);
    const reservedName = id ? str(reserved[id]) : '';
    return [{ id, ship, ...(customName ? { customName } : {}), ...(reservedName ? { reservedName } : {}) }];
  });
}

/** `Odin Name Reservation` → `Odin`; '' when the title is not a name-reservation item. */
export const reservationHull = (title: string): string => /^(.+?)\s+name reservation\b/i.exec(title.trim())?.[1]?.trim() ?? '';

/**
 * A pledge's nameable ships: RSI's rename entries, plus one per `<Hull> Name Reservation` item whose hull no rename
 * entry covers (prefix match: a Carrack reservation covers "Carrack Expedition"). Tolerates odd old saves.
 */
export function nameablesOf(p: Pick<Pledge, 'nameable'> & { items?: Pledge['items'] }): NameableShip[] {
  const ns = Array.isArray(p.nameable) ? p.nameable.filter((n): n is NameableShip => !!n && typeof n === 'object' && typeof n.ship === 'string') : [];
  const lc = (x: string) => x.toLowerCase();
  const tokens = (Array.isArray(p.items) ? p.items : [])
    .map((i) => reservationHull(i?.title ?? ''))
    .filter((h, i, a) => h && a.indexOf(h) === i && !ns.some((n) => lc(n.ship).startsWith(lc(h))));
  return [...ns, ...tokens.map((ship) => ({ id: '', ship, token: true }))];
}

/** 'named': a ship in it carries a name (RSI name, reserved name, or `.custom-name-text`) · 'open': nameable (rename entry or Name Reservation item), none named · 'none': neither. */
export function namingOf(p: Pick<Pledge, 'nameable' | 'nickname' | 'reservedNames'> & { items?: Pledge['items'] }): 'named' | 'open' | 'none' {
  const ns = nameablesOf(p);
  if (p.nickname || p.reservedNames?.length || ns.some((n) => n.customName || n.reservedName)) return 'named';
  return ns.length ? 'open' : 'none';
}

function jsonNames(root: ParentNode, sel: string): string[] {
  try {
    const v = JSON.parse(root.querySelector(sel)?.textContent?.trim() || 'null') as unknown;
    const list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
    return list
      .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? String((x as Record<string, unknown>).name ?? (x as Record<string, unknown>).ship_name ?? (x as Record<string, unknown>).title ?? '') : ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** `style="background-image:url(…)"` or an `<img src>` under `el`, absolute; '' when none. */
export function imageOf(el: Element | null): string {
  if (!el) return '';
  const img = el.matches('img') ? (el as HTMLImageElement) : el.querySelector('img');
  const raw = img?.getAttribute('src') || /url\((['"]?)(.*?)\1\)/.exec(el.getAttribute('style') ?? '')?.[2] || '';
  if (!raw) return '';
  try {
    return new URL(raw, 'https://robertsspaceindustries.com').href;
  } catch {
    return '';
  }
}

function parseItems(root: ParentNode): PledgeItem[] {
  const out: PledgeItem[] = [];
  for (const it of root.querySelectorAll('.items .item, .item')) {
    const title = text(it.querySelector('.title'));
    const kind = text(it.querySelector('.kind'));
    // A named ship sits inside its own item, so two copies of one hull with different names stay two items.
    const customName = text(it.querySelector('.custom-name-text'));
    if (!title || out.some((o) => o.title === title && o.kind === kind && (o.customName ?? '') === customName)) continue;
    const image = imageOf(it.querySelector('.image, img'));
    out.push({ title, kind, ...(image ? { image } : {}), ...(customName ? { customName } : {}) });
  }
  return out;
}

/** Insurance from item titles / pledge name: "Lifetime Insurance" → LTI, "120 Month Insurance" → 120 mo, "10 Year …" → 120 mo. */
export function parseInsurance(text: string): string {
  if (/lifetime insurance|\blti\b/i.test(text)) return 'LTI';
  const months = [...text.matchAll(/(\d+)[\s-]*(month|year)s?[\s-]*insurance/gi)].map((m) => Number(m[1]) * (m[2]!.toLowerCase() === 'year' ? 12 : 1));
  return months.length ? `${Math.max(...months)} mo` : '';
}

/** Account balances shown in the hangar sidebar: store credit (USD), UEC, REC. */
export interface Credits {
  usd: number;
  uec: number;
  rec: number;
}

/** Credits box of /account/billing (`div.credits > div.credit-line`): store credit, UEC, REC. null if absent (logged out / other page). */
export function parseCredits(root: ParentNode): Credits | null {
  const text = textNodes(root);
  // Numbers may be split over elements ("$ 812 . 17"): grab the whole digit/space/comma/dot run, then squash it.
  const num = (re: RegExp) => {
    const m = re.exec(text);
    const n = m ? Number(m[1]!.replace(/[^\d.]/g, '')) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const N = '(\\d(?:[\\d,\\s]*\\d)?(?:\\s*\\.\\s*\\d+)?)'; // digits with commas/spaces inside, optional decimals
  // /account/billing: "$812.17 USD STORE CREDITS · ¤45,000 UEC · ¤1,440,000 REC" (amount, then label).
  // Other layouts put the label first ("Store credit $812.17"); try both.
  const usd = num(new RegExp(`\\$\\s*${N}\\s*USD\\s*STORE CREDITS?`, 'i')) ?? num(new RegExp(`store credits?[\\s:]*\\$?\\s*${N}`, 'i'));
  if (usd == null) return null;
  const uec = num(new RegExp(`¤\\s*${N}\\s*UEC\\b`, 'i')) ?? num(new RegExp(`\\bUEC[\\s:]*¤?\\s*${N}`, 'i')) ?? 0;
  const rec = num(new RegExp(`¤\\s*${N}\\s*REC\\b`, 'i')) ?? num(new RegExp(`\\bREC[\\s:]*¤?\\s*${N}`, 'i')) ?? 0;
  return { usd, uec, rec };
}

/** When `parseCredits` finds nothing: what the page says near "credit" / "UEC" and any credit-ish class names. */
export function creditsDebug(root: ParentNode): string {
  const text = textNodes(root);
  const near = (re: RegExp) => {
    const m = re.exec(text);
    return m ? `“…${text.slice(Math.max(0, m.index - 60), m.index + 120)}…”` : '(not on page)';
  };
  const classes = [...root.querySelectorAll('[class*="credit" i], [class*="balance" i], [class*="wallet" i], [class*="uec" i]')]
    .map((e) => `${e.tagName.toLowerCase()}.${(e as HTMLElement).className}`)
    .slice(0, 8);
  const signedIn = !!root.querySelector('.list-items');
  return `${signedIn ? 'hangar list present' : 'no hangar list (logged out?)'} · near "credit": ${near(/credit/i)} · near "UEC": ${near(/\bUEC\b/)} · elements: ${classes.join(', ') || 'none'}`;
}

const RAW_FIELDS = { value: '.js-pledge-value', currency: '.js-pledge-currency', configValue: '.js-pledge-configuration-value', notBuybackable: '.js-pledge-not-buybackable' } as const;
/** The hidden inputs money and flags are parsed from, plus the availability text, as RSI wrote them. */
function rawFields(li: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, sel] of Object.entries(RAW_FIELDS)) {
    const v = val(li, sel);
    if (v) out[k] = v;
  }
  const av = text(li.querySelector('.availability'));
  if (av) out.availability = av;
  return out;
}

/** Parse one hangar page. Returns [] for an empty page. */
export function parseHangarPage(root: ParentNode): Pledge[] {
  const out: Pledge[] = [];
  for (const li of root.querySelectorAll('.list-items > li')) {
    if (li.querySelector('.empty-list')) continue;
    const rawName = val(li, '.js-pledge-name');
    const id = parseInt(val(li, '.js-pledge-id'), 10);
    if (!rawName || !Number.isFinite(id)) continue;
    const name = cleanName(rawName);
    const image = imageOf([...li.querySelectorAll('.image, img')].find((e) => !e.closest('.items')) ?? null);
    const items = parseItems(li);
    // A picture repeated on several items (or equal to the row's) is the pledge's art, not the item's: drop it there.
    const seenImg = new Map<string, number>();
    for (const it of items) if (it.image) seenImg.set(it.image, (seenImg.get(it.image) ?? 0) + 1);
    for (const it of items) if (it.image && (it.image === image || (seenImg.get(it.image) ?? 0) > 1)) delete it.image;
    const upgrade = parseUpgradeJson(val(li, '.js-upgrade-data')) ?? (/^upgrade\b/i.test(name) ? upgradeFromName(name) : null);
    const ships = items.filter((i) => i.kind.toLowerCase() === 'ship').map((i) => i.title);
    const titles = items.map((i) => i.title).join(' | ');
    // In-game purchases carry their UEC price in the same field ("¤15,000 UEC"): not dollars.
    const price = parseAmount(val(li, '.js-pledge-value'));
    const inGame = price.currency === 'UEC';
    const value = inGame ? 0 : price.amount;
    out.push({
      id,
      name,
      value,
      ...(inGame ? { uec: Math.abs(price.amount) } : {}),
      date: text(li.querySelector('.date-col')).replace(/^created:?\s*/i, ''),
      type: classify(name, items, upgrade),
      items,
      ships,
      upgrade,
      lti: /lifetime insurance/i.test(titles) || /\blti\b/i.test(name),
      insurance: parseInsurance(`${titles} | ${name}`),
      warbond: isWarbond(name),
      giftable: [...li.querySelectorAll('.label')].some((l) => /gift/i.test(l.textContent ?? '')) || !!li.querySelector('.js-gift'),
      meltable: !!li.querySelector('.js-reclaim'),
      hasGame: /digital download/i.test(titles),
      upgraded: !!li.querySelector('.upgraded'),
      nickname: [...li.querySelectorAll('.custom-name-text')].map((e) => text(e)).filter(Boolean).join(', '),
      ...(image ? { image } : {}),
      ...(val(li, '.js-pledge-not-buybackable') === '1' ? { noBuyback: true } : {}),
      // "UEC" (in-game buy; RSI's button says Exchange) pays back neither credit nor cash.
      ...((cur) => (cur && !/\buec\b/i.test(cur) ? { paidWith: /store credit/i.test(cur) ? ('credit' as const) : ('cash' as const) } : {}))(val(li, '.js-pledge-currency')),
      ...((cv) => (cv > 0 ? { configValue: cv } : {}))(parseMoney(val(li, '.js-pledge-configuration-value'))),
      ...((av) => (av && !/^attributed$/i.test(av) ? { availability: av } : {}))(text(li.querySelector('.availability'))),
      ...((n) => (n.length ? { nameable: n } : {}))(nameableShips(li)),
      ...((n) => (n.length ? { reservedNames: n } : {}))(jsonNames(li, '.js-pledge-name-reservations')),
      raw: rawFields(li),
    });
  }
  return out;
}

function dd(root: ParentNode, label: RegExp): string {
  for (const dt of root.querySelectorAll('dt')) if (label.test(dt.textContent ?? '')) return text(dt.nextElementSibling);
  return '';
}

/**
 * The *Also Contains* list of a buyback / hangar block when it isn't the `.items .item` markup: the element whose own
 * text is "Also Contains" (or "Contains"), then the titles of its next sibling's children (one element per item — in
 * copied text they run together: "Meteor - Disco PaintMeteor - Shimmer Paint").
 */
function alsoContains(block: ParentNode): PledgeItem[] {
  for (const el of block.querySelectorAll('h2, h3, h4, h5, h6, dt, label, span, div, p, strong')) {
    if (el.children.length > 1 || !/^\s*(also\s+)?contains:?\s*$/i.test(el.textContent ?? '')) continue;
    const next = el.nextElementSibling;
    if (!next) continue;
    const nodes = next.children.length ? [...next.children] : [next];
    const titles = nodes.map((n) => text(n.querySelector('.title') ?? n)).filter(Boolean);
    if (titles.length) return titles.map((title) => ({ title, kind: '' }));
  }
  return [];
}

export interface BuybackDetail {
  items: PledgeItem[];
  price: number | null;
  listPrice: number | null;
  sku: number | null;
  /** "You have N opportunity to buy back a pledge with store credits". */
  opportunities: number | null;
}

/**
 * A buyback entry's own page (`/pledge/buyback/<id>`, verified on a saved page 2026-10-13): `h1` / `.buy-back-title`,
 * `.package-listing.ship ul li` (ships) and `.package-listing.item ul li` (*Also Contains*), `.final-price[data-value]`
 * (cents) with `.original-price` when discounted, `a.js-buy-back[data-sku]`, `.buy-back-warning strong` (tokens left).
 */
export function parseBuybackDetail(root: ParentNode): BuybackDetail {
  const items: PledgeItem[] = [];
  for (const li of root.querySelectorAll('.package-listing.ship ul li')) {
    // A ship entry nests name, "Manufacturer: …", "Focus: …" and a "ship page" link; keep the name only.
    const named = text(li.querySelector('.title, .name, h3, h4, h5, strong'));
    const t = (named || text(li).split(/\s*(?:Manufacturer|Focus)\s*:/)[0]!).replace(/^\s*ship:\s*/i, '').replace(/\s*ship page\s*$/i, '').trim();
    if (t) items.push({ title: t, kind: 'Ship' });
  }
  for (const li of root.querySelectorAll('.package-listing.item ul li, .package-listing:not(.ship) ul li')) {
    const t = text(li);
    if (t && !items.some((i) => i.title === t)) items.push({ title: t, kind: '' });
  }
  const final = root.querySelector<HTMLElement>('.final-price[data-value]');
  const price = final ? Number(final.dataset.value) : null;
  const orig = text(root.querySelector('.original-price'));
  const listPrice = orig ? Math.round(parseMoney(orig) * 100) : null;
  const skuRaw = root.querySelector<HTMLElement>('.js-buy-back[data-sku], [data-sku]')?.dataset.sku;
  return { items, price: Number.isFinite(price as number) ? price : null, listPrice: listPrice || null, sku: skuRaw ? Number(skuRaw) : null, opportunities: parseBuybackTokens(root) };
}

/**
 * Credit Buy-Back tokens a buy-back page shows ("You have 1 opportunity to buy back a pledge with store credits"):
 * the number, or null when the page has no such notice. On the queue (list) page no notice means no token.
 */
export function parseBuybackTokens(root: ParentNode): number | null {
  const strong = text(root.querySelector('.buy-back-warning strong'));
  if (/^\d+$/.test(strong)) return Number(strong);
  // the notice by its words, wherever the page puts it (the queue page's markup is not verified)
  const all = (root as Document).body?.textContent ?? root.textContent ?? '';
  const m = /you have\s+(\d+)\s+opportunit(?:y|ies)\s+to buy back/i.exec(all.replace(/\s+/g, ' '));
  return m ? Number(m[1]) : null;
}

/** Parse one buyback page (defensive — markup unverified). */
export function parseBuybackPage(root: ParentNode): BuybackItem[] {
  const out: BuybackItem[] = [];
  const blocks = root.querySelectorAll('article.pledge, .list-items > li, .pledge');
  for (const b of blocks) {
    if (b.parentElement?.closest('article.pledge, .pledge')) continue; // nested match
    const name = cleanName(text(b.querySelector('h1, h3, .title-col h3, .information h1')));
    if (!name) continue;
    const btn = b.querySelector<HTMLElement>('[data-pledgeid], [data-pledge-id], a[href*="buyback"]');
    const idRaw = btn?.dataset.pledgeid ?? btn?.dataset.pledgeId ?? btn?.getAttribute('href')?.match(/(\d+)\/?$/)?.[1] ?? '';
    const id = parseInt(idRaw, 10);
    const fromId = btn?.dataset.fromshipid ? Number(btn.dataset.fromshipid) : null;
    const toId = btn?.dataset.toshipid ? Number(btn.dataset.toshipid) : null;
    let upgrade: Upgrade | null = null;
    if (fromId != null || toId != null || /^upgrade\b/i.test(name)) {
      const byName = upgradeFromName(name);
      upgrade = { fromId, toId, fromName: byName?.fromName ?? '', toName: byName?.toName ?? '' };
    }
    // Contents: the *Also Contains* item list when the page has one (named items beat RSI's "5 items" summary).
    const listed = parseItems(b).filter((i) => i.title !== name);
    const items = listed.length ? listed : alsoContains(b);
    const summary = dd(b, /contained/i);
    const contained = items.length ? items.map((i) => i.title).join(', ') : summary;
    const href = b.querySelector<HTMLAnchorElement>('a[href*="buyback"]')?.getAttribute('href') ?? null;
    out.push({
      id: Number.isFinite(id) ? id : 0,
      name,
      date: dd(b, /last modified|date/i),
      contained,
      ...(items.length ? { items } : {}),
      type: classify(name, items.length ? items : contained.split(/,\s*/).filter(Boolean).map((title) => ({ title, kind: '' })), upgrade),
      upgrade,
      url: href ? new URL(href, 'https://robertsspaceindustries.com').href : null,
    });
  }
  return out;
}

export interface HangarTotals {
  pledges: number;
  value: number;
  ships: number;
  upgrades: number;
  /** Ships on LTI pledges (a pack's ships each count), so it lines up with `ships`. */
  lti: number;
  /** Pledges with LTI (what the Insurance filter counts). */
  ltiPledges: number;
  giftable: number;
  byType: Record<PledgeType, { count: number; value: number }>;
}

export function totals(list: Pledge[]): HangarTotals {
  const byType = {} as HangarTotals['byType'];
  for (const p of list) {
    const t = (byType[p.type] ??= { count: 0, value: 0 });
    t.count++;
    t.value += p.value;
  }
  return {
    pledges: list.length,
    value: r2(list.reduce((s, p) => s + p.value, 0)),
    ships: list.reduce((s, p) => s + p.ships.length, 0),
    upgrades: list.filter((p) => p.upgrade).length,
    lti: list.reduce((s, p) => s + (p.lti ? p.ships.length : 0), 0),
    ltiPledges: list.filter((p) => p.lti).length,
    giftable: list.filter((p) => p.giftable).length,
    byType,
  };
}

/** The shared CSV cell (hangar, items, CCU exports). */
export const cell = csvCell;

export function hangarCsv(list: Pledge[]): string {
  const head = ['id', 'name', 'type', 'value_usd', 'date', 'ships', 'lti', 'insurance', 'warbond', 'giftable', 'meltable', 'upgrade_from', 'upgrade_to', 'melt_currency', 'buyback', 'nickname'];
  return [
    head.join(','),
    ...list.map((p) =>
      [p.id, p.name, p.type, p.value, p.date, p.ships.join('; '), p.lti, p.insurance, p.warbond, p.giftable, p.meltable, p.upgrade?.fromName ?? '', p.upgrade?.toName ?? '', p.paidWith ?? '', p.noBuyback ? 'no' : '', p.nickname]
        .map(cell)
        .join(','),
    ),
  ].join('\n');
}


/** Page size every hangar read uses — a pledge's page is its position in the list (RSI order) at this size. */
export const HANGAR_PAGE = 50;

export type HangarState = 'none' | 'partial' | 'complete';
/**
 * How far the saved hangar can be trusted. `partial` = a load that stopped part-way (Stop, error, refresh — saved
 * after every page with `complete: false`): pledges on the unread pages are missing, so anything judging ownership
 * ("not in hangar", add missing to cart) or exporting the fleet must not take it for the whole hangar. A save from
 * before the flag existed counts as complete.
 */
export function hangarState(h: { pledges: readonly unknown[]; complete?: boolean; page?: number } | null | undefined): HangarState {
  if (!h?.pledges.length) return 'none';
  return h.complete === false ? 'partial' : 'complete';
}

const rowOf = new WeakMap<Pledge[], Map<number, number>>();
/**
 * Hangar page a pledge sits on (gift / melt / reclaim happen there). Page = the one it was read from, else from its
 * index in the saved list. `rsiplus=<id>` makes the RSI content script scroll to and highlight that pledge;
 * `rsiplus_do=melt|gift|apply` also opens RSI's own melt / gift / apply-upgrade dialog for it (the password is typed
 * there, never in RSI+). With `apply`, `onto` = the pledge the upgrade is meant for: the content script points at its
 * row in RSI's list (`rsiplus_on`) — it selects nothing.
 */
export function hangarUrl(all: Pledge[], id: number, action?: 'melt' | 'gift' | 'apply', gone?: ReadonlySet<number>, onto?: number): string {
  // One id → row map per list: a table builds a link for each of its 500 rows.
  let rows = rowOf.get(all);
  if (!rows || rows.size !== all.length) rowOf.set(all, (rows = new Map(all.map((p, i) => [p.id, i]))));
  const idx = rows.get(id) ?? -1;
  // RSI only removes rows, so every pledge after a melted one moves up by one: with `gone` (melted since the
  // hangar was read, still in `all`), the page comes from the index minus the gone rows above it.
  let before = 0;
  if (gone?.size && idx >= 0) for (let i = 0; i < idx; i++) if (gone.has(all[i]!.id)) before++;
  // RSI serves 10 a page whatever `pagesize` says: go by how many pledges were actually read from page 1.
  const per = before ? all.filter((p) => p.page === 1).length || HANGAR_PAGE : HANGAR_PAGE;
  const page = before ? Math.floor((idx - before) / per) + 1 : (all[idx]?.page ?? (idx >= 0 ? Math.floor(idx / HANGAR_PAGE) + 1 : 1));
  return `https://robertsspaceindustries.com/account/pledges?page=${page}&pagesize=${HANGAR_PAGE}&rsiplus=${id}${action ? `&rsiplus_do=${action}` : ''}${action === 'apply' && onto ? `&rsiplus_on=${onto}` : ''}`;
}

/**
 * A saved hangar brought up to date without reading it all again: the pledges in `gone` taken out (an upgrade that was
 * applied), and each pledge in `fresh` put in place of the saved one with that id (the pledge it was applied to, as it
 * reads now). Order and the other pledges are untouched; a fresh pledge the hangar does not have is ignored — a new
 * pledge needs a real reload to land in the right place. Returns the same array when nothing changes.
 */
export function patchHangar(saved: Pledge[], gone: readonly number[], fresh: readonly Pledge[]): Pledge[] {
  const out = new Set(gone);
  const byId = new Map(fresh.map((p) => [p.id, p]));
  let changed = false;
  const next: Pledge[] = [];
  for (const p of saved) {
    if (out.has(p.id)) {
      changed = true;
      continue;
    }
    const f = byId.get(p.id);
    if (f && JSON.stringify({ ...f, page: 0 }) !== JSON.stringify({ ...p, page: 0 })) {
      changed = true;
      next.push({ ...f, page: f.page ?? p.page });
    } else next.push(p);
  }
  return changed ? next : saved;
}

/** Identical pledges stacked into one row: same name, type, value, contents, LTI / warbond / upgrade. */
export interface PledgeStack {
  key: string;
  /** Representative (the newest entry). */
  rep: Pledge;
  entries: Pledge[];
}

export function stackKey(p: Pledge): string {
  const items = p.items.map((i) => `${i.title.toLowerCase().trim()}|${i.kind.toLowerCase()}`).sort();
  const up = p.upgrade ? `${p.upgrade.fromName}>${p.upgrade.toName}`.toLowerCase() : '';
  return [p.type, p.name.toLowerCase().trim(), p.value, p.lti, p.insurance, p.warbond, p.meltable, up, ...items].join('\u0001');
}

/** Keeps the input order (first occurrence = position); entries keep their order within a stack. */
export function stackPledges(list: Pledge[]): PledgeStack[] {
  const m = new Map<string, PledgeStack>();
  for (const p of list) {
    const key = stackKey(p);
    const s = m.get(key);
    if (s) s.entries.push(p);
    else m.set(key, { key, rep: p, entries: [p] });
  }
  return [...m.values()];
}
