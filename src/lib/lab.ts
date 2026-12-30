/**
 * Links to a ship's stats page on StarOrg Lab (lab.starorg.tools). No request is made: pages render a plain `<a>` the
 * user clicks (`LabLink.svelte`). A ship links only when its name is on the bundled list (`data/lab-ships.json`, written
 * by `scripts/lab-ships.mjs` with the Lab's own name matching), so there is never a link to a missing page: ground
 * vehicles and ships not in the game yet have none. The name goes after the `#`, so it is not in the page request. The address is a contract with the Lab (its `docs/ship-pages.md`).
 */
import type { Category } from './items';
import type { CatalogShip } from './store';
import names from './data/lab-ships.json';

export const LAB_SHIP = 'https://lab.starorg.tools/ship.html';

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const byKey = new Map(names.map((n) => [n.toLowerCase(), n]));

/** The listed spelling of a ship the Lab knows (case and spacing ignored), else null. */
export const labShipName = (name: string): string | null => byKey.get(tidy(name).toLowerCase()) ?? null;

/** The Lab's page for a ship, by its RSI name, or null when it has none. */
export function labShipUrl(name: string): string | null {
  const known = labShipName(name);
  return known ? `${LAB_SHIP}#ship=${encodeURIComponent(known)}` : null;
}

/** The same for a hangar, buyback or store item: ships only, by the matched catalog ship's name, else the title. */
export function itemLabUrl(category: Category, title: string, ship?: CatalogShip | null): string | null {
  return category === 'ship' ? labShipUrl(ship?.name ?? title) : null;
}
