// @vitest-environment happy-dom
// Screenshare mode: a completed CCU chain must not leave what its CCUs were worth in the Activity feed — not in new
// events (kept out of the persisted text) and not in events stored by older versions (hidden at render).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { flushSync, mount, tick, unmount } from 'svelte';

vi.mock('@/lib/hangar-log', async (orig) => ({
  ...(await orig<typeof import('@/lib/hangar-log')>()),
  // RSI's hangar log: upgrade 777 applied onto pledge 555, worth $123.45
  findInHangarLog: vi.fn(async () => [{ at: 1_700_000_000_000, name: 'Upgrade - Dummy Start to Dummy Target Standard Edition', id: 777, kind: 'consumed', pledgeId: 555, value: 12345 }]),
}));

import { MASK, setPrivacy } from '@/lib/privacy.svelte';
import { ccuGoalsItem, feedItem } from '@/lib/settings';
import { DEFAULT_PLAN_OPTIONS, type SavedChain } from '@/lib/ccu';
import type { FeedEvent } from '@/lib/watch';
import CcuChains from '@/components/CcuChains.svelte';
import FeedPanel from '@/components/FeedPanel.svelte';

const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) {
    await new Promise((r) => setTimeout(r, 10));
    await tick();
    flushSync();
  }
};
const ship = (id: number, name: string, msrp: number) => ({ id, name, manufacturer: 'Dummy', focus: '', msrp, flyable: 'yes', link: '', thumb: null, standalone: [], ccu: [] });

async function feedText() {
  const t = document.createElement('div');
  document.body.appendChild(t);
  const c = mount(FeedPanel, { target: t });
  await settle(15);
  const text = (t.textContent ?? '').replace(/\s+/g, ' ');
  unmount(c);
  t.remove();
  return text;
}

afterEach(() => (vi.unstubAllGlobals(), setPrivacy(false)));

describe('completed-chain feed event in screenshare mode', () => {
  it('keeps the amount out of the stored event', async () => {
    fakeBrowser.reset();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await ccuGoalsItem.setValue({ goals: [], keep: [], prefer: [], storeStart: false, merged: true } as never);
    setPrivacy(true);
    const ships = [ship(1, 'Dummy Start', 10000), ship(2, 'Dummy Target', 30000)];
    const chain = {
      id: 'c1', name: 'Dummy chain', at: 1_699_000_000_000, startId: 1, targetId: 2, total: 0, cash: 0,
      steps: [{ fromId: 1, toId: 2, kind: 'owned', cost: 0, cash: 0, paid: 12345, label: 'owned CCU', ref: 777 }],
      opt: { ...DEFAULT_PLAN_OPTIONS, include: [], exclude: [] },
    } as unknown as SavedChain;
    let persisted: SavedChain[] | null = null;
    const t = document.createElement('div');
    document.body.appendChild(t);
    const c = mount(CcuChains, {
      target: t,
      props: {
        ships, mine: [], hulls: [], owned: [], pledges: [], sales: {}, chains: [chain],
        persist: async (next: SavedChain[]) => { persisted = next; },
        persistPlans: async () => {},
        loaded: true, ready: true, sourceValue: new Map<number, number>(),
        cart: { busy: false, of: () => undefined }, lineOf: () => null,
        addLines: async () => ({ added: 0, held: 0, limit: 0, failed: 0 }),
        onopen: () => {}, onlink: () => {}, onimport: async () => ({ added: 0, failed: 0 }),
      } as never,
    });
    await settle();
    unmount(c);
    t.remove();
    expect(persisted![0]!.done!.spent).toBe(12345);
    const feed = await feedItem.getValue();
    expect(feed).toHaveLength(1);
    expect(feed[0]!.body).toContain('1 CCU used');
    expect(JSON.stringify(feed)).not.toContain('123.45');
    expect(await feedText()).not.toContain('123.45');
  });

  it('hides the amount of an event stored by an older version', async () => {
    fakeBrowser.reset();
    const old: FeedEvent = { key: 'ccu-applied:c9', kind: 'hangar', title: 'Old chain: chain applied, the Dummy Target is in your hangar', body: '2 CCUs used · worth $1,234.56 · moved to Completed in My chains', url: 'hub.html#ccu', at: 1_700_000_000_000, seen: false };
    await feedItem.setValue([old]);
    setPrivacy(false);
    expect(await feedText()).toContain('worth $1,234.56');
    setPrivacy(true);
    const text = await feedText();
    expect(text).not.toContain('1,234.56');
    expect(text).toContain('2 CCUs used');
    expect(text).toContain(`worth $${MASK}`);
  });
});
