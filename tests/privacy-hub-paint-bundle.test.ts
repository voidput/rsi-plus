// @vitest-environment happy-dom
// Screenshare mode: Paint bundles must not print the melt credit, nor the gains computed from it (credit − store cost).
import { afterEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { flushSync, mount, tick, unmount } from 'svelte';
import { setPrivacy } from '@/lib/privacy.svelte';
import type { Pledge } from '@/lib/hangar';
import { inventory, ownedShipsWithPaints } from '@/lib/items';
import type { CatalogShip, StorePaint } from '@/lib/store';
import Panel from '@/components/PaintBundlePanel.svelte';

const hull = (id: number, name: string): CatalogShip => ({ id, name, manufacturer: '', focus: '', msrp: 20000, flyable: '', link: `https://x/${id}`, thumb: null, standalone: [], ccu: [] }) as CatalogShip;
const pl = (id: number, value: number, title: string, kind: string, type: Pledge['type']): Pledge =>
  ({ id, name: `Pledge ${id}`, value, date: '', type, items: [{ title, kind }], ships: [], upgrade: null, lti: false, insurance: '', warbond: false, giftable: false, meltable: true, hasGame: false, upgraded: false, nickname: '' }) as Pledge;
const paint = (id: number, name: string, price: number): StorePaint => ({ id, name, url: `https://rsi/${id}`, price, discounted: price, available: true, thumb: null }) as StorePaint;

const ships = [hull(11, 'Cutlass Black'), hull(12, 'Carrack')];
// a Cutlass paint melting for $31.11 (store $15.00: gain $16.11) and a Carrack paint melting for $47.93 with no Carrack
// owned (melt only): ahead $64.04
const pledges = [pl(101, 110, 'Cutlass Black', 'Ship', 'ship'), pl(102, 31.11, 'Cutlass - Frost Paint', 'Skin', 'paint'), pl(103, 47.93, 'Carrack - Ghoulish Green Paint', 'Skin', 'paint')];
const storePaints = [paint(1, 'Cutlass - Frost Paint', 1500), paint(2, 'Carrack - Ghoulish Green Paint', 2500)];
const OWN = ['47.93', '31.11', '79.04', '16.11', '64.04'];

async function render(on: boolean) {
  localStorage.clear();
  fakeBrowser.reset();
  setPrivacy(on);
  const rows = inventory(pledges, ships);
  const fleet = ownedShipsWithPaints(rows, [], ships);
  const target = document.createElement('div');
  document.body.appendChild(target);
  const app = mount(Panel, { target, props: { pledges, rows, fleet, ships, storePaints, ownedStoreIds: new Set<number>(), buyback: [] } });
  flushSync();
  await tick();
  await new Promise((r) => setTimeout(r, 50));
  flushSync();
  const html = target.innerHTML;
  unmount(app);
  target.remove();
  return html;
}

afterEach(() => (vi.unstubAllGlobals(), setPrivacy(false)));

it('shows melt credit and gains with privacy off', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network'); }));
  const html = await render(false);
  for (const n of ['47.93', '16.11', '64.04']) expect(html).toContain(n);
});

it('masks melt credit and every gain derived from it with privacy on', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network'); }));
  const html = await render(true);
  for (const n of OWN) expect(html, n).not.toContain(n);
  expect(html).toContain('$15'); // store prices stay readable
});
