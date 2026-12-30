/**
 * Fleet export in the HangarXPLOR shape — the file format FleetYards (Hangar → Import), myfleet.gg (the StarShip42 FleetView
 * successor), Starjump / hangar.link and spreadsheets all read. One row per ship hull in a pledge (HangarXPLOR.Download.js,
 * MIT): `ship_code`, `ship_name` (the name you gave that ship, else the ship), `manufacturer_code/name`, `name` (ship as listed, maker
 * prefix stripped), `lti`, `warbond`, `entity_type: 'ship'`, `pledge_id/name/date/cost`, plus `insurance` when the pledge lists
 * one. `starOrgRows` adds `acquired` and the ships you have only in the game, and leaves out `pledge_date`, for StarOrg Tools. Pure; UI in ShipsPanel / HangarPanel.
 */
import { csvCell, csvText } from './download';
import type { Pledge } from './hangar';
import type { GameShip } from './items';
import { matchShip, type CatalogShip } from './store';
import { SHIP_CODES } from './data/ship-codes';

export interface XplorRow {
  ship_code: string;
  ship_name: string;
  manufacturer_code: string;
  manufacturer_name: string;
  name: string;
  lti: boolean;
  warbond: boolean;
  entity_type: 'ship';
  pledge_id: string;
  pledge_name: string;
  pledge_date: string;
  pledge_cost: string;
  /** Insurance as the pledge lists it ('LTI', '120 mo', '6 mo', …); omitted when the pledge lists none. */
  insurance?: string;
  /** StarOrg Tools preset only: a pledged hull, or one you have only in the game (bought with aUEC or earned). */
  acquired?: 'pledge' | 'game';
}

/** A StarOrg Tools preset row: an `XplorRow` without `pledge_date` (StarOrg needs no purchase timeline). */
export type StarOrgRow = Omit<XplorRow, 'pledge_date'>;

const byName = new Map(SHIP_CODES.map((c) => [c[1].toLowerCase(), c]));
const makerCode = new Map(SHIP_CODES.map((c) => [c[3].toLowerCase(), c[2]]));
/** Maker names and codes that RSI prefixes ship titles with ("Aegis Avenger Titan", "RSI Aurora MR"). */
const MAKERS = [...new Set([...SHIP_CODES.flatMap((c) => [c[2], c[3]]), 'Aegis', 'Anvil', 'Crusader', 'Drake', 'Origin', 'Kruger', 'Greycat', 'CNOU', 'Vanduul', "Xi'an", 'Argo'])]
  .filter(Boolean)
  .sort((a, b) => b.length - a.length);
const makerRe = new RegExp(`^(?:${MAKERS.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[^a-z0-9]+`, 'i');

/** "Aegis Avenger Titan" → "Avenger Titan" (HangarXPLOR strips the same prefixes). */
export const stripMaker = (title: string): string => title.replace(makerRe, '').trim();

const synthCode = (maker: string, name: string) =>
  `${maker}_${name}`
    .replace(/[^a-z0-9]/gi, '_')
    .replace(/__+/g, '_')
    .replace(/^_|_$/g, '');

/** HangarXPLOR's code for a ship name: exact table hit, else the name without its "Mk N" (Constellation Mk IV Andromeda), else synthesized. */
export function shipCode(name: string, manufacturer: string): Pick<XplorRow, 'ship_code' | 'manufacturer_code' | 'manufacturer_name'> {
  const hit = byName.get(name.toLowerCase()) ?? byName.get(name.replace(/\s+Mk\s+[IVX\d]+\b/i, '').replace(/\s+/g, ' ').trim().toLowerCase());
  if (hit) return { ship_code: hit[0], manufacturer_code: hit[2], manufacturer_name: manufacturer || hit[3] };
  const code = makerCode.get(manufacturer.toLowerCase()) ?? (manufacturer ? manufacturer.split(/\s+/)[0]!.toUpperCase() : '');
  return { ship_code: synthCode(code, name), manufacturer_code: code, manufacturer_name: manufacturer };
}

/**
 * Each ship hull of a pledge with the name you gave it ('' = unnamed). RSI puts a ship's name inside that ship's item,
 * so a pack names only the hulls you named. A save from before items carried their name falls back to the pledge's
 * nickname only when the pledge holds one hull: a pack's names can't be pinned to its ships.
 */
export function pledgeHulls(p: Pick<Pledge, 'ships' | 'items' | 'nickname'>): { title: string; customName: string }[] {
  const items = p.items.filter((i) => i.kind.toLowerCase() === 'ship');
  const hulls = items.length ? items.map((i) => ({ title: i.title, customName: i.customName ?? '' })) : p.ships.map((title) => ({ title, customName: '' }));
  if (p.nickname && hulls.length === 1 && !items.some((i) => 'customName' in i)) hulls[0]!.customName = p.nickname;
  return hulls;
}

type SortKeys = Pick<XplorRow, 'manufacturer_name' | 'name' | 'pledge_id'>;
const byMakerShipPledge = (a: SortKeys, b: SortKeys) =>
  a.manufacturer_name.localeCompare(b.manufacturer_name) || a.name.localeCompare(b.name) || a.pledge_id.localeCompare(b.pledge_id);

/** One HangarXPLOR row per ship hull listed in each pledge, sorted by maker then ship (CCU pledges hold no hulls). */
export function xplorRows(pledges: Pledge[], ships: CatalogShip[]): XplorRow[] {
  const out: XplorRow[] = [];
  for (const p of pledges) {
    for (const { title, customName } of pledgeHulls(p)) {
      const cat = matchShip(title, ships);
      const name = cat?.name ?? stripMaker(title);
      out.push({
        ...shipCode(name, cat?.manufacturer ?? ''),
        ship_name: customName || name,
        name,
        lti: p.lti,
        warbond: p.warbond,
        entity_type: 'ship',
        pledge_id: String(p.id),
        pledge_name: p.name,
        pledge_date: p.date,
        pledge_cost: `$${p.value.toFixed(2)} USD`,
        ...(p.insurance ? { insurance: p.insurance } : {}),
      });
    }
  }
  return out.sort(byMakerShipPledge);
}

/**
 * The StarOrg Tools preset: every `xplorRows` row marked `acquired: 'pledge'`, plus one row per in-game copy of each
 * `GameShip` (`acquired: 'game'`, no pledge id, $0). No row carries `pledge_date`: the preset sends only what the hangar
 * view needs. In-game ships whose id the catalog no longer lists are skipped, since there is no catalog name to send.
 * Same sort as `xplorRows`.
 */
export function starOrgRows(pledges: Pledge[], game: GameShip[], ships: CatalogShip[]): StarOrgRow[] {
  const out: StarOrgRow[] = xplorRows(pledges, ships).map(({ pledge_date: _drop, ...r }) => ({ ...r, acquired: 'pledge' as const }));
  const byId = new Map(ships.map((s) => [s.id, s]));
  for (const g of game) {
    const cat = byId.get(g.id);
    if (!cat) continue;
    for (let i = 0; i < g.count; i++) {
      out.push({
        ...shipCode(cat.name, cat.manufacturer),
        ship_name: cat.name,
        name: cat.name,
        lti: false,
        warbond: false,
        entity_type: 'ship',
        pledge_id: '',
        pledge_name: g.how === 'earned' ? 'In-game (earned)' : 'In-game (bought)',
        pledge_cost: '$0.00 USD',
        acquired: 'game',
      });
    }
  }
  return out.sort(byMakerShipPledge);
}

const q = (s: string) => `"${csvText(s).replace(/"/g, '""')}"`;

/** HangarXPLOR's CSV: `Manufacturer, Ship, Lti, Warbond, ID, Pledge, Cost, Date` (quoted properly, unlike the original). */
export function xplorCsv(rows: XplorRow[]): string {
  const head = 'Manufacturer,Ship,Lti,Warbond,ID,Pledge,Cost,Date';
  return [head, ...rows.map((r) => [q(r.manufacturer_name), q(r.ship_name), r.lti, r.warbond, csvCell(r.pledge_id), q(r.pledge_name), q(r.pledge_cost), q(r.pledge_date)].join(','))].join('\n') + '\n';
}

/** Longest link handed to an app: browsers on Windows drop longer ones without a word. */
export const CODEX_LINK_MAX = 2000;
/** Codex refuses a whole link over one bad entry: at most this many, this long, starting with a letter or digit, no control or invisible characters. */
const CODEX_ENTRIES_MAX = 200;
const CODEX_ENTRY_MAX = 100;
const codexName = (s: string) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').replace(/^[^\p{L}\p{N}]+/u, '').trim();
/**
 * The link that opens StarOrg Codex (the desktop app) on its fleet import with these ships filled in:
 * `starorg-codex://fleet/import?ships=Arrow,2x%20Cutlass%20Black`. Model names and counts only, in the form Codex's
 * pasted list takes. It goes from the browser to the app on this computer, no server in between. Null when there are
 * no ships or Codex would refuse the link as too long (use the JSON file then).
 */
export function codexLink(rows: Pick<XplorRow, 'name'>[]): string | null {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const name = codexName(r.name);
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const entries = [...counts].map(([name, n]) => (n > 1 ? `${n}x ${name}` : name));
  if (!entries.length || entries.length > CODEX_ENTRIES_MAX || entries.some((e) => e.length > CODEX_ENTRY_MAX)) return null;
  const url = `starorg-codex://fleet/import?ships=${entries.map(encodeURIComponent).join(',')}`;
  return url.length <= CODEX_LINK_MAX ? url : null;
}

/** One line per hull, "Maker Ship", for pasting into tools that take a plain list. */
export const shipLines = (rows: XplorRow[]): string => rows.map((r) => (r.manufacturer_name ? `${r.manufacturer_name} ${r.name}` : r.name)).join('\n');
