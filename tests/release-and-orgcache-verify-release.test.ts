// scripts/verify-release.sh must fail closed: an unattested, unlisted or mismatching zip, or a missing SHA256SUMS,
// ends non-zero for releases that ship them (0.6.1 on). Runs the real script against a stub `gh` — no network.
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

const SCRIPT = resolve(__dirname, '../scripts/verify-release.sh');
let dir: string;

// STUB_SUMS: good | none | mismatch | partial (edge zip left out) | malformed (edge line unparseable).
// STUB_ATT_RC: exit code of `attestation verify`. STUB_ATT_ERR: what it prints on stderr. STUB_ZIPS: dir of zips to serve.
const STUB = `#!/usr/bin/env bash
echo "$*" >> "$STUB_LOG"
case "$1 $2" in
  "release download")
    cp "$STUB_ZIPS"/*.zip .
    case "$*" in *SHA256SUMS*)
      case "$STUB_SUMS" in
        good) sha256sum *.zip > SHA256SUMS ;;
        partial) sha256sum *.zip | grep -v edge > SHA256SUMS ;;
        mismatch) sha256sum *.zip | grep -v edge > SHA256SUMS; printf '%064d  rsi-plus-%s-edge.zip\\n' 0 "$STUB_VER" >> SHA256SUMS ;;
        malformed) sha256sum *.zip | grep -v edge > SHA256SUMS; printf 'garbage  rsi-plus-%s-edge.zip\\n' "$STUB_VER" >> SHA256SUMS ;;
        none) exit 1 ;;
      esac ;;
    esac
    exit 0 ;;
  "attestation verify") [ -n "\${STUB_ATT_ERR:-}" ] && echo "$STUB_ATT_ERR" >&2; exit "$STUB_ATT_RC" ;;
esac
exit 2
`;

// Minimal stored (uncompressed) zip writer, enough for `unzip -p`.
function zip(files: Record<string, string>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const nm = Buffer.from(name);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    local.push(lh, nm, data);
    central.push(ch, nm);
    off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  const count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, end]);
}

// Release zips for `fileVer` whose manifest.json (package.json in the sources zip) says `innerVer`.
function zips(fileVer: string, innerVer = fileVer, sources = true): string {
  const d = mkdtempSync(join(dir, 'zips-'));
  for (const t of ['chrome', 'edge', 'brave', 'firefox']) {
    writeFileSync(join(d, `rsi-plus-${fileVer}-${t}.zip`), zip({ 'manifest.json': JSON.stringify({ name: 'RSI+', version: innerVer, t }) }));
  }
  if (sources) writeFileSync(join(d, `rsi-plus-${fileVer}-sources.zip`), zip({ 'package.json': JSON.stringify({ name: 'rsi-plus', version: innerVer }) }));
  return d;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'verify-release-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/gh'), STUB);
  chmodSync(join(dir, 'bin/gh'), 0o755);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
type Sums = 'good' | 'none' | 'mismatch' | 'partial' | 'malformed';
function run(version: string, sums: Sums, attRc: number, opts: { zipDir?: string; attErr?: string } = {}) {
  const log = join(dir, `gh-${n++}.log`);
  writeFileSync(log, '');
  const r = spawnSync('bash', [SCRIPT, version, '--no-rebuild'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      STUB_LOG: log,
      STUB_VER: version,
      STUB_SUMS: sums,
      STUB_ATT_RC: String(attRc),
      STUB_ATT_ERR: opts.attErr ?? '',
      STUB_ZIPS: opts.zipDir ?? zips(version),
    },
  });
  return { code: r.status, out: r.stdout + r.stderr, calls: readFileSync(log, 'utf8') };
}

describe('verify-release.sh', () => {
  it('passes a release with matching SHA256SUMS and valid attestations', () => {
    const r = run('9.9.9', 'good', 0);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('== done');
  });
  it('binds the attestation to release.yml on main of the repo', () => {
    const verify = run('9.9.9', 'good', 0).calls.split('\n').filter((l) => l.startsWith('attestation verify'));
    expect(verify).toHaveLength(5);
    for (const l of verify) {
      expect(l).toContain('-R voidput/rsi-plus');
      expect(l).toContain('--signer-workflow voidput/rsi-plus/.github/workflows/release.yml');
      expect(l).toContain('--source-ref refs/heads/main');
    }
  });
  it('fails when a zip has no valid attestation', () => {
    const r = run('9.9.9', 'good', 1);
    expect(r.code).not.toBe(0);
    expect(r.out).not.toContain('== done');
  });
  it('fails when SHA256SUMS is missing', () => {
    expect(run('9.9.9', 'none', 0).code).not.toBe(0);
  });
  it('fails on a checksum mismatch', () => {
    const r = run('9.9.9', 'mismatch', 0);
    expect(r.code).not.toBe(0);
    expect(r.out).not.toContain('== done');
  });
  it('fails when a downloaded zip is not listed in SHA256SUMS', () => {
    expect(run('9.9.9', 'partial', 0).code).not.toBe(0);
  });
  it('fails when a SHA256SUMS line is malformed (sha256sum -c alone only warns)', () => {
    const r = run('9.9.9', 'malformed', 0);
    expect(r.code, r.out).not.toBe(0);
    expect(r.out).not.toContain('== done');
  });
  it('fails when a zip is a genuine build of another version renamed (rollback)', () => {
    const r = run('9.9.9', 'good', 0, { zipDir: zips('9.9.9', '9.9.8') });
    expect(r.code, r.out).not.toBe(0);
    expect(r.out).toContain('9.9.8');
    expect(r.out).not.toContain('== done');
  });
  it('fails when only the sources zip carries another version', () => {
    const d = zips('9.9.9');
    writeFileSync(join(d, 'rsi-plus-9.9.9-sources.zip'), zip({ 'package.json': JSON.stringify({ version: '9.9.8' }) }));
    expect(run('9.9.9', 'good', 0, { zipDir: d }).code).not.toBe(0);
  });
  it('fails when a downloaded zip is not named for the requested version', () => {
    const d = zips('9.9.9');
    writeFileSync(join(d, 'rsi-plus-9.9.8-edge.zip'), zip({ 'manifest.json': JSON.stringify({ version: '9.9.8' }) }));
    expect(run('9.9.9', 'good', 0, { zipDir: d }).code).not.toBe(0);
  });
  it('prints gh output when attestation verification fails', () => {
    const r = run('9.9.9', 'good', 1, { attErr: 'unknown flag: --source-ref' });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('unknown flag: --source-ref');
  });
  it('compares versions numerically: 0.10.0 is not before 0.6.1', () => {
    expect(run('0.10.0', 'none', 1).code).not.toBe(0);
  });
  it('only warns for releases before 0.6.1, which shipped neither', () => {
    const r = run('0.6.0', 'none', 1);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('before 0.6.1');
  });
  it('still fails a pre-0.6.1 release whose SHA256SUMS does not match', () => {
    expect(run('0.6.0', 'mismatch', 1).code).not.toBe(0);
  });
});
