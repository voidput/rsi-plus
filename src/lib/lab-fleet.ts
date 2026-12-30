/**
 * *Load from RSI+* on StarOrg Lab (opt-in: Settings → Integrations → StarOrg Lab). A Lab page asks for the ships after
 * the user clicks there; the content script (`entrypoints/lab.content`) passes that on and posts the answer back into
 * the page. RSI+ makes no request to the Lab.
 *
 * The page gets as little as possible: the model names of the ships the Lab has data for, each once, in alphabetical
 * order. No counts, no pledged / in-game split, no dates, codes, handle, custom names, pledges or prices, and no ships
 * the Lab can't use. Without a click RSI+ stays silent, so a page can't even tell that it is installed.
 *
 * Messages (`window.postMessage`, same window and origin only), a contract with the Lab:
 * page → `{ to: 'rsi-plus', type: 'ships' }` within a click; RSI+ → `{ from: 'rsi-plus', type: 'ships', v: 1, status, ships }`
 */
import { starOrgRows } from './export';
import { hangarState, type Pledge } from './hangar';
import type { GameShip } from './items';
import { labShipName } from './lab';
import type { CatalogShip } from './store';

export const LAB_ORIGIN = 'https://lab.starorg.tools';
export const LAB_HOSTS = [`${LAB_ORIGIN}/*`];
export const LAB_API = 1;

export interface LabFleet {
  /** `partial`: the hangar load stopped early, so ships may be missing; `empty`: no ships to give; `error`: RSI+ could not answer (reload the page). */
  status: 'ok' | 'partial' | 'empty' | 'error';
  ships: string[];
}

/** The answer for a Lab page, from the hangar as last loaded in RSI+ plus in-game ships. */
export function labFleet(hangar: { pledges: Pledge[]; complete?: boolean } | null, game: GameShip[], ships: CatalogShip[]): LabFleet {
  const names = new Set(starOrgRows(hangar?.pledges ?? [], game, ships).flatMap((r) => labShipName(r.name) ?? []));
  return { status: hangarState(hangar) === 'partial' ? 'partial' : names.size ? 'ok' : 'empty', ships: [...names].sort((a, b) => a.localeCompare(b, 'en')) };
}

/** Whether a page message asks RSI+ for the ships. */
export function isLabRequest(data: unknown): boolean {
  const m = data as { to?: unknown; type?: unknown } | null;
  return !!m && typeof m === 'object' && m.to === 'rsi-plus' && m.type === 'ships';
}
