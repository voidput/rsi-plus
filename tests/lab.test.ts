import { describe, expect, it } from 'vitest';
import names from '@/lib/data/lab-ships.json';
import { itemLabUrl, LAB_SHIP, labShipUrl } from '@/lib/lab';
import type { CatalogShip } from '@/lib/store';

const ship = (name: string): CatalogShip => ({ id: 1, name, manufacturer: '', focus: '', msrp: 0, flyable: '', link: '', thumb: null, standalone: [], ccu: [] });

describe('lab ship links', () => {
  it('links a ship by its RSI name, encoded; case and spacing ignored', () => {
    expect(labShipUrl('Cutlass Black')).toBe(`${LAB_SHIP}#ship=Cutlass%20Black`);
    expect(labShipUrl('  cutlass   BLACK ')).toBe(`${LAB_SHIP}#ship=Cutlass%20Black`);
    expect(labShipUrl('Ares Ion')).toBe(`${LAB_SHIP}#ship=Ares%20Ion`);
  });

  it('no link for ground vehicles, ships not in the game yet, unknown names and blanks', () => {
    for (const n of ['Cyclone', 'Nova', 'ROC', 'Orion', 'Merchantman', 'My Cutlass Black', '', '  ']) expect(labShipUrl(n), n).toBeNull();
  });

  it('items: ships only, by the catalog match before the title', () => {
    expect(itemLabUrl('ship', 'Drake Cutlass Black', ship('Cutlass Black'))).toBe(`${LAB_SHIP}#ship=Cutlass%20Black`);
    expect(itemLabUrl('ship', 'Cutlass Black')).toBe(`${LAB_SHIP}#ship=Cutlass%20Black`);
    expect(itemLabUrl('ship', 'Cutlass Black', ship('Orion'))).toBeNull();
    expect(itemLabUrl('paint', 'Cutlass Black')).toBeNull();
  });

  it('the bundled list has tidy names, each once', () => {
    expect(names.length).toBeGreaterThan(200);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(names.filter((n) => n !== n.replace(/\s+/g, ' ').trim())).toEqual([]);
  });
});
