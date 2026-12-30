// Writes the ship names StarOrg Lab has a stats page for to src/lib/data/lab-ships.json. RSI+ shows a Lab link only for
// names on this list (`lib/lab.ts`), so it never links a missing page, and makes no request to the Lab at run
// time. Candidates are every ship name RSI+ knows (catalog fixture, extra hulls, game file list,
// HangarXPLOR codes); each goes through
// the Lab's own `resolveShip`, from a local checkout of starorg-lab, so the list agrees with what the page opens.
// Re-run before a release, after scripts/dump-catalog.mjs. Prints the names the Lab writes differently, to look over.
//   node scripts/lab-ships.mjs <starorg-lab checkout>      (Node 24+: imports TypeScript)
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const lab = process.argv[2];
if (!lab) throw new Error('usage: node scripts/lab-ships.mjs <starorg-lab checkout>');
const here = (p) => new URL(p, import.meta.url);
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

const { resolveShip } = await import(pathToFileURL(resolve(lab, 'src/ship/model.ts')).href);
const { EXTRA_SHIPS } = await import(here('../src/lib/data/extra-ships.ts').href);
const { SHIP_CODES } = await import(here('../src/lib/data/ship-codes.ts').href);
const { build, ships } = json(resolve(lab, 'public/ship-names.json'));
const pages = ships.map(([id, name]) => ({ id, name }));

const names = new Map();
for (const n of [...json(here('../tests/fixtures/catalog.json')).map((s) => s.name), ...EXTRA_SHIPS.map((s) => s.name), ...json(here('../src/lib/data/game-ships.json')).ships.map((s) => s.name), ...SHIP_CODES.map((c) => c[1])]) {
  const name = n.replace(/\s+/g, ' ').trim();
  if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
}
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const found = [], missing = [];
for (const name of names.values()) {
  const hit = resolveShip(pages, name);
  if (!hit) missing.push(name);
  else {
    found.push(name);
    if (!plain(hit.name).endsWith(plain(name))) console.log(`  ${name} -> ${hit.name}`);
  }
}
if (found.length < 100) throw new Error(`only ${found.length} ships matched`);
found.sort((a, b) => a.localeCompare(b, 'en'));
writeFileSync(fileURLToPath(here('../src/lib/data/lab-ships.json')), '[\n' + found.map((n) => JSON.stringify(n)).join(',\n') + '\n]\n');
console.log(`no page: ${missing.join(', ')}\nwrote ${found.length} of ${names.size} names (Lab build ${build})`);
