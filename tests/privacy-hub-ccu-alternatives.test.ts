// @vitest-environment happy-dom
// Screenshare mode: the CCU planner's "Other routes" list must not print what the owned CCUs cost you.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import CcuAlternatives from '@/components/CcuAlternatives.svelte';
import { DEFAULT_PLAN_OPTIONS, plan, type OwnedCcu } from '@/lib/ccu';
import type { CatalogShip, Sku } from '@/lib/store';
import { MASK, setPrivacy } from '@/lib/privacy.svelte';

const sku = (id: number, title: string, price: number): Sku => ({ id, title, price, available: true, stock: null });
const ship = (id: number, name: string, msrp: number, ccu: Sku[] = []): CatalogShip => ({ id, name, manufacturer: '', focus: '', msrp, flyable: '', link: `https://x/${id}`, thumb: null, standalone: [], ccu });
const ships = [
  ship(11, 'Dummy Alpha', 3000),
  ship(12, 'Dummy Bravo', 6000, [sku(601, 'Standard Edition', 6000)]),
  ship(13, 'Dummy Charlie', 12000, [sku(1201, 'Standard Edition', 12000), sku(1202, 'Warbond Edition', 10500)]),
  ship(14, 'Dummy Delta', 26000, [sku(2601, 'Standard Edition', 26000)]),
];
// one owned hangar CCU Alpha → Bravo that cost $17.77
const owned: OwnedCcu[] = [{ fromId: 11, toId: 12, ref: 555001, source: 'hangar', value: 1777, gifted: false }];
const opt = { ...DEFAULT_PLAN_OPTIONS };

function otherRoutes(on: boolean) {
  setPrivacy(on);
  const best = plan(ships, owned, 11, 14, opt)!;
  const target = document.createElement('div');
  document.body.appendChild(target);
  const c = mount(CcuAlternatives, { target, props: { ships, owned, startId: 11, targetId: 14, opt, best, onuse: () => {} } });
  flushSync();
  [...target.querySelectorAll('button')].find((b) => /Show other routes/.test(b.textContent ?? ''))!.click();
  flushSync();
  const text = (target.textContent ?? '').replace(/\s+/g, ' ');
  unmount(c);
  target.remove();
  return text;
}

afterEach(() => setPrivacy(false));

describe('CcuAlternatives in screenshare mode', () => {
  it('shows the owned-CCU amount with privacy off', () => {
    expect(otherRoutes(false)).toContain('$17.77 of your CCUs used');
  });
  it('masks it with privacy on', () => {
    const text = otherRoutes(true);
    expect(text).not.toContain('17.77');
    expect(text).toContain(`$${MASK} of your CCUs used`);
  });
});
