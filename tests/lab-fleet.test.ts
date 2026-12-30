// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pledge } from '@/lib/hangar';
import type { GameShip } from '@/lib/items';
import type { CatalogShip } from '@/lib/store';

const bg = vi.hoisted(() => vi.fn());
vi.mock('@/lib/messages', () => ({ bg }));
import { isLabRequest, LAB_ORIGIN, labFleet } from '@/lib/lab-fleet';

const cat = (id: number, name: string): CatalogShip => ({ id, name, manufacturer: 'Drake Interplanetary', focus: '', msrp: 0, flyable: '', link: '', thumb: null, standalone: [], ccu: [] });
const SHIPS = [cat(1, 'Cutlass Black'), cat(2, 'Caterpillar')];
const pledge = (id: number, title: string) =>
  ({ id, name: 'Secret Pack', value: 110, date: 'May 1, 2020', type: 'ship', items: [{ title, kind: 'Ship', customName: 'My Secret Name' }], ships: [title], nickname: 'My Secret Name', lti: true, warbond: true, insurance: 'LTI' }) as unknown as Pledge;
const game = [{ id: 1, name: 'Cutlass Black', how: 'bought', count: 2 }] as GameShip[];

describe('labFleet', () => {
  it('model names only, each once, pledged and in-game alike', () => {
    const f = labFleet({ pledges: [pledge(9003, 'Cutlass Black'), pledge(9002, 'Cutlass Black'), pledge(9001, 'Caterpillar')] }, game, SHIPS);
    expect(f).toEqual({ status: 'ok', ships: ['Caterpillar', 'Cutlass Black'] });
    expect(labFleet(null, game, SHIPS)).toEqual({ status: 'ok', ships: ['Cutlass Black'] });
  });
  it('leaves out ships the Lab has no data for', () => {
    expect(labFleet({ pledges: [pledge(1, 'Orion'), pledge(2, 'Cyclone'), pledge(3, 'Caterpillar')] }, [], [...SHIPS, cat(3, 'Orion'), cat(4, 'Cyclone')]).ships).toEqual(['Caterpillar']);
  });
  it('says when the hangar is partly loaded or there is nothing to give', () => {
    expect(labFleet({ pledges: [pledge(1, 'Caterpillar')], complete: false }, [], SHIPS).status).toBe('partial');
    expect(labFleet(null, [], SHIPS)).toEqual({ status: 'empty', ships: [] });
  });
});

describe('isLabRequest', () => {
  it('takes only the ship request meant for RSI+', () => {
    expect(isLabRequest({ to: 'rsi-plus', type: 'ships' })).toBe(true);
    for (const m of [null, 'ships', { type: 'ships' }, { to: 'rsi-plus', type: 'ping' }, { from: 'rsi-plus', type: 'ships' }]) expect(isLabRequest(m)).toBe(false);
  });
});

describe('lab content script', () => {
  let handler: (e: unknown) => Promise<void>;
  let posted: Record<string, unknown>[];
  const click = (isActive: boolean) => Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive } });
  const ask = (data: unknown, over = {}) => handler({ source: window, origin: LAB_ORIGIN, data, ...over });
  beforeEach(async () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(`${LAB_ORIGIN}/trade.html`);
    posted = [];
    bg.mockReset().mockResolvedValue({ status: 'ok', ships: ['Caterpillar'], at: 5, extra: 'x' });
    vi.spyOn(window, 'postMessage').mockImplementation(((m: Record<string, unknown>, o: string) => (expect(o).toBe(LAB_ORIGIN), posted.push(m))) as never);
    const mod = (await import('@/entrypoints/lab.content/index')).default as unknown as { main(ctx: unknown): void };
    mod.main({ addEventListener: (_t: unknown, _n: string, f: typeof handler) => (handler = f) });
  });
  afterEach(() => void vi.restoreAllMocks());

  it('gives the names within a click, and only status and ships of the answer', async () => {
    click(true);
    await ask({ to: 'rsi-plus', type: 'ships' });
    expect(posted).toEqual([{ from: 'rsi-plus', type: 'ships', v: 1, status: 'ok', ships: ['Caterpillar'] }]);
  });
  it('is silent on load, without a click, on other messages, and for another window or origin', async () => {
    click(false);
    await ask({ to: 'rsi-plus', type: 'ships' });
    click(true);
    await ask({ to: 'rsi-plus', type: 'ping' });
    await ask({ to: 'rsi-plus', type: 'ships' }, { origin: 'https://evil.example' });
    await ask({ to: 'rsi-plus', type: 'ships' }, { source: null });
    expect(posted).toEqual([]);
    expect(bg).not.toHaveBeenCalled();
  });
  it('answers error when the background refuses', async () => {
    click(true);
    bg.mockRejectedValue(new Error('off'));
    await ask({ to: 'rsi-plus', type: 'ships' });
    expect(posted).toEqual([{ from: 'rsi-plus', type: 'ships', v: 1, status: 'error', ships: [] }]);
  });
});
