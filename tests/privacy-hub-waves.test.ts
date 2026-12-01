// @vitest-environment happy-dom
// Screenshare mode: the waves ready check must not print your store credit, nor the new-money shortfall it can be
// recomputed from (listing price − shortfall = credit).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { flushSync, mount, unmount } from 'svelte';

const CREDIT_USD = 4321.09;
const PRICE = 950000; // cents: a public $9,500 listing, so the shortfall is $5,178.91

vi.mock('@/lib/cart', async (orig) => ({
  ...(await orig<typeof import('@/lib/cart')>()),
  signedIn: async () => ({ ok: true, why: '' }),
  readCart: async () => ({ at: 1, id: null, subTotal: 0, total: 0, qty: 0, lines: [] }),
}));
vi.mock('@/lib/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/store')>()),
  // a store-credit listing for every wave sale, so the selected one always matches
  fetchShipListings: async () => ({
    serverAt: null,
    items: ['890 Jump', 'Odin', 'Kraken', 'Kraken Privateer', 'Pioneer', 'Idris', 'Javelin'].map((n, i) => ({ id: 9000 + i, name: `${n} - 10 Year`, discounted: PRICE, price: PRICE, available: false, warbond: false })),
  }),
}));

import WavesPanel from '@/components/WavesPanel.svelte';
import { hangarItem } from '@/lib/settings';
import { MASK, setPrivacy } from '@/lib/privacy.svelte';

async function render(on: boolean) {
  fakeBrowser.reset();
  localStorage.clear();
  await hangarItem.setValue({ at: 1, pledges: [], credits: { usd: CREDIT_USD, uec: 0, rec: 0 }, creditsAt: 1 } as never);
  setPrivacy(on);
  const target = document.createElement('div');
  document.body.appendChild(target);
  const c = mount(WavesPanel, { target });
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
  }
  const text = (target.textContent ?? '').replace(/\s+/g, ' ');
  const html = target.innerHTML;
  unmount(c);
  target.remove();
  return { text, html };
}

afterEach(() => setPrivacy(false));

describe('WavesPanel in screenshare mode', () => {
  it('shows the credit and shortfall with privacy off', async () => {
    const { text } = await render(false);
    expect(text).toContain('$4,321.09');
    expect(text).toContain('$5,178.91');
  });
  it('masks both with privacy on, public price stays', async () => {
    const { text, html } = await render(true);
    expect(html).not.toContain('4,321.09');
    expect(html).not.toContain('5,178.91');
    expect(text).toContain(`Store credit: $${MASK}`);
    expect(text).toContain('$9,500');
  });
  it('does not say whether the credit covers the listing with privacy on', async () => {
    expect((await render(false)).text).toContain('more in new money');
    const { text } = await render(true);
    expect(text).not.toContain('more in new money');
    expect(text).not.toContain('covers it');
    expect(text).toContain('store credit can pay it');
  });
});
