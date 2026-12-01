// @vitest-environment happy-dom
// The Impound content script on theimpound.com: account-derived values (paid, pledge names, buyback ids / prices,
// owned marks) must not be readable from the store page's DOM, must not be text nodes at all (a page script can
// `window.find` text inside closed roots: the Chromium block at the end checks that for real), and screenshare mode must reach them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fakeBrowser } from 'wxt/testing/fake-browser';

vi.mock('@/lib/messages', () => ({ bg: () => Promise.reject(new Error('no background in test')) }));

import { buybackItem, catalogItem, hangarItem, impoundCacheItem, patchSettings, privacyItem } from '@/lib/settings';

const PACK = 'Secret Pack Omega';
const BB_ID = 987654;
const HANDLE = 'vfy-paint';
const TITLE = 'Cutlass - Vfyblack Paint';
/** Strings that come from the account (hangar, buyback): never a text node, never in the page's DOM. */
const ACCOUNT = [PACK, String(BB_ID), '$40', '$15', 'you paid', 'You paid', 'In your buyback', 'in your hangar'];

/** What a script of the store page sees: text, every title, the classes and data attributes on its own cards. */
const pageRead = () =>
  [
    document.body.textContent ?? '',
    ...[...document.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => `${a.name}=${a.value}`)),
  ].join(' | ');

/** Shadow roots the content script makes (closed: only reachable by spying on attachShadow). */
let roots: ShadowRoot[] = [];
/** Text nodes in RSI+'s roots: what `window.find` could match (the `<style>` aside). */
const shadowText = (rs = roots) =>
  rs
    .map((r) => {
      const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
      const out: string[] = [];
      for (let t = w.nextNode(); t; t = w.nextNode()) if (t.parentElement?.tagName !== 'STYLE') out.push(t.textContent ?? '');
      return out.join(' ');
    })
    .join(' | ');
/** What RSI+ draws now (roots still in the page) as generated content (`acct`), plus titles: what the user sees. */
const shadowAcct = () =>
  roots.filter((r) => r.host.isConnected).map((r) => [...[...r.querySelectorAll('[data-rp-t]')].map((n) => n.getAttribute('data-rp-t')), ...[...r.querySelectorAll('[title]')].map((n) => n.getAttribute('title'))].join(' ')).join(' | ');
/**
 * Everything a page script could tell apart without layout: the page's DOM, every text node in RSI+'s roots, and the
 * titles on nodes that are not `acct` (generated content and its own tooltips aside). Equal for two accounts = no text leak.
 */
const publicView = () =>
  [pageRead(), shadowText(roots.filter((r) => r.host.isConnected)), ...roots.filter((r) => r.host.isConnected).flatMap((r) => [...r.querySelectorAll('[title]:not([data-rp-t])')].map((n) => n.getAttribute('title')))].join(' | ');
const expectClean = () => {
  const page = pageRead();
  const text = shadowText();
  for (const s of ACCOUNT) {
    expect(page).not.toContain(s);
    expect(text).not.toContain(s);
  }
};

beforeEach(() => {
  roots = [];
  const orig = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
    const r = orig.call(this, init);
    roots.push(r);
    return r;
  });
});
/** The last boot's content script: stopped so it can't repaint into the next test's page. */
let invalidate: (() => void)[] = [];
afterEach(() => {
  invalidate.forEach((f) => f());
  invalidate = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tick = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const SHOPIFY = { handle: HANDLE, title: TITLE, product_type: 'Paint', vendor: '', tags: [], variants: [{ id: 11, title: 'Default Title', sku: 'P.9.9', price: '25.00', available: true }] };
const PAINT = { handle: HANDLE, title: TITLE, type: 'Paint', vendor: '', tags: [], variants: [{ id: 11, title: 'Default Title', sku: 'P.9.9', price: 2500, compareAt: null, available: true }] };

/** What the account holds: two of these differ only in account data (same shape: owned, paid in a pack, in buyback). */
interface Account {
  pack: string;
  /** Pledge melt value, dollars. */
  value: number;
  bbId: number;
  /** Buyback price, cents. */
  bbCents: number;
  /** Extra pledges (a ship hull for the upgrade case). */
  more?: unknown[];
}
const ACCT_A: Account = { pack: PACK, value: 40, bbId: BB_ID, bbCents: 1500 };
const ACCT_B: Account = { pack: 'Mustang Wide Collector Bundle Of Many Words', value: 12345.67, bbId: 1, bbCents: 999999 };
const pledge = (id: number, name: string, value: number, items: { title: string; kind: string }[], type = 'paint') => ({ id, name, value, date: '', type, items, ships: [], upgrade: null, lti: false, insurance: '', warbond: false, giftable: false, meltable: true, hasGame: false, upgraded: false, nickname: '' });

/** A two-variant upgrade: from the Aurora (cheapest, shown to anyone) or from the Cutlass Black (the hull you may own). */
const ship = (id: number, name: string, msrp: number) => ({ id, name, manufacturer: '', focus: '', msrp, flyable: '', link: '', thumb: null, standalone: [], ccu: [] });
const CCU_SHIPS = [ship(1, 'Aurora MR', 3000), ship(2, 'Cutlass Black', 11000), ship(3, 'Constellation Andromeda', 24000)];
const CCU = {
  handle: 'upgrade-andromeda',
  title: 'Upgrade - Constellation Andromeda',
  type: 'Upgrade',
  vendor: '',
  tags: [],
  variants: [
    { id: 1, title: 'From Aurora MR', sku: '1-3.S.CCU', price: 14000, compareAt: null, available: true },
    { id: 2, title: 'From Cutlass Black', sku: '2-3.S.CCU', price: 15000, compareAt: null, available: true },
  ],
};
const CCU_NO_HULL = { product: CCU, ships: CCU_SHIPS, account: ACCT_A };
const CCU_HULL = { ...CCU_NO_HULL, account: { ...ACCT_A, more: [pledge(2, 'Cutlass Black Standalone', 110, [{ title: 'Cutlass Black', kind: 'Ship' }], 'ship')] } };

/** `privacy: null`: never written (an install from before the mirror, hub not opened since). */
async function boot({ privacy = false as boolean | null, path = '/collections/paints', account = ACCT_A, product = PAINT as { handle: string; title: string }, ships = [] as unknown[] } = {}) {
  // A second boot in one test: the first content script must not paint into this page.
  invalidate.forEach((f) => f());
  invalidate = [];
  await tick(250);
  fakeBrowser.reset();
  vi.resetModules();
  document.head.innerHTML = '';
  const handle = product.handle;
  document.body.innerHTML = path.startsWith('/products/')
    ? `<div class="product-single__meta"><h1 class="product-single__title">${product.title}</h1><div class="product-block--price"><span class="money">$25.00</span></div></div>`
    : `
    <div class="grid grid--uniform"><div class="grid-product" data-product-handle="${handle}">
      <div class="grid-product__content"><div class="grid-product__image-mask"></div><div class="grid-product__meta"><span class="money">$25.00</span></div></div>
    </div></div>
    <ul id="planted"><li><a href="/products/${handle}">planted by page script</a></li></ul>`;
  (window as any).happyDOM?.setURL?.(`https://theimpound.com${path}`);
  vi.stubGlobal('fetch', (url: string) =>
    /products\.json/.test(String(url)) ? Promise.resolve({ ok: true, status: 200, json: async () => ({ products: [SHOPIFY] }) }) : Promise.reject(new Error('no network')),
  );
  await patchSettings({ impound: true } as any);
  if (privacy != null) await privacyItem.setValue(privacy);
  if (ships.length) await catalogItem.setValue({ at: Date.now(), ships } as any);
  await hangarItem.setValue({
    at: Date.now(),
    pledges: [pledge(1, account.pack, account.value, [{ title: TITLE, kind: 'Skin' }, { title: 'Other Item', kind: 'Flair' }]), ...(account.more ?? [])],
  } as any);
  await buybackItem.setValue({ at: Date.now(), items: [{ id: account.bbId, name: TITLE, date: '', contained: '', price: account.bbCents, type: 'paint', upgrade: null, url: null }] } as any);
  await impoundCacheItem.setValue({ [handle]: { at: Date.now(), p: product } } as any);
  const mod = await import('@/entrypoints/impound.content/index');
  const ctx = { onInvalidated: (f: () => void) => invalidate.push(f), addEventListener: (t: EventTarget, type: string, fn: any, o?: any) => t.addEventListener(type, fn, o) };
  await (mod.default as any).main(ctx);
  await tick();
}
/** *Whole collection* in the toolbar (inside its closed root). */
async function openTable() {
  const btn = roots.flatMap((r) => [...r.querySelectorAll<HTMLButtonElement>('button')]).find((b) => b.textContent === 'Whole collection');
  expect(btn).toBeTruthy();
  btn!.click();
  await tick(50);
}

describe('impound content script: isolation from the store page', () => {
  it('keeps pledge names, paid amounts, buyback ids and owned marks out of the page DOM and out of every text node', async () => {
    await boot();
    expectClean();
    expect(pageRead()).not.toMatch(/owned|hangar/i);
    expect(document.querySelector('.grid-product')!.className).toBe('grid-product');
    // *Dim owned* (on by default) is the one signal left on the store's card: an inline opacity on its picture.
    expect(document.querySelector<HTMLElement>('.grid-product__image-mask')!.style.opacity).toBe('0.45');
    // RSI+ still draws it all, in closed roots the page can't open, as generated content with a name for screen readers.
    expect(roots.length).toBeGreaterThan(0);
    expect(roots.every((r) => r.mode === 'closed')).toBe(true);
    expect([...document.querySelectorAll('*')].some((n) => n.shadowRoot)).toBe(false);
    const ui = shadowAcct();
    expect(ui).toContain('you paid $40');
    expect(ui).toContain(PACK);
    expect(ui).toContain('In your buyback: $15');
    expect(ui).toContain(`#${BB_ID}`);
    const own = roots.flatMap((r) => [...r.querySelectorAll('[data-rp-t]')]).find((n) => n.getAttribute('data-rp-t')!.includes('in your hangar'))!;
    expect(own.getAttribute('aria-label')).toBe(own.getAttribute('data-rp-t'));
    expect(own.getAttribute('role')).toBe('img');
    expect(own.childNodes.length).toBe(0);
    // Public text stays text (the toolbar), and every root carries the rule that draws `data-rp-t`.
    expect(shadowText()).toContain('Whole collection');
    expect(roots.every((r) => r.firstElementChild?.tagName === 'STYLE' && r.firstElementChild.textContent!.includes('content:attr(data-rp-t)'))).toBe(true);
    // Styles travel with the UI, not into the store's <head>.
    expect(document.querySelector('style')).toBeNull();
  });

  it('whole-collection table: rows, the You / buyback cells and the counts are generated content', async () => {
    await boot();
    await openTable();
    expectClean();
    // The listing's title is public, but which listings the table holds follows your filters: not text either.
    expect(shadowText()).not.toContain(TITLE);
    const ui = shadowAcct();
    expect(ui).toContain(TITLE);
    expect(ui).toContain('in your hangar');
    expect(ui).toContain('In your buyback: $15');
    expect(ui).toContain('1 of 1 listings');
    // Screen readers: a cell / link holding one drawn text is named by it, not an image inside it.
    const named = roots.flatMap((r) => [...r.querySelectorAll('td[aria-label], a[aria-label]')]);
    expect(named.map((n) => n.getAttribute('aria-label'))).toContain(TITLE);
    for (const n of named) {
      expect(n.firstElementChild!.getAttribute('aria-hidden')).toBe('true');
      expect(n.firstElementChild!.hasAttribute('role')).toBe(false);
    }
  });

  it('whole-collection table masks your figures in screenshare mode', async () => {
    await boot({ privacy: true });
    await openTable();
    expectClean();
    const ui = shadowAcct();
    expect(ui).not.toContain('$15');
    expect(ui).toContain('In your buyback: $•••');
  });

  it('product page: the own / paid lines are generated content, masked in screenshare mode', async () => {
    await boot({ path: `/products/${HANDLE}` });
    expectClean();
    expect(shadowAcct()).toContain(`You paid $40 (in ${PACK}): ${PACK} (melt value)`);
    expect(shadowAcct()).toContain('in your hangar');
    await privacyItem.setValue(true);
    await tick();
    expectClean();
    expect(shadowAcct()).not.toContain(PACK);
    expect(shadowAcct()).toContain('You paid $••• (in •••): ••• (melt value)');
  });

  it('public text, titles and the page DOM are the same for two accounts that differ only in account data', async () => {
    await boot({ account: ACCT_A });
    const a = publicView();
    await boot({ account: ACCT_B });
    expect(publicView()).toBe(a);
    await boot({ account: ACCT_A, path: `/products/${HANDLE}` });
    const pa = publicView();
    await boot({ account: ACCT_B, path: `/products/${HANDLE}` });
    expect(publicView()).toBe(pa);
  });

  it('an upgrade with several from-ships shows the same plain price line whichever hull you own', async () => {
    await boot(CCU_NO_HULL);
    const without = publicView();
    expect(shadowText()).toContain('RSI $210');
    await boot(CCU_HULL);
    // The variant you can apply (from the Cutlass you own) is still shown: as generated content.
    expect(shadowAcct()).toContain('RSI $130');
    expect(shadowText()).not.toContain('RSI $130');
    expect(publicView()).toBe(without);
  });

  it('only roots with pictures get the hover preview', async () => {
    const spy = vi.spyOn(ShadowRoot.prototype, 'addEventListener');
    await boot();
    expect(spy.mock.calls.filter((c) => c[0] === 'pointerover')).toHaveLength(0);
    await openTable();
    expect(spy.mock.calls.filter((c) => c[0] === 'pointerover')).toHaveLength(1);
  });
});

describe('impound content script: screenshare mode', () => {
  it('masks your own figures and names while the mode is on, and repaints when it flips', async () => {
    await boot({ privacy: true });
    let ui = shadowAcct();
    expect(ui).not.toContain(PACK);
    expect(ui).not.toContain(String(BB_ID));
    expect(ui).not.toContain('$40');
    expect(ui).not.toContain('$15');
    expect(ui).toContain('•••');
    await privacyItem.setValue(false);
    await tick();
    ui = shadowAcct();
    expect(ui).toContain('you paid $40');
    expect(ui).toContain('In your buyback: $15');
  });

  it('fails closed: masks while the flag was never written, unmasks once it is known to be off', async () => {
    await boot({ privacy: null });
    expect(await privacyItem.getValue()).toBeNull();
    let ui = shadowAcct();
    expect(ui).not.toContain(PACK);
    expect(ui).not.toContain('$40');
    expect(ui).toContain('$•••');
    await privacyItem.setValue(false);
    await tick();
    ui = shadowAcct();
    expect(ui).toContain('you paid $40');
  });

  it('setPrivacy mirrors the flag into extension storage; initPrivacy follows it', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    localStorage.clear();
    const p = await import('@/lib/privacy.svelte');
    const s = await import('@/lib/settings');
    p.setPrivacy(true);
    await tick(20);
    expect(await s.privacyItem.getValue()).toBe(true);
    p.setPrivacy(false);
    await tick(20);
    expect(await s.privacyItem.getValue()).toBe(false);
    // Turned on from another context (or a content script's view of it): the hub follows.
    p.initPrivacy();
    await tick(20);
    await s.privacyItem.setValue(true);
    await tick(20);
    expect(p.privacy.on).toBe(true);
    expect(localStorage.getItem('rsiplus:privacy')).toBe('1');
  });

  it('initPrivacy carries an existing localStorage flag into extension storage (first run after update)', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    localStorage.setItem('rsiplus:privacy', '1');
    const p = await import('@/lib/privacy.svelte');
    const s = await import('@/lib/settings');
    p.initPrivacy();
    expect(p.privacy.on).toBe(true);
    await tick(20);
    expect(await s.privacyItem.getValue()).toBe(true);
    expect(p.privacy.on).toBe(true);
    localStorage.clear();
  });

  it('a toggle made before initPrivacy has read storage is not undone by the stale stored value', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    localStorage.setItem('rsiplus:privacy', '1');
    const s = await import('@/lib/settings');
    await s.privacyItem.setValue(true);
    const p = await import('@/lib/privacy.svelte');
    p.initPrivacy();
    p.setPrivacy(false); // same tick: initPrivacy's read of `true` is still pending
    await tick(20);
    expect(p.privacy.on).toBe(false);
    expect(await s.privacyItem.getValue()).toBe(false);
    localStorage.clear();
  });

  it('a failed mirror write is retried once, then warned about', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    const s = await import('@/lib/settings');
    const p = await import('@/lib/privacy.svelte');
    const set = vi.spyOn(s.privacyItem, 'setValue').mockRejectedValueOnce(new Error('quota'));
    p.setPrivacy(true);
    await tick(20);
    expect(set).toHaveBeenCalledTimes(2);
    expect(await s.privacyItem.getValue()).toBe(true);
    set.mockRejectedValue(new Error('quota'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    p.setPrivacy(false);
    await tick(20);
    expect(warn).toHaveBeenCalled();
  });
});

describe('market-dom: hiding and dimming give the store its own inline styles back', () => {
  it('restores the inline display / opacity (and priority) the store had before', async () => {
    vi.resetModules();
    const m = await import('@/lib/market-dom');
    const { NO_IMP_FILTER } = await import('@/lib/impound');
    document.body.innerHTML = '<div class="grid"><div class="card" style="display: grid !important"><div class="grid-product__image-mask" style="opacity: 0.9"></div></div></div>';
    const card = document.querySelector<HTMLElement>('.card')!;
    const img = card.querySelector<HTMLElement>('.grid-product__image-mask')!;
    m.setDimmed(card, true);
    expect(img.style.opacity).toBe('0.45');
    m.setDimmed(card, false);
    expect(img.style.getPropertyValue('opacity')).toBe('0.9');
    const row = { product: { handle: 'h', title: 'h', type: '', vendor: '', tags: [], variants: [] }, variant: { price: 1 }, kind: 'ship', markup: null, rsi: { cents: null }, own: {}, info: {}, status: {} } as any;
    m.market.view = { f: { ...NO_IMP_FILTER, q: 'zzz-nothing' }, sort: 'store', dimOwned: true };
    m.applyView(new Map([[card, row]]));
    expect(card.style.getPropertyValue('display')).toBe('none');
    m.market.view = { f: { ...NO_IMP_FILTER }, sort: 'store', dimOwned: true };
    m.applyView(new Map([[card, row]]));
    expect(card.style.getPropertyValue('display')).toBe('grid');
    expect(card.style.getPropertyPriority('display')).toBe('important');
    m.setDimmed(card, true);
    m.releaseCards();
    expect(img.style.getPropertyValue('opacity')).toBe('0.9');
  });
});

/* ---------------------------------------------------------------- real browser ---------------------------------------------------------------- */

/**
 * happy-dom has no `window.find`, and that is how a page script reads text inside a closed root. So: the DOM the real
 * content script built above (light DOM + each closed root's contents, with the real style.css) is moved into headless
 * Chromium on a local page (every request aborted), re-attached as closed roots the way `isolate` does, and probed
 * from the page's own world. Skipped when there is no Chromium (`PROBE_CHROME=/path/to/chrome` to pick one).
 */
// Not `CHROME`: some shells set it to "true" (a flag, not a path).
const CHROME = process.env.PROBE_CHROME ?? '/usr/bin/chromium';
describe.skipIf(!existsSync(CHROME))('impound content script in Chromium: what a store page script can recover', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/entrypoints/impound.content/style.css'), 'utf8');
  /** The page as the content script left it: body HTML with each RSI+ host tagged, and each root's HTML. */
  const snapshot = () => {
    const live = roots.filter((r) => r.host.isConnected);
    live.forEach((r, i) => r.host.setAttribute('data-probe', String(i)));
    const body = document.body.innerHTML;
    live.forEach((r) => r.host.removeAttribute('data-probe'));
    return { body, shadows: live.map((r) => r.innerHTML) };
  };
  const PUBLIC_IN_ROOT = ['Whole collection', 'RSI+'];
  const CONTROL = 'Control Zeta 31337';

  type Snap = ReturnType<typeof snapshot>;
  type Browser = import('playwright-core').Browser;
  async function withBrowser<T>(f: (b: Browser) => Promise<T>): Promise<T> {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    try {
      return await f(browser);
    } finally {
      await browser.close();
    }
  }
  /** A page holding `snap`: the store's light DOM, each RSI+ root re-attached closed (what `isolate` does), refs dropped. */
  async function load(browser: Browser, snap: Snap) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await page.route('**/*', (r) => r.abort());
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>body{font:14px serif}</style></head><body>${snap.body}<div id="control"></div></body></html>`);
    await page.evaluate(
      ({ shadows, css, control }) => {
        shadows.forEach((html, i) => {
          const host = document.querySelector(`[data-probe="${i}"]`);
          if (!host) throw new Error(`no host ${i} in ${document.body.innerHTML.slice(0, 3000)}`);
          host.removeAttribute('data-probe');
          const r = host.attachShadow({ mode: 'closed' });
          r.innerHTML = html;
          r.querySelector('style')!.textContent += css;
        });
        // Plain text in a closed root: the probe must find this, or its "not found" proves nothing.
        document.getElementById('control')!.attachShadow({ mode: 'closed' }).innerHTML = `<span>${control}</span>`;
      },
      { shadows: snap.shadows, css, control: CONTROL },
    );
    return page;
  }

  /** Page rules a hostile store could add: inherited spacing, and a face for each family RSI+'s font stack used to name. */
  const face = (fam: string) => `@font-face{font-family:${fam};src:local("DejaVu Sans Mono"),local("Liberation Mono"),local("Noto Sans Mono");size-adjust:500%}`;
  const HOSTILE: Record<string, string> = {
    none: '',
    spacing: '.rp-imp{letter-spacing:20px;word-spacing:100px;text-indent:300px;white-space:pre;font-size:30px}',
    fonts: [face('-apple-system'), face('"Segoe UI"'), face('"system-ui"'), face('"sans-serif"')].join('\n'),
  };
  /**
   * Every RSI+ host's box as the page measures it, after the page styles the host (it owns that node): in flow, as
   * `inline-block`, at `min-content` / `max-content`, and forced to 40px (height then counts wrapped lines).
   */
  async function measure(browser: Browser, snap: Snap, hostile: string) {
    const page = await load(browser, snap);
    try {
      return await page.evaluate(async (hostile) => {
        const st = document.createElement('style');
        st.textContent = hostile;
        document.head.append(st);
        const hosts = [...document.querySelectorAll<HTMLElement>('.rp-imp')];
        const modes: Record<string, Partial<CSSStyleDeclaration>> = {
          flow: {},
          inlineBlock: { display: 'inline-block' },
          minContent: { display: 'block', width: 'min-content' },
          maxContent: { display: 'block', width: 'max-content' },
          narrow: { display: 'block', width: '40px' },
        };
        // Let any page font face load before measuring.
        hosts.forEach((h) => ((h.style.display = 'inline-block'), h.getBoundingClientRect()));
        await new Promise((r) => setTimeout(r, 150));
        await document.fonts.ready;
        const out: Record<string, string[]> = {};
        for (const [m, s] of Object.entries(modes))
          out[m] = hosts.map((h) => {
            h.removeAttribute('style');
            Object.assign(h.style, s);
            const r = h.getBoundingClientRect();
            h.removeAttribute('style');
            return `${r.width.toFixed(2)}x${r.height.toFixed(2)}`;
          });
        // A page face that loaded = some RSI+ glyph fell through to it (with a url() source: a request, no script).
        const used = [...document.fonts].filter((f) => f.status !== 'unloaded').map((f) => f.family);
        return { sizes: { n: hosts.length, ...out }, used };
      }, hostile);
    } finally {
      await page.close();
    }
  }
  /** The reviewer's attack on the plain price line: grow 'RSI $' a character at a time with `window.find`. */
  async function grownPrice(browser: Browser, snap: Snap) {
    const page = await load(browser, snap);
    try {
      return await page.evaluate(() => {
        const find = (s: string) => (getSelection()!.removeAllRanges(), (window as any).find(s, true, false, true) as boolean);
        const abc = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$().,:#-−+%·';
        let s = 'RSI $';
        for (let i = 0; i < 40; i++) {
          const c = [...abc].find((c) => find(s + c));
          if (!c) break;
          s += c;
        }
        return { grown: s, has210: find('RSI $210'), has130: find('RSI $130'), control: find('Control Zeta') };
      });
    } finally {
      await page.close();
    }
  }

  async function probe(snap: Snap, secrets: string[]) {
    return withBrowser(async (browser) => {
      const page = await load(browser, snap);
      return await page.evaluate(
        ({ secrets, publics, control }) => {
          const find = (s: string) => {
            getSelection()!.removeAllRanges();
            return (window as any).find(s, true, false, true) as boolean; // case-sensitive, wrap around
          };
          // The reviewer's attack: grow a known prefix one character at a time.
          const abc = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$().,:#-•✓';
          const grow = (seed: string) => {
            let s = seed;
            for (let i = 0; i < 40; i++) {
              const c = [...abc].find((c) => find(s + c));
              if (!c) break;
              s += c;
            }
            return s;
          };
          getSelection()!.selectAllChildren(document.body);
          const selection = getSelection()!.toString();
          getSelection()!.removeAllRanges();
          const walk = [...document.querySelectorAll('*')].map((n) => [...n.attributes].map((a) => `${a.name}=${a.value}`).join(' ')).join(' ') + document.documentElement.textContent;
          const seeds = ['you', 'You', 'In your', 'in your', 'Secret', '✓'];
          return {
            seeds,
            found: Object.fromEntries(secrets.map((s) => [s, find(s)])),
            grown: seeds.map(grow),
            publics: Object.fromEntries(publics.map((s) => [s, find(s)])),
            control: find(control) && grow("Control") === control,
            text: [document.body.innerText, selection, walk].join(' | '),
          };
        },
        { secrets, publics: ['$25.00', ...PUBLIC_IN_ROOT], control: CONTROL },
      );
    });
  }
  const expectUnrecoverable = (out: Awaited<ReturnType<typeof probe>>, secrets: string[], publics: string[]) => {
    expect(out.control).toBe(true);
    expect(Object.entries(out.found).filter(([, v]) => v)).toEqual([]);
    // Grown prefixes stop at the seed: no character after it matches anywhere.
    expect(out.grown).toEqual(out.seeds);
    for (const s of secrets) expect(out.text).not.toContain(s);
    expect(out.publics['$25.00']).toBe(true);
    for (const p of publics) expect(out.publics[p]).toBe(true);
  };

  it('collection page with the whole-collection table open', { timeout: 60_000 }, async () => {
    await boot();
    await openTable();
    // The listing title too: public, but the table's rows follow your filters (and the fixture's card has no title).
    const secrets = [...ACCOUNT, TITLE];
    expectUnrecoverable(await probe(snapshot(), secrets), secrets, ['Whole collection', 'RSI+']);
  });

  it('product page', { timeout: 60_000 }, async () => {
    await boot({ path: `/products/${HANDLE}` });
    expectUnrecoverable(await probe(snapshot(), ACCOUNT), ACCOUNT, ['RSI+']);
  });

  /**
   * Layout: two accounts of the same shape (owned, paid in a pack, in buyback) but different pledge names, amounts and
   * buyback ids / prices. Every host must measure the same however the page styles it, and the page's inherited spacing /
   * font faces must not change a single box. (A different *shape* — an owned line or not — still changes the line count,
   * so the height: documented as residual in PRIVACY.md, not asserted here.)
   */
  for (const [what, path] of [
    ['collection page (card, mini, toolbar, table)', '/collections/paints'],
    ['product page', `/products/${HANDLE}`],
  ] as const)
    it(`${what}: host sizes don't follow account text, under hostile page CSS too`, { timeout: 90_000 }, async () => {
      await boot({ account: ACCT_A, path });
      if (path.startsWith('/collections')) await openTable();
      const a = snapshot();
      await boot({ account: ACCT_B, path });
      if (path.startsWith('/collections')) await openTable();
      const b = snapshot();
      await withBrowser(async (browser) => {
        const base = (await measure(browser, a, '')).sizes;
        expect(base.n).toBeGreaterThan(path.startsWith('/collections') ? 3 : 0);
        for (const [name, css] of Object.entries(HOSTILE)) {
          const ma = await measure(browser, a, css);
          const mb = await measure(browser, b, css);
          expect({ name, ...mb.sizes }).toEqual({ name, ...ma.sizes });
          // The reset at the root: page rules on the host reach nothing inside.
          expect({ name, ...ma.sizes }).toEqual({ name, ...base });
          // Generic font keywords only: no glyph of RSI+'s (✓ owned …) falls through to a face the page named.
          expect({ name, used: [...ma.used, ...mb.used] }).toEqual({ name, used: [] });
        }
      });
    });

  it("an upgrade's plain price line doesn't follow the from-ship you own (grown 'RSI $' prefix)", { timeout: 60_000 }, async () => {
    await boot(CCU_NO_HULL);
    const without = snapshot();
    await boot(CCU_HULL);
    const withHull = snapshot();
    await withBrowser(async (browser) => {
      const w0 = await grownPrice(browser, without);
      const w1 = await grownPrice(browser, withHull);
      expect(w0.control).toBe(true);
      expect(w0.has210).toBe(true);
      expect(w1.has130).toBe(false);
      expect(w1).toEqual(w0);
    });
  });
});
