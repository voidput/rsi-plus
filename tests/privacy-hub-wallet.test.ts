// @vitest-environment happy-dom
// Screenshare mode: when the credits box isn't found, the "Details" diagnostic quotes raw account-page text around
// "credit" / "UEC" (balances included) — it must not reach the DOM.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { flushSync, mount, tick, unmount } from 'svelte';
import { CREDIT_PAGES } from '@/lib/account';
import { setPrivacy } from '@/lib/privacy.svelte';
import WalletPanel from '@/components/WalletPanel.svelte';

// The store-credit label reworded, so the parser misses it and falls back to the diagnostic.
const PAGE =
  '<html><body><h2>CREDITS</h2><div class="credits"><a class="credit-log js-credit-log">Credit Log</a><div class="credit-line"><strong>$731.94</strong> <span>USD</span><em>STORE BALANCE</em></div></div>' +
  '<div class="credits"><a class="js-uec-log">UEC Log</a><div class="credit-line uec"><strong>¤58,300</strong> <span>UEC</span><em>United Earth Credits</em></div></div><h2>SUBSCRIPTIONS</h2></body></html>';

const settle = async () => {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 10));
    await tick();
    flushSync();
  }
};

async function readCredits(on: boolean) {
  fakeBrowser.reset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: unknown) => {
      if (CREDIT_PAGES.some((p) => String(u).endsWith(p))) return new Response(PAGE, { status: 200, headers: { 'content-type': 'text/html' } });
      throw new Error('offline');
    }),
  );
  setPrivacy(on);
  const target = document.createElement('div');
  document.body.appendChild(target);
  const c = mount(WalletPanel, { target });
  await settle();
  [...target.querySelectorAll('button')].find((b) => /Read credits|Refresh credits/.test(b.textContent ?? ''))!.click();
  await settle();
  const text = (target.textContent ?? '').replace(/\s+/g, ' ');
  const html = target.innerHTML;
  unmount(c);
  target.remove();
  return { text, html };
}

afterEach(() => (vi.unstubAllGlobals(), setPrivacy(false)));

describe('WalletPanel credits diagnostic in screenshare mode', () => {
  it('quotes the page text with privacy off', async () => {
    const { text } = await readCredits(false);
    expect(text).toContain('Details:');
    expect(text).toContain('731.94');
  });
  it('keeps it out of the DOM with privacy on', async () => {
    const { text, html } = await readCredits(true);
    expect(text).toContain('Details:');
    expect(html).not.toContain('731.94');
    expect(html).not.toContain('58,300');
  });
});
