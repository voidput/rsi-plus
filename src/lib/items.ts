/**
 * Item-level view of the hangar: every `.items .item` of every pledge, categorized, merged by title, and
 * linked to ships (paints/components "fit" a ship family). Pure — input is the cached `Pledge[]` + catalog.
 * RSI item kinds (per HangarXPLOR): Ship, Skin, FPS Equipment, Component, Hangar decoration,
 * Hangar / RSIItem_kind_HANGARPASS, Insurance; game packages are titled "… Digital Download".
 */
import { cell, type Pledge } from './hangar';
import { itemKey } from './melt';
import { cutKey, matchShip, memoFor, paintKey, shipKey, type CatalogShip, type StorePaint } from './store';
import GAME_PAINTS from './data/game-paints.json';

export type Category = 'ship' | 'paint' | 'armor' | 'weapon' | 'fps' | 'component' | 'decoration' | 'hangar' | 'game' | 'insurance' | 'credits' | 'other';

export const CATEGORY_LABEL: Record<Category, string> = {
  ship: 'Ships & vehicles',
  paint: 'Paints',
  armor: 'Armor',
  weapon: 'FPS weapons',
  fps: 'Other FPS gear',
  component: 'Ship components',
  decoration: 'Hangar decorations',
  hangar: 'Hangars',
  game: 'Game packages',
  insurance: 'Insurance',
  credits: 'Credits',
  other: 'Other / flair',
};

const ARMOR = /\b(armou?r|helmet|undersuit|suit|core|arms|legs|backpack|torso|chest)\b/i;
const WEAPON = /\b(rifle|pistol|smg|shotgun|sniper|lmg|knife|launcher|grenade|carbine|weapon|blade)\b/i;

export function categorize(title: string, kind: string): Category {
  const k = kind.toLowerCase();
  if (/digital download/i.test(title)) return 'game';
  if (k === 'ship' || k === 'vehicle') return 'ship';
  if (k === 'insurance' || /\binsurance\b/i.test(title)) return 'insurance';
  if (k.includes('skin') || /\b(paint|livery|skin)\b/i.test(title)) return 'paint';
  if (k.includes('fps')) return ARMOR.test(title) ? 'armor' : WEAPON.test(title) ? 'weapon' : 'fps';
  if (k.includes('component')) return 'component';
  if (k.includes('decoration')) return 'decoration';
  if (k.includes('hangar')) return 'hangar';
  if (k.includes('credit') || /\b(uec|credits?)\b/i.test(title)) return 'credits';
  if (ARMOR.test(title) && /armou?r|helmet|undersuit/i.test(title)) return 'armor';
  return 'other';
}

/** Tokens that never identify a hull family on their own. */
const GENERIC = new Set(
  'mk ii iii iv v black red blue white green gold silver grey gray edition series paint livery skin pack bundle the and of with for best show limited special warbond standard lti wb plus'.split(
    ' ',
  ),
);

const families = new WeakMap<object, Map<string, string>>();
/**
 * Hull family of a catalog ship — the word paints are usually named after: "Cutlass Black" → "cutlass",
 * "F7C Hornet Mk II" → "hornet", "300i" → "300i". First non-generic token of ≥ 3 chars that isn't a short
 * model code (letters+digits like f7c, a2, c2) unless it's the only token.
 */
export function family(name: string, ships: CatalogShip[] = []): string {
  return ships.length ? memoFor(families, ships, name, () => findFamily(name, ships)) : findFamily(name, ships);
}
function findFamily(name: string, ships: CatalogShip[]): string {
  // Model lines the store paints as one ("100 series", "300 series"): 100i / 125a / 135c are one family, not three.
  const first = shipKey(name).split(' ').find(Boolean) ?? '';
  for (const [, hull, fam] of SERIES) if (hull.test(first)) return fam;
  const toks = coreTokens(name);
  if (ships.length) {
    // "L-22 Alpha Wolf" → wolf (a ship is called just Wolf), "F7C-M Super Hornet Mk II" → hornet, "Anvil Ballista
    // Snowblind" → ballista: the first word that is a whole ship name on its own names the line, not the first word.
    const bases = baseTokens(ships);
    const hit = toks.find((t) => bases.has(t));
    if (hit) return hit;
  }
  return toks[0] ?? shipKey(name).split(' ').filter(Boolean)[0] ?? '';
}
const MARK = /\bmk (iv|iii|ii|i|v)\b/;
/**
 * Hull *line* paints are shared across: the family plus the mark when the name has one — "Constellation Mk IV Aquila"
 * → "constellation mk iv", "Constellation Mk V Centaurus" → "constellation mk v" (different hulls, different paints),
 * "Cutlass Red" → "cutlass". Grouping (Paints by ship, My items, store paints per ship) goes by line; `family` stays
 * the mark-less key used to match a title to hulls (`sameMark` then keeps the right mark).
 */
export function line(name: string, ships: CatalogShip[] = []): string {
  const f = family(name, ships);
  const mk = MARK.exec(shipKey(name))?.[1];
  return f && mk ? `${f} mk ${mk}` : f;
}
/** Name words that can name a family: 3+ letters, not generic, not a model code (f7c, a2, c2). */
const coreTokens = (name: string) => shipKey(name).split(' ').filter((t) => t.length >= 3 && !GENERIC.has(t) && !/^[a-z]\d+[a-z]?$/.test(t));
const baseCache = new WeakMap<CatalogShip[], Set<string>>();
/** Words that are a whole ship name once model codes and generic words are dropped: wolf (L-21 Wolf), hornet (F7C Hornet Mk II), ballista, mole, pisces (C8 Pisces). */
function baseTokens(ships: CatalogShip[]): Set<string> {
  let set = baseCache.get(ships);
  if (!set) {
    set = new Set<string>();
    for (const s of ships) {
      const t = coreTokens(s.name);
      if (t.length === 1) set.add(t[0]!);
    }
    baseCache.set(ships, set);
  }
  return set;
}

const fitting = new WeakMap<object, Map<string, CatalogShip[]>>();
/**
 * Catalog ships an item (paint/component/…) is for: ships whose full name is in the title win (most specific);
 * otherwise every ship of the family named in the title. Empty when nothing matches.
 */
export function shipsFor(title: string, ships: CatalogShip[]): CatalogShip[] {
  return [...memoFor(fitting, ships, title, () => findFits(title, ships))];
}
/**
 * Hulls a paint fits by the game's own item ports (`data/game-paints.json`, built by scripts/game-paints.mjs from the
 * sc-gamedata dumps), as catalog ships. Null when the game data doesn't know the paint (then the title decides).
 * Hulls the catalog doesn't list (an in-game-only Wikelo variant) drop out; one the catalog matches by name stays.
 */
const gameFits = (GAME_PAINTS as { fits: Record<string, string[]> }).fits;
export function gamePaintFits(title: string, ships: CatalogShip[]): CatalogShip[] | null {
  const hulls = gameFits[paintKey(title.replace(/^paints?\s*[-–—:]\s*/i, ''))];
  if (!hulls || !ships.length) return null;
  const ids = new Set(ships.map((s) => s.id));
  const out = new Map<number, CatalogShip>();
  for (const h of hulls) {
    const s = matchShip(h, ships);
    if (s && ids.has(s.id)) out.set(s.id, s);
  }
  return out.size ? ships.filter((s) => out.has(s.id)) : null; // catalog order, like the title match
}
function findFits(title: string, ships: CatalogShip[]): CatalogShip[] {
  const game = gamePaintFits(title, ships);
  if (game) return game;
  // RSI paint titles put the hull before a dash ("Cutlass - Black and White Livery"): when that part names a
  // ship, match only it — otherwise colour words in the paint name ("Black") look like variants (Cutlass Black).
  const head = title.split(/\s[-–—:]\s/)[0]!;
  if (head !== title) {
    const hit = matchFor(head, ships);
    if (hit.length) return hit;
  }
  return matchFor(title, ships);
}

/** Store names for a whole model line: "100 series" = 100i / 125a / 135c, "300 series" = 300i / 315p / 325a / 350r. Third = the family key. */
const SERIES: [RegExp, RegExp, string][] = [
  [/\b100 series\b/, /^1\d\d[a-z]$/, '100 series'],
  [/\b300 series\b/, /^3\d\d[a-z]$/, '300 series'],
  // Greycat M-series: the store and the Wiki call the cart MXC, RSI's catalog MTC; its paints fit the MDC too
  // (Wiki: "can also be applied to other Greycat M-Series vehicles").
  [/\b(mxc|mtc|mdc)\b/, /^(mtc|mdc|mxc)$/, 'm-series'],
];

function matchFor(text: string, ships: CatalogShip[]): CatalogShip[] {
  const key = ` ${shipKey(text)} `;
  const ix = fitIndex(ships);
  for (const [re, hull] of SERIES) if (re.test(key)) return ix.filter((e) => hull.test(e.key)).map((e) => e.ship);
  const exact = ix.filter((e) => e.key && key.includes(e.padded));
  if (exact.length) {
    // Keep only the longest names (e.g. "Cutlass Black" over "Cutlass").
    const max = Math.max(...exact.map((e) => e.key.length));
    return exact.filter((e) => e.key.length === max).map((e) => e.ship);
  }
  const fams = new Set(ix.map((e) => e.fam).filter((f) => f.length >= 3 && key.includes(` ${f} `)));
  return sameMark(key, ix.filter((e) => fams.has(e.fam)).map((e) => e.ship));
}
const fitIndexes = new WeakMap<object, { ship: CatalogShip; key: string; padded: string; fam: string }[]>();
/** Each catalog ship's key and family, once per catalog array: `matchFor` runs per item title (thousands per hangar) and recomputed `family` for every ship each time. */
function fitIndex(ships: CatalogShip[]) {
  let ix = fitIndexes.get(ships);
  if (!ix)
    fitIndexes.set(
      ships,
      (ix = ships.map((ship) => {
        const key = shipKey(ship.name);
        return { ship, key, padded: ` ${key} `, fam: family(ship.name, ships) };
      })),
    );
  return ix;
}
/** A title that says "Mk II" is for the Mk II hulls of the family (Mk I paints don't fit a Mk II); no Mk hull → all. */
function sameMark(key: string, list: CatalogShip[]): CatalogShip[] {
  const mk = /\bmk (iv|iii|ii|i|v)\b/.exec(key)?.[0];
  if (!mk) return list;
  const same = list.filter((s) => ` ${shipKey(s.name)} `.includes(` ${mk} `));
  return same.length ? same : list;
}

export interface ItemRow {
  /** category + normalized title — identical items across pledges merge here. */
  key: string;
  title: string;
  /** Hangar-page thumbnail of the item (first pledge that has one), for paints the store no longer lists. */
  image: string | null;
  category: Category;
  count: number;
  pledges: { id: number; name: string; value: number; giftable: boolean; type: Pledge['type']; date?: string; uec?: number }[];
  /** For ships: the catalog ship. */
  ship: CatalogShip | null;
  /** For paints/components/…: the catalog ships it fits (empty = unknown). */
  fits: CatalogShip[];
  /** How `fits` was found: the item's name, or (fallback) the ships packed in the same pledge. */
  fitsVia: 'name' | 'pledge' | null;
  giftable: boolean;
  lti: boolean;
  /** For ships: distinct insurance terms across the pledges holding it (e.g. ['LTI', '120 mo']). */
  insurance: string[];
}

export function inventory(pledges: Pledge[], ships: CatalogShip[]): ItemRow[] {
  const rows = new Map<string, ItemRow>();
  for (const p of pledges) {
    // CCU pledges hold no items of their own worth listing.
    const items = p.items.length ? p.items : p.type === 'upgrade' ? [] : [{ title: p.name, kind: '' }];
    for (const it of items) {
      const category = categorize(it.title, it.kind);
      const key = `${category}|${it.title.toLowerCase().replace(/\s+/g, ' ').trim()}`;
      let r = rows.get(key);
      if (!r) {
        const ship = category === 'ship' ? matchShip(it.title, ships) : null;
        const fits = category === 'paint' || category === 'component' ? shipsFor(it.title, ships) : [];
        r = { key, title: it.title, image: null, category, count: 0, pledges: [], ship, fits, fitsVia: fits.length ? 'name' : null, giftable: false, lti: false, insurance: [] };
        rows.set(key, r);
      }
      // Picture: the item's own hangar thumbnail, else the pledge's picture when the pledge is just this one thing
      // (a standalone paint pledge's picture is the paint; a ship package's picture is the ship, not its insurance).
      const alone = items.filter((x) => !/insurance/i.test(x.title)).length === 1 && !/insurance/i.test(it.title);
      if (!r.image) r.image = it.image || (alone ? (p.image ?? null) : null) || null;
      r.count++;
      r.pledges.push({ id: p.id, name: p.name, value: p.value, giftable: p.giftable, type: p.type, date: p.date, ...(p.uec ? { uec: p.uec } : {}) });
      r.giftable ||= p.giftable;
      if (category === 'ship') {
        r.lti ||= p.lti;
        if (p.insurance && !r.insurance.includes(p.insurance)) r.insurance.push(p.insurance);
      }
    }
  }
  // Paints whose name names no ship ("Ghoulish Green Paint") but came in a pack with ships: they're for those.
  const shipsIn = new Map<number, CatalogShip[]>();
  for (const r of rows.values())
    if (r.ship) for (const p of r.pledges) shipsIn.set(p.id, [...(shipsIn.get(p.id) ?? []), r.ship]);
  for (const r of rows.values()) {
    if (r.category !== 'paint' || r.fits.length) continue;
    const near = uniqueShips(r.pledges.flatMap((p) => shipsIn.get(p.id) ?? []));
    // Only when those ships are one line: a 7-ship pack with two paints inside says nothing about which hull they fit.
    if (near.length && new Set(near.map((s) => line(s.name, ships))).size === 1) Object.assign(r, { fits: near, fitsVia: 'pledge' });
  }
  return [...rows.values()];
}

const uniqueShips = (list: CatalogShip[]) => [...new Map(list.map((s) => [s.id, s])).values()];

/** Display name of a hull family or line as written in the catalog ("cutlass" → "Cutlass", "100i" → "100i", "constellation mk iv" → "Constellation Mk IV"). */
const lineCountCache = new WeakMap<CatalogShip[], Map<string, number>>();
/** Catalog ships per hull line (`line`), built once per catalog array. */
export function lineCounts(ships: CatalogShip[]): Map<string, number> {
  let m = lineCountCache.get(ships);
  if (!m) {
    m = new Map();
    for (const s of ships) {
      const l = line(s.name, ships);
      m.set(l, (m.get(l) ?? 0) + 1);
    }
    lineCountCache.set(ships, m);
  }
  return m;
}

/** Which ships an item row fits, as text: the ship, one hull, "All Cutlass" when it fits a whole line, else names. */
export function fitsLabel(r: ItemRow, ships: CatalogShip[]): string {
  if (r.ship) return r.ship.name;
  if (!r.fits.length) return '';
  if (r.fits.length === 1) return r.fits[0]!.name;
  const counts = lineCounts(ships);
  const byLine = new Map<string, CatalogShip[]>();
  for (const s of r.fits) {
    const l = line(s.name, ships);
    const hit = byLine.get(l);
    if (hit) hit.push(s);
    else byLine.set(l, [s]);
  }
  return [...byLine]
    .map(([f, hit]) => {
      const inFam = counts.get(f) ?? 0;
      return hit.length >= inFam && inFam > 1 ? `All ${familyLabel(f, hit)}` : hit.map((s) => s.name).join(', ');
    })
    .join(' · ');
}

export function familyLabel(fam: string, ships: CatalogShip[]): string {
  const [base = '', mk] = fam.split(' mk ');
  const suffix = mk ? ` Mk ${mk.toUpperCase()}` : '';
  for (const s of ships) {
    const w = s.name.split(/\s+/).find((x) => shipKey(x) === base);
    if (w) return w + suffix;
  }
  return base ? base[0]!.toUpperCase() + base.slice(1) + suffix : fam;
}

/** A ship you have in the game but not on your RSI account — bought with aUEC or earned (event, reward). Tracked by hand. */
export interface GameShip {
  /** Catalog ship id. */
  id: number;
  /** Ship name when added, shown if the catalog no longer lists the id. */
  name: string;
  how: 'bought' | 'earned';
  count: number;
}

export interface OwnedShip {
  ship: CatalogShip;
  /** Hull copies: pledged + in-game. */
  count: number;
  /** Of `count`, copies you have only in the game (`GameShip`), not in a pledge. */
  game: number;
  /** How the in-game copies were had (empty when none). */
  gameHow: GameShip['how'][];
  lti: boolean;
  /** Distinct insurance terms across copies (['LTI'], ['120 mo', '6 mo'], [] when unknown). */
  insurance: string[];
  /** Item rows (as listed in the hangar) for this hull. */
  items: ItemRow[];
  /** Paints you own that fit this ship. */
  paints: ItemRow[];
}

/**
 * Your ships (matched to the catalog), each with the paints you own for it. `game` adds the ships you have only in the
 * game (paints apply to those too), so paint views, melt keep-counts and "no ship" checks count them as hulls.
 */
export function ownedShipsWithPaints(rows: ItemRow[], game: GameShip[] = [], ships: CatalogShip[] = []): OwnedShip[] {
  const by = new Map<number, OwnedShip>();
  const blank = (ship: CatalogShip): OwnedShip => ({ ship, count: 0, game: 0, gameHow: [], lti: false, insurance: [], items: [], paints: [] });
  for (const r of rows) {
    if (r.category !== 'ship' || !r.ship) continue;
    const o = by.get(r.ship.id) ?? blank(r.ship);
    o.count += r.count;
    o.lti ||= r.lti;
    for (const i of r.insurance) if (!o.insurance.includes(i)) o.insurance.push(i);
    o.items.push(r);
    by.set(r.ship.id, o);
  }
  const byId = new Map(ships.map((s) => [s.id, s]));
  for (const g of game) {
    const ship = by.get(g.id)?.ship ?? byId.get(g.id);
    if (!ship || g.count < 1) continue;
    const o = by.get(g.id) ?? blank(ship);
    o.count += g.count;
    o.game += g.count;
    if (!o.gameHow.includes(g.how)) o.gameHow.push(g.how);
    by.set(g.id, o);
  }
  // A stand-in hull (`CatalogShip.near`: an F7A the catalog doesn't list) takes the paints of the hull it stands in for.
  const standIns = new Map<number, OwnedShip[]>();
  for (const o of by.values()) if (o.ship.near) standIns.set(o.ship.near.id, [...(standIns.get(o.ship.near.id) ?? []), o]);
  for (const r of rows) {
    if (r.category !== 'paint') continue;
    for (const s of r.fits) {
      by.get(s.id)?.paints.push(r);
      for (const o of standIns.get(s.id) ?? []) if (!o.paints.includes(r)) o.paints.push(r);
    }
  }
  return [...by.values()].sort((a, b) => a.ship.name.localeCompare(b.ship.name));
}

/** Ids `paintStatus` counts as owned: each ship's own, plus the catalog hull a stand-in borrows (its paints fit it). */
export const ownedShipIds = (ships: Pick<CatalogShip, 'id' | 'near'>[]): Set<number> => new Set(ships.flatMap((s) => (s.near ? [s.id, s.near.id] : [s.id])));

/** Paint ownership vs your fleet: fits a ship you own / fits only ships you don't / unknown ship. */
export function paintStatus(r: ItemRow, ownedIds: Set<number>): 'owned-ship' | 'no-ship' | 'unknown' {
  if (!r.fits.length) return 'unknown';
  return r.fits.some((s) => ownedIds.has(s.id)) ? 'owned-ship' : 'no-ship';
}

export interface PaintGroup {
  /** `f:<family>` or `~` (paints whose ship couldn't be worked out). */
  key: string;
  label: string;
  /** Hulls of this family you own (empty = you don't own one). */
  owned: OwnedShip[];
  paints: ItemRow[];
}

/**
 * Paints by ship family, with the hulls of that family you own — for "all paints, with ships and without".
 * `withEmpty` adds families you own with no paints. A family-wide paint shows once under its family.
 */
export function paintGroups(rows: ItemRow[], fleet: OwnedShip[], withEmpty = false, ships: CatalogShip[] = []): PaintGroup[] {
  const m = new Map<string, PaintGroup>();
  const get = (fam: string, ships: CatalogShip[]) => {
    const key = fam ? `f:${fam}` : '~';
    let g = m.get(key);
    if (!g) m.set(key, (g = { key, label: fam ? familyLabel(fam, ships) : 'Unknown ship', owned: [], paints: [] }));
    return g;
  };
  for (const r of rows) {
    if (r.category !== 'paint') continue;
    const fams = [...new Set(r.fits.map((s) => line(s.name, ships)))];
    if (!fams.length) get('', []).paints.push(r);
    for (const f of fams) get(f, r.fits).paints.push(r);
  }
  for (const o of fleet) {
    const f = line(o.ship.name, ships);
    if (!withEmpty && !m.has(`f:${f}`)) continue;
    get(f, [o.ship]).owned.push(o);
  }
  return [...m.values()].sort((a, b) => Number(a.key === '~') - Number(b.key === '~') || a.label.localeCompare(b.label));
}

export function itemsCsv(list: ItemRow[]): string {
  const head = ['item', 'category', 'qty', 'ship', 'fits_via', 'giftable', 'pledge_ids', 'pledges'];
  return [
    head.join(','),
    ...list.map((r) =>
      [r.title, CATEGORY_LABEL[r.category], r.count, (r.ship ? [r.ship] : r.fits).map((s) => s.name).join('; '), r.fitsVia ?? '', r.giftable, r.pledges.map((p) => p.id).join('; '), r.pledges.map((p) => p.name).join('; ')]
        .map(cell)
        .join(','),
    ),
  ].join('\n');
}

/** Known RSI events / promos (tested against the item title, then the pledge name). */
/** Third entry: a sale / expo (IAE, DefenseCon) — a set to hide, not a block of free event gifts. */
const EVENTS: [RegExp, string, true?][] = [
  [/luminalia|piconalia|good gift sweater/i, 'Luminalia'],
  [/coramor/i, 'Coramor'],
  [/red festival|lunar new year|\byear of the \w+ envelope/i, 'Red Festival'],
  [/stella fortuna/i, 'Stella Fortuna'],
  [/day of the vara|vara/i, 'Day of the Vara'],
  [/invictus/i, 'Invictus Launch Week'],
  [/\biae\b|intergalactic aerospace expo/i, 'IAE', true],
  [/foundation festival/i, 'Foundation Festival'],
  [/alien week/i, 'Alien Week'],
  [/xeno ?threat/i, 'XenoThreat'],
  [/ship showdown/i, 'Ship Showdown'],
  [/citizen ?con/i, 'CitizenCon'],
  [/anniversary/i, 'Anniversary'],
  [/best in show|\bbis\b/i, 'Best in Show'],
  [/\b(subscribers?|imperator|centurion)\b/i, 'Subscriber'],
  [/referral|recruit/i, 'Referral'],
  [/twitch ?con/i, 'TwitchCon'],
  [/\bjump ?town\b/i, 'Jumptown'],
  [/\bace astronaut\b/i, 'Ace Astronaut'],
  [/chairman['’]s club/i, "Chairman's Club"],
  [/\brsi disc(\.|overy)/i, 'RSI Discovery'],
  [/pirate week/i, 'Pirate Week'],
  [/defensecon/i, 'DefenseCon', true],
];

/** First words that never name a series on their own. */
const NOT_SERIES = new Set(['the', 'a', 'an', 'ship', 'paint', 'game', 'star', 'squadron', 'standalone', 'upgrade', 'lifetime', 'digital', 'rsi', 'light', 'medium', 'heavy']);

/** Luminalia's daily gifts land 10–31 December; a free pledge created then that names nothing else is one. */
const inLuminalia = (date: string | undefined) => {
  const t = date ? Date.parse(date) : NaN;
  if (!Number.isFinite(t)) return false;
  const d = new Date(t);
  return d.getMonth() === 11 && d.getDate() >= 10;
};
type RowPledge = ItemRow['pledges'][number];
const free = (p: RowPledge) => !p.value && !p.uec;

/**
 * Event / collection each non-ship item belongs to (row key → label): a known event (Luminalia, IAE, …) in the
 * title or its pledge's name; for items only in free pledges, the name prefix those pledges share ("RSI Disc.
 * Collection Tier 4 Reward" + "RSI Disc. Personal Tier 1 Reward" → "RSI Disc."); else the name prefix the item shares
 * with other items ("RSI Disc. Helmet" + "RSI Disc. Arms" → "RSI Disc."; "AA Core" + "AA Legs" → "AA"; paints skip
 * this, their prefix is the ship); else, for a free gift created 10–31 December, Luminalia.
 */
export function seriesOf(rows: ItemRow[]): Map<string, string> {
  return new Map([...seriesInfo(rows)].map(([k, v]) => [k, v.label]));
}

/**
 * `seriesOf` with what kind of set each is: `event` = a known event, or a set of free reward pledges (what people
 * hide in the hangar); `sale` = that event is a sale or expo (IAE, DefenseCon); otherwise an item line — the brand / model prefix items share ("Greycat Pyro", "Gemini A03").
 */
export function seriesInfo(rows: ItemRow[]): Map<string, { label: string; event: boolean; sale?: true }> {
  const out = new Map<string, { label: string; event: boolean }>();
  // RSI mixes ' and ’ in the same name ("CC's" / "CC’s"): one spelling, so they land in one set.
  const words = (t: string) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim().split(/\s+/);
  const prefixes = (t: string) => {
    const w = words(t);
    // "Kilgore & Poole Geist" → "Kilgore & Poole"; a prefix never ends on a bare "-" or ":" ("Upgrade -", "Galaxy -").
    const two = w[1] === '&' && w.length > 3 ? w.slice(0, 3) : w.slice(0, 2);
    const long = /^[^a-z0-9]+$/i.test(two[two.length - 1] ?? '') ? '' : two.join(' ').replace(/:$/, '');
    const one = w[0]!.replace(/:$/, '');
    return [...(long && w.length > two.length ? [long] : []), one];
  };
  const generic = (p: string) => {
    const first = words(p)[0]!.toLowerCase().replace(/[^a-z0-9]/g, '');
    return words(p).length === 1 && (first.length < 2 || NOT_SERIES.has(first));
  };
  // How many distinct items share each prefix.
  const tally = new Map<string, number>();
  const cands = rows.filter((r) => r.category !== 'ship' && r.category !== 'paint' && r.category !== 'insurance' && r.category !== 'game');
  for (const r of cands) for (const p of new Set(prefixes(r.title).map((x) => x.toLowerCase()))) tally.set(p, (tally.get(p) ?? 0) + 1);
  // Free reward pledges named as a set ("RSI Disc. Collection Tier 4 Reward", "RSI Disc. Personal Tier 1 Reward"):
  // how many distinct free pledges share each name prefix. Their items rarely carry the set's name themselves.
  const freePledges = new Map<number, string>();
  // Only names that read like a reward series: a free pledge named after its one item ("Behring P4-AR Rifle") is not.
  const rewardLike = /\b(rewards?|tier \d+|day \d+)\b/i;
  for (const r of rows) for (const p of r.pledges) if (free(p) && rewardLike.test(p.name)) freePledges.set(p.id, p.name);
  const pledgeTally = new Map<string, number>();
  for (const name of freePledges.values()) for (const p of new Set(prefixes(name).map((x) => x.toLowerCase()))) pledgeTally.set(p, (pledgeTally.get(p) ?? 0) + 1);
  const pledgeSeries = (name: string) => (rewardLike.test(name) ? prefixes(name) : []).find((p) => (pledgeTally.get(p.toLowerCase()) ?? 0) >= 2 && !generic(p));

  for (const r of rows) {
    if (r.category === 'ship' || r.category === 'insurance' || r.category === 'game') continue;
    // A holiday / in-game event anywhere beats a sale: the free "IAE 2956 Coin Display Case" in "2956 Best in Show
    // Coin Display Case" is Best in Show, the "DefenseCon 2956 Referral Bonus" Dragonfly paint is Referral.
    const named = (list: typeof EVENTS) => list.find(([re]) => re.test(r.title)) ?? list.find(([re]) => r.pledges.some((p) => re.test(p.name)));
    const ev = named(EVENTS.filter((e) => !e[2])) ?? named(EVENTS);
    if (ev) {
      out.set(r.key, { label: ev[1], event: true, ...(ev[2] ? { sale: true as const } : {}) });
      continue;
    }
    // Only in free pledges: a shared reward-set name, else a December gift (Luminalia's "Myondo Knife").
    const gifts = r.pledges.length && r.pledges.every(free);
    const set = gifts ? r.pledges.map((p) => pledgeSeries(p.name)).find(Boolean) : undefined;
    if (set) {
      out.set(r.key, { label: set, event: true });
      continue;
    }
    // Longest shared prefix wins; a lone generic first word ("RSI", "Heavy") isn't a series, "RSI Disc." is.
    const hit = r.category === 'paint' ? undefined : prefixes(r.title).find((p) => (tally.get(p.toLowerCase()) ?? 0) >= 2 && !generic(p));
    if (hit) out.set(r.key, { label: hit, event: false });
    // Last resort: a free gift from 10–31 December that matched nothing else (Luminalia's "Myondo Knife").
    else if (gifts && r.pledges.every((p) => inLuminalia(p.date))) out.set(r.key, { label: 'Luminalia', event: true });
  }
  return out;
}

/** Store paints by ship family (`shipsFor` on the store name); `~` = packs / collections naming no ship. */
export function storePaintsByFamily(paints: StorePaint[], ships: CatalogShip[]): Map<string, StorePaint[]> {
  const m = new Map<string, StorePaint[]>();
  for (const sp of paints) {
    const fams = [...new Set(shipsFor(sp.name, ships).map((s) => line(s.name, ships)))];
    for (const f of fams.length ? fams : ['~']) m.set(f, [...(m.get(f) ?? []), sp]);
  }
  return m;
}

/** Hangar paint → the same paint on the store (for a buy / price link), by normalized title. */
export function storePaintFor(r: ItemRow, byKey: Map<string, StorePaint>): StorePaint | null {
  const hit = byKey.get(paintKey(r.title));
  if (hit) return hit;
  const prefix = cutKey(r.title); // the hangar page cut the title short ("Constellation Mk IV Andromeda - Blackth...")
  if (!prefix) return null;
  for (const [k, sp] of byKey) if (k.length > prefix.length && k.startsWith(prefix)) return sp;
  return null;
}
export const storePaintIndex = (paints: StorePaint[]) => new Map(paints.map((p) => [paintKey(p.name), p]));

/**
 * Copies of each paint worth keeping — one per hull you own that it fits (a family paint for 2 Cutlasses needs 2),
 * so the melt planner never calls a paint a duplicate while every ship could use one. Keys match `melt.itemKey`.
 */
export function paintCopiesNeeded(rows: ItemRow[], fleet: OwnedShip[]): Map<string, number> {
  const hulls = new Map(fleet.map((f) => [f.ship.id, f.count]));
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.category !== 'paint') continue;
    const n = r.fits.reduce((a, s) => a + (hulls.get(s.id) ?? 0), 0);
    if (n > 1) out.set(itemKey(r.title), n);
  }
  return out;
}

// ---- hangar grouped by ship ----
/** `kit`: one pledge with both a paint and a part for the ship (a weapon kit that ships with its paint). */
export type ShipRole = 'hull' | 'kit' | 'paint' | 'item' | 'ccu';
const ROLE_RANK: Record<ShipRole, number> = { hull: 0, kit: 1, paint: 2, item: 3, ccu: 4 };
const KIT_PART = new Set<ShipRole>(['kit', 'paint', 'item']);

export interface ShipGroup {
  /** `s:<catalog ship id>`, `n:<item key>` for a hangar ship the catalog doesn't know, or `~` for pledges related to no ship. */
  key: string;
  label: string;
  /** Null for `~` and for a ship the catalog doesn't know (`n:` — still a ship you own). */
  ship: CatalogShip | null;
  /** A pledge in it holds the hull (vs only paints / parts / CCUs for the ship). */
  owned: boolean;
  /** Hull copies across the pledges. */
  hulls: number;
  /** Hull pledges first, then kits (paint + part), paints, other items, CCUs; original order within each. */
  pledges: Pledge[];
  /** Why each pledge is here (pledge id → role). */
  role: Map<number, ShipRole>;
}

/**
 * Every pledge under each ship it is for: the pledge holding the hull, pledges with paints / components that fit it
 * (a family paint sits under every hull of the family), CCUs whose target it is. A pack with two ships appears under both.
 * A ship in the hangar the catalog doesn't list (a limited or Concierge-only hull) still gets its own owned group by
 * its hangar name (`n:`). Pledges related to no ship (gear, game-only, subscriber flair) end up in the `~` group, last.
 * Groups: owned hulls A→Z, then ships you only hold paints / CCUs for, then `~`.
 */
export function shipGroups(pledges: Pledge[], ships: CatalogShip[]): ShipGroup[] {
  const tie = new Map<number, Map<number, ShipRole>>(); // pledge id → ship id → role
  const set = (pid: number, sid: number, role: ShipRole) => {
    const m = tie.get(pid) ?? new Map<number, ShipRole>();
    const cur = m.get(sid);
    if (cur && cur !== role && KIT_PART.has(cur) && KIT_PART.has(role)) m.set(sid, 'kit');
    else if (!cur || ROLE_RANK[role] < ROLE_RANK[cur]) m.set(sid, role);
    tie.set(pid, m);
  };
  const shipById = new Map(ships.map((s) => [s.id, s]));
  const hulls = new Map<number, number>();
  /** Ships the catalog doesn't know, by pledge: group key, hangar name, copies. */
  const unknown = new Map<number, { key: string; label: string; hulls: number }[]>();
  /** Pledges holding a ship part (weapon, turret, flight blade …) — with a paint for a ship, that is a kit for it. */
  const parts = new Set<number>();
  for (const r of inventory(pledges, ships)) {
    if (r.category === 'component') for (const p of r.pledges) parts.add(p.id);
    if (r.category === 'ship' && !r.ship) {
      for (const p of r.pledges) unknown.set(p.id, [...(unknown.get(p.id) ?? []), { key: `n:${r.key}`, label: r.title, hulls: r.count }]);
    } else if (r.category === 'ship' && r.ship) {
      for (const p of r.pledges) set(p.id, r.ship.id, 'hull');
      hulls.set(r.ship.id, (hulls.get(r.ship.id) ?? 0) + r.count);
    } else if (r.fits.length) {
      for (const s of r.fits) for (const p of r.pledges) set(p.id, s.id, r.category === 'paint' ? 'paint' : 'item');
    }
  }
  // A weapon kit's part rarely names the ship ("Echion Repeater"); the paint beside it does.
  for (const [pid, m] of tie) if (parts.has(pid)) for (const [sid, role] of m) if (role === 'paint') m.set(sid, 'kit');
  for (const p of pledges) {
    const to = p.upgrade ? matchShip(p.upgrade.toName, ships) : null;
    if (to) set(p.id, to.id, 'ccu');
  }
  const groups = new Map<string, ShipGroup>();
  const add = (key: string, ship: CatalogShip | null, p: Pledge, role: ShipRole) => {
    const g: ShipGroup = groups.get(key) ?? { key, label: ship?.name ?? 'Not related to a ship', ship, owned: false, hulls: ship ? (hulls.get(ship.id) ?? 0) : 0, pledges: [], role: new Map() };
    g.pledges.push(p);
    g.role.set(p.id, role);
    g.owned ||= role === 'hull';
    groups.set(key, g);
  };
  for (const p of pledges) {
    const m = tie.get(p.id);
    const u = unknown.get(p.id) ?? [];
    for (const x of u) {
      add(x.key, null, p, 'hull');
      const g = groups.get(x.key)!;
      g.label = x.label;
      g.hulls = x.hulls;
    }
    if (m?.size) for (const [sid, role] of m) add(`s:${sid}`, shipById.get(sid) ?? null, p, role);
    else if (!u.length) add('~', null, p, 'item');
  }
  for (const g of groups.values()) g.pledges.sort((a, b) => ROLE_RANK[g.role.get(a.id)!] - ROLE_RANK[g.role.get(b.id)!]);
  return [...groups.values()].sort((a, b) => {
    if (a.key === '~' || b.key === '~') return a.key === '~' ? 1 : -1;
    if (a.owned !== b.owned) return a.owned ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

/**
 * A pledge RSI marks *upgraded* keeps its original name ("S-65 Stingray plus Marina Paint") while its ship item is the
 * hull the CCU chain ended on ("Hercules Starlifter A2"). Returns the two hulls (catalog names when matched) so the
 * UI can say "S-65 Stingray → A2 Hercules"; null when it isn't upgraded or both read as the same hull.
 */
export function upgradedFrom(p: Pledge, ships: CatalogShip[]): { from: string; to: string } | null {
  if (!p.upgraded) return null;
  const hull = p.items.find((i) => /^(ship|vehicle)$/i.test(i.kind))?.title ?? p.ships[0];
  if (!hull) return null;
  const to = matchShip(hull, ships)?.name ?? hull;
  // The original hull is what the name still says: the catalog ship in it, else the name up to "plus" / "-" / "package".
  const head = p.name.split(/\s(?:plus|\+|-|–|—|with|and)\s|\s(?:package|pack|starter|bundle|edition)\b/i)[0]!.trim();
  const from = matchShip(p.name, ships)?.name ?? matchShip(head, ships)?.name ?? head;
  if (!from || shipKey(from) === shipKey(to)) return null;
  return { from, to };
}
