// Org cache keys are other players' handles: `constructor` / `__proto__` must not resolve to Object.prototype members
// (that crashed the Friends panel — groupByOrg got `undefined` for a friend's orgs).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { groupByOrg, mergeOrgCache, orgEntry, ownEntry, type Org, type OrgCache } from '@/lib/orgs';

const org = (sid: string): Org => ({ sid, name: sid, rank: null, main: true, members: null, redacted: false });
// What the storage layer hands back: a plain JSON-parsed object, prototype and all.
const parsed = (o: object): OrgCache => JSON.parse(JSON.stringify(o));

describe('orgEntry', () => {
  const cache = parsed({ alice: { at: 1, orgs: [org('AAA')] } });

  it('finds an own entry, case-insensitively', () => {
    expect(orgEntry(cache, 'Alice')?.orgs[0]?.sid).toBe('AAA');
  });
  it.each(['Constructor', 'constructor', '__proto__', '__PROTO__', 'toString', 'hasOwnProperty', 'valueOf', '__defineGetter__'])(
    'does not resolve %s to an inherited member',
    (nick) => {
      expect(orgEntry(cache, nick)).toBeUndefined();
    },
  );
  it('still finds an own entry stored under a prototype member name', () => {
    const c = parsed({ constructor: { at: 2, orgs: [org('CCC')] } });
    expect(orgEntry(c, 'Constructor')?.orgs[0]?.sid).toBe('CCC');
    const p = JSON.parse('{"__proto__": {"at": 3, "orgs": []}}') as OrgCache;
    expect(orgEntry(p, '__proto__')?.at).toBe(3);
  });
  it('lets groupByOrg take a friend list with those handles', () => {
    const friends = ['alice', 'Constructor', '__proto__'];
    const orgsOf = (n: string) => {
      const c = orgEntry(cache, n);
      return c && !c.error ? c.orgs : [];
    };
    const g = groupByOrg(friends, orgsOf);
    expect(g.map((x) => [x.sid, x.items])).toEqual([
      ['AAA', ['alice']],
      ['', ['Constructor', '__proto__']],
    ]);
  });
});

describe('ownEntry', () => {
  it('ignores inherited members and keeps own ones', () => {
    const rec: Record<string, number> = { a: 1 };
    expect(ownEntry(rec, 'a')).toBe(1);
    expect(ownEntry(rec, 'constructor')).toBeUndefined();
    expect(ownEntry(rec, '__proto__')).toBeUndefined();
  });
});

// background orgs() collects fresh entries in a null-prototype object and merges them over the stored cache.
describe('mergeOrgCache', () => {
  it('persists a `__proto__` handle as an own key through the storage round trip', () => {
    const fetched: OrgCache = Object.create(null);
    fetched['__proto__'] = { at: 5, orgs: [org('PPP')] };
    fetched['constructor'] = { at: 6, orgs: [] };
    const merged = mergeOrgCache(parsed({ alice: { at: 1, orgs: [org('AAA')] } }), fetched);
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(Object.keys(merged).sort()).toEqual(['__proto__', 'alice', 'constructor']);
    const back = JSON.parse(JSON.stringify(merged)) as OrgCache;
    expect(orgEntry(back, '__proto__')?.orgs[0]?.sid).toBe('PPP');
    expect(orgEntry(back, 'constructor')?.at).toBe(6);
    expect(orgEntry(back, 'alice')?.at).toBe(1);
  });
  it('keeps an own `__proto__` entry already stored, and lets fresh entries win', () => {
    const stored = JSON.parse('{"__proto__": {"at": 3, "orgs": []}, "bob": {"at": 1, "orgs": []}}') as OrgCache;
    const fetched: OrgCache = Object.create(null);
    fetched['bob'] = { at: 9, orgs: [] };
    const merged = mergeOrgCache(stored, fetched);
    expect(orgEntry(merged, '__proto__')?.at).toBe(3);
    expect(orgEntry(merged, 'bob')?.at).toBe(9);
  });
});

// Every reader of the org cache goes through orgEntry: a bare `orgCache[...]` / `cache[key]` would bring the bug back.
describe('org cache call sites', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
  it.each(['src/components/FriendsPanel.svelte', 'src/entrypoints/spectrum.content/index.ts'])('%s has no bracket lookups on orgCache', (p) => {
    expect(src(p)).not.toMatch(/orgCache\[/);
  });
  it('IntelPanel reads the citizen cache with an own-property check', () => {
    expect(src('src/components/IntelPanel.svelte')).not.toMatch(/citizens\[/);
  });
  it('background orgs() merges through mergeOrgCache', () => {
    expect(src('src/entrypoints/background.ts')).toMatch(/mergeOrgCache\(await orgCacheItem\.getValue\(\), fetched\)/);
  });
  it('background orgs() / intelPlayer() read their caches with own-property checks', () => {
    const bg = src('src/entrypoints/background.ts');
    expect(bg).not.toMatch(/const hit = cache\[key\]/);
    expect(bg).not.toMatch(/cache\.citizens\[key\]/);
  });
});
