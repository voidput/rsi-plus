/**
 * Load every page of the hangar / buyback list. Runs in an extension page (hub) — needs DOMParser, and the
 * request carries the user's RSI session cookies via the extension's host permission.
 * RSI quirk: a page number past the end returns the last page again → stop on a repeated first id.
 */
import { parseBuybackDetail, parseBuybackPage, parseBuybackTokens, parseHangarPage, type BuybackItem, type Pledge, HANGAR_PAGE, creditsDebug, parseCredits, type Credits } from './hangar';
import { SPECTRUM_ORIGIN } from './types';
import { sleep } from './utils';

/**
 * Remember what a buy-back page said about Credit Buy-Back tokens (never fails the load). `settings` is imported lazily:
 * the offscreen document loads this module for `loadHangar` and has no storage API, and evaluating `settings` there
 * runs the storage items' migrations (`[@wxt-dev/storage] Migration failed … add the 'storage' permission`).
 */
const saveTokens = (tokens: number) =>
  void import('./settings').then(({ buybackTokenItem }) => buybackTokenItem.setValue({ at: Date.now(), tokens })).catch(() => undefined);

export class NotLoggedIn extends Error {
  constructor() {
    super('Not logged in — sign in on robertsspaceindustries.com, then retry.');
  }
}

/** RSI bounces logged-out account pages to /connect (or the sign-in form): throw `NotLoggedIn` so every reader says the same thing. */
export function assertLoggedIn(res: Response): void {
  if (/\/(connect|login|sign-?in)\b/i.test(new URL(res.url).pathname)) throw new NotLoggedIn();
}

async function getPage(path: string, page: number, tries = 0): Promise<Document> {
  const res = await fetch(`${SPECTRUM_ORIGIN}${path}?page=${page}&pagesize=${HANGAR_PAGE}`, { credentials: 'include' });
  if (res.status === 429 && tries < 5) {
    await sleep(5000 * (tries + 1));
    return getPage(path, page, tries + 1);
  }
  if (!res.ok) throw new Error(`${path} page ${page}: HTTP ${res.status}`);
  assertLoggedIn(res);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  // Logged-out account pages render the sign-in form instead of the list.
  if (!doc.querySelector('.list-items, article.pledge, .pledge') && doc.querySelector('form[action*="signin"], #signin, .sign-in')) throw new NotLoggedIn();
  return doc;
}

export interface Progress<T> {
  /** Last page fully read. */
  page: number;
  /** Total pages, when the page's pagination says (highest `page=N` link); undefined if unknown. */
  pages?: number;
  /** Everything read so far (a fresh array each call — safe to store). */
  items: T[];
}

/**
 * Read pages from `resume.page + 1` on. `onProgress` fires after every page with everything so far, so callers
 * can persist partial results — a refresh or a failing page never loses what was already read.
 */
async function loadAll<T extends { id: number; page?: number }>(
  path: string,
  parse: (d: ParentNode) => T[],
  onProgress: (p: Progress<T>) => void | Promise<void>,
  signal?: AbortSignal,
  resume: Progress<T> = { page: 0, items: [] },
): Promise<T[]> {
  const all: T[] = [...resume.items];
  const seen = new Set<number>(all.map((i) => i.id));
  let pages: number | undefined;
  for (let page = resume.page + 1; page < 500; page++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const doc = await getPage(path, page);
    pages = pageCount(doc) ?? pages;
    const items = parse(doc);
    const fresh = items.filter((i) => !seen.has(i.id) || i.id === 0);
    if (!items.length || !fresh.length) break; // empty, or RSI repeating the last page
    for (const i of fresh) {
      seen.add(i.id);
      i.page = page;
      all.push(i);
    }
    await onProgress({ page, pages, items: [...all] });
    if (items.length < 10) break;
    if (page > 20) await sleep(400); // be gentle with very large hangars
  }
  return all;
}

export const loadHangar = (onProgress: (p: Progress<Pledge>) => void | Promise<void>, signal?: AbortSignal, resume?: Progress<Pledge>): Promise<Pledge[]> =>
  loadAll('/account/pledges', parseHangarPage, onProgress, signal, resume);

export async function loadBuyback(onProgress: (p: Progress<BuybackItem>) => void | Promise<void>, signal?: AbortSignal, resume?: Progress<BuybackItem>): Promise<BuybackItem[]> {
  // The queue shows the yellow token notice while a token is available; a whole read without it = none.
  let tokens: number | null = null;
  const all = await loadAll(
    '/account/buy-back-pledges',
    (doc) => {
      const t = parseBuybackTokens(doc);
      if (t != null) tokens = Math.max(tokens ?? 0, t);
      return parseBuybackPage(doc);
    },
    onProgress,
    signal,
    resume,
  );
  if (all.length && !resume) saveTokens(tokens ?? 0);
  return all;
}

export interface HangarUpdate {
  pledges: Pledge[];
  /** Pages read (vs the whole hangar on a full reload). */
  pages: number;
  added: number;
  removed: number;
  changed: number;
}

/** Quick-update result for the buyback queue (`items` in place of `pledges`). */
export interface BuybackUpdate extends Omit<HangarUpdate, 'pledges'> {
  items: BuybackItem[];
}

const same = (a: Pledge, b: Pledge) => JSON.stringify({ ...a, page: 0 }) === JSON.stringify({ ...b, page: 0 });

/**
 * Read `path` from page 1 until a page matches a stretch of `saved` (same keys in the same order, `same` contents),
 * then keep the saved rest after it. RSI lists hangar and buyback newest first, so new entries and removals above
 * that point are picked up; a change further down needs a full reload. Nothing is saved on the way (`onProgress` is
 * for the progress bar), so a stop or a failing page leaves the saved list as it was. No match = reads to the end.
 */
async function quickUpdate<T extends { id: number; page?: number }>(
  path: string,
  parse: (d: ParentNode) => T[],
  saved: T[],
  key: (t: T) => string,
  same: (fresh: T, old: T) => boolean,
  onProgress?: (p: { page: number; pages?: number; count: number }) => void,
  signal?: AbortSignal,
) {
  const at = new Map(saved.map((p, i) => [key(p), i]));
  const read: T[] = [];
  const seen = new Set<string>();
  let pages: number | undefined;
  let per = 0;
  let tail: T[] = [];
  let fetched = 0;
  for (let page = 1; page < 500; page++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const doc = await getPage(path, page);
    fetched++;
    pages = pageCount(doc) ?? pages;
    const items = parse(doc);
    const fresh = items.filter((i) => !seen.has(key(i)));
    if (!items.length || !fresh.length) break; // empty, or RSI repeating the last page
    per ||= items.length;
    for (const i of fresh) (seen.add(key(i)), (i.page = page), read.push(i));
    onProgress?.({ page, pages, count: read.length });
    const idx = items.map((i) => at.get(key(i)) ?? -1);
    const anchored = idx[0]! >= 0 && idx.every((n, k) => n === idx[0]! + k && same(items[k]!, saved[n]!));
    if (anchored) {
      tail = saved.slice(idx[idx.length - 1]! + 1).filter((p) => !seen.has(key(p)));
      break;
    }
    if (items.length < 10) break;
    if (page > 20) await sleep(400);
  }
  const list: T[] = [...read, ...tail.map((p, i): T => ({ ...p, page: Math.floor((read.length + i) / (per || 10)) + 1 }))];
  const kept = new Set(list.map(key));
  return {
    list,
    read,
    pages: fetched,
    added: read.filter((p) => !at.has(key(p))).length,
    removed: saved.filter((p) => !kept.has(key(p))).length,
    changed: read.filter((p) => at.has(key(p)) && !same(p, saved[at.get(key(p))!]!)).length,
  };
}

/** Quick update against a saved hangar (`quickUpdate`): new pledges, and melts / gifts / upgrades near the top. */
export async function updateHangar(
  saved: Pledge[],
  onProgress?: (p: { page: number; pages?: number; count: number }) => void,
  signal?: AbortSignal,
): Promise<HangarUpdate> {
  const { list, read: _r, ...u } = await quickUpdate('/account/pledges', parseHangarPage, saved, (p) => String(p.id), same, onProgress, signal);
  return { pledges: list, ...u };
}

/** What the buyback list page itself says about an entry (contents / price come from its own page, read separately). */
const buybackListKey = (b: BuybackItem) => (b.id ? String(b.id) : `${b.name}|${b.date}`);
const LIST_FIELDS = ['id', 'name', 'date', 'type', 'upgrade', 'url'] as const;
const sameListed = (a: BuybackItem, b: BuybackItem) => LIST_FIELDS.every((f) => JSON.stringify(a[f] ?? null) === JSON.stringify(b[f] ?? null));

/**
 * Quick update of the saved buyback queue (`quickUpdate`): pledges just melted show up, ones bought back near the top
 * leave. Entries still there keep the contents and price already read from their own pages.
 */
export async function updateBuyback(
  saved: BuybackItem[],
  onProgress?: (p: { page: number; pages?: number; count: number }) => void,
  signal?: AbortSignal,
): Promise<BuybackUpdate> {
  let tokens: number | null = null;
  const parse = (doc: ParentNode) => {
    const t = parseBuybackTokens(doc);
    if (t != null) tokens = Math.max(tokens ?? 0, t);
    return parseBuybackPage(doc);
  };
  const old = new Map(saved.map((b) => [buybackListKey(b), b]));
  const { list, read: _r, ...u } = await quickUpdate('/account/buy-back-pledges', parse, saved, buybackListKey, sameListed, onProgress, signal);
  // Page 1 was read: its token notice (or the lack of one) is current.
  if (u.pages) saveTokens(tokens ?? 0);
  const items = list.map((b) => {
    const prev = old.get(buybackListKey(b));
    if (!prev || prev === b || !sameListed(b, prev)) return b;
    const { items: it, contained, price, listPrice, sku, detailAt } = prev;
    return { ...b, contained, ...(it ? { items: it } : {}), ...(price != null ? { price } : {}), ...(listPrice != null ? { listPrice } : {}), ...(sku != null ? { sku } : {}), ...(detailAt != null ? { detailAt } : {}) };
  });
  return { items, ...u };
}

/**
 * Fill in each buyback entry's contents + price from its own page (the list page only says "5 items"). One request
 * per entry that has a `url` and no `items` yet (or all of them with `force`), ~350 ms apart, 429 → wait and retry.
 * `onProgress` gets the whole list after every entry so it can be saved as it goes; a Stop keeps what was read.
 */
export async function loadBuybackDetails(
  list: BuybackItem[],
  onProgress: (p: { done: number; total: number; items: BuybackItem[] }) => void | Promise<void>,
  signal?: AbortSignal,
  force = false,
): Promise<BuybackItem[]> {
  const items = list.map((b) => ({ ...b }));
  const todo = items.filter((b) => b.url && (force || !b.items));
  let done = 0;
  for (const b of todo) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    let res: Response | null = null;
    for (let tries = 0; tries < 5; tries++) {
      res = await fetch(b.url!, { credentials: 'include', signal });
      if (res.status !== 429) break;
      await sleep(5000 * (tries + 1));
    }
    if (res?.ok) {
      assertLoggedIn(res);
      const d = parseBuybackDetail(new DOMParser().parseFromString(await res.text(), 'text/html'));
      if (d.items.length) {
        b.items = d.items;
        b.contained = d.items.map((i) => i.title).join(', ');
      }
      if (d.price != null) b.price = d.price;
      if (d.listPrice != null) b.listPrice = d.listPrice;
      if (d.sku != null) b.sku = d.sku;
      if (d.opportunities != null) saveTokens(d.opportunities);
      b.detailAt = Date.now();
    }
    done++;
    await onProgress({ done, total: todo.length, items: items.map((x) => ({ ...x })) });
    await sleep(350);
  }
  return items;
}

/** Store credit / UEC / REC from the first hangar page (cheap: one request). null when logged out / not shown. */
/** Highest page number in the pagination links (`?page=N`), or null when the page shows none. */
export function pageCount(doc: ParentNode): number | null {
  let max = 0;
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href*="page="]')) {
    const n = Number(/[?&]page=(\d+)/.exec(a.getAttribute('href') ?? '')?.[1]);
    if (n > max) max = n;
  }
  return max || null;
}

/** Account pages that may carry the credits box (the hangar list itself doesn't). */
export const CREDIT_PAGES = ['/account/billing', '/account/dashboard', '/account/settings', '/account/pledges'];

export async function fetchCredits(): Promise<{ credits: Credits | null; debug: string; path: string }> {
  const debug: string[] = [];
  for (const path of CREDIT_PAGES) {
    const res = await fetch(`${SPECTRUM_ORIGIN}${path}`, { credentials: 'include' });
    if (!res.ok) {
      debug.push(`${path}: HTTP ${res.status}`);
      continue;
    }
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const credits = parseCredits(doc);
    if (credits) return { credits, debug: '', path };
    debug.push(`${path}: ${creditsDebug(doc)}`);
  }
  return { credits: null, debug: debug.join(' ‖ '), path: '' };
}
