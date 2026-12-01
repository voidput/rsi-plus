// @vitest-environment happy-dom
// A friend whose handle lowercases to `constructor` or `__proto__` must not take the Friends panel down: the org cache
// lookup used to return Object.prototype members, so groupByOrg got `undefined` orgs and threw on `.filter`.
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
// vitest resolves `svelte` to its server build here; mounting a component needs the client one.
// @ts-expect-error the client entry ships no declaration file
vi.mock('svelte', async () => await import('../node_modules/svelte/src/index-client.js'));
import { flushSync, mount, tick, unmount } from 'svelte';
import FriendsPanel from '@/components/FriendsPanel.svelte';

const member = (id: string, nickname: string) => ({ id, displayname: `DN-${id}`, nickname, avatar: null, presence: { status: 'online', info: '', since: 0 } });

async function render(nicks: string[]) {
  fakeBrowser.reset();
  const friends = nicks.map((n, i) => member(String(i + 1), n));
  const orgsAsked: string[] = [];
  (fakeBrowser.runtime as unknown as { sendMessage: unknown }).sendMessage = vi.fn(async (msg: { type: string; nicknames?: string[] }) => {
    if (msg.type === 'orgs:get') orgsAsked.push(...(msg.nicknames ?? []));
    // Storage reads land first, as in the real hub.
    if (msg.type === 'friends:get') await new Promise((r) => setTimeout(r, 50));
    if (msg.type === 'friends:get') return { ok: true, data: { me: member('0', 'me'), friends, requests: [], source: 'v2', warnings: [] } };
    return { ok: true, data: {} };
  });
  const errors: string[] = [];
  const onErr = (e: unknown) => errors.push(String((e as Error)?.message ?? e));
  process.on('uncaughtException', onErr);
  process.on('unhandledRejection', onErr);
  const target = document.createElement('div');
  document.body.append(target);
  let app: ReturnType<typeof mount> | undefined;
  try {
    app = mount(FriendsPanel, { target });
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 10));
      try {
        await tick();
        flushSync();
      } catch (e) {
        onErr(e);
      }
    }
  } catch (e) {
    onErr(e);
  }
  const text = target.textContent ?? '';
  try {
    if (app) unmount(app);
  } catch {
    /* already torn down by the error */
  }
  target.remove();
  process.off('uncaughtException', onErr);
  process.off('unhandledRejection', onErr);
  return { errors, rows: nicks.filter((n) => text.includes('@' + n)), orgsAsked };
}

describe('FriendsPanel with prototype-member handles', () => {
  it('control: ordinary handles render', async () => {
    const r = await render(['alice', 'bob']);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual(['alice', 'bob']);
  });
  it.each(['Constructor', '__proto__'])('renders a friend list containing %s', async (nick) => {
    const r = await render(['alice', nick]);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual(['alice', nick]);
  });
});
