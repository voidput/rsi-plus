import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

/**
 * Version label for a local build of commits not released yet: `0.5.0-dev (local a31e2a6)` instead of the last
 * release's number, so a reloaded unpacked build shows it is newer. WXT derives the manifest `version` from it (0.5.0).
 * Untouched in CI (the Prerelease workflow sets `X.Y.Z-dev.N` itself; release builds keep `X.Y.Z`), for a
 * prerelease package.json version, and on a commit tagged with the package.json version.
 */
function localVersionName(): string | undefined {
  if (process.env.CI) return undefined;
  try {
    const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
    if (version.includes('-')) return undefined;
    const sh = (cmd: string) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const tags = sh('git tag --points-at HEAD').split('\n');
    if (tags.includes(`v${version}`)) return undefined;
    const next = sh('bash scripts/next-prerelease.sh').replace(/-dev.*$/, '');
    const dirty = sh('git status --porcelain --untracked-files=no') ? '+' : '';
    return `${next}-dev (local ${sh('git rev-parse --short HEAD')}${dirty})`;
  } catch {
    return undefined;
  }
}
const versionName = localVersionName();

export default defineConfig({
  srcDir: 'src',
  hooks: {
    // WXT adds a runtime-registered content script's matches to the *required* hosts. The Issue Council host must stay
    // optional (asked for in Settings): in host_permissions (MV3) / permissions (MV2) it would be an install-time grant
    // and an update would ask existing users for it. scripts/manifest-check.mjs fails the build if it comes back.
    'build:manifestGenerated': (_wxt, manifest) => {
      const runtime = ['https://issue-council.robertsspaceindustries.com/*', 'https://theimpound.com/*', 'https://lab.starorg.tools/*'];
      if (manifest.host_permissions) manifest.host_permissions = manifest.host_permissions.filter((h: string) => !runtime.includes(h));
      if (manifest.permissions) manifest.permissions = manifest.permissions.filter((p: string) => !runtime.includes(p));
    },
  },
  modules: ['@wxt-dev/module-svelte'],
  // Tailwind v4 (shadcn-svelte) — imported only by the hub / popup pages; content scripts stay vanilla so nothing
  // bleeds into RSI's own pages.
  // RSIPLUS_NOMINIFY=1: readable function names in Chrome profiles.
  vite: () => ({ plugins: [tailwindcss()], ...(process.env.RSIPLUS_NOMINIFY ? { build: { minify: false } } : {}) }),
  // Targets: chrome, edge, brave (same MV3 build as chrome, own file name), firefox. `wxt zip -b <target>`; CI builds all four.
  manifest: ({ browser, mode }) => {
    const firefox = browser === 'firefox';
    // StarOrg Tools (Settings → Integrations, opt-in): *optional* hosts, one per site the user can pick (production or
    // dev, lib/starorg.ts `STARORG_TARGETS`). Only the chosen site's host is asked for, when the user presses Connect,
    // and both are dropped on Disconnect, so a store install still talks to RSI alone. Firefox MV2 has no
    // `optional_host_permissions`: the hosts go into `optional_permissions` there.
    // Not pinned yet: `manifest.key` for the Chromium dev build (a stable dev extension id for the StarOrg redirect
    // allowlist). No key is in the repo; generate one (docs/architecture.md → StarOrg Tools) and add `key` here for
    // `mode === 'development'` only — the store assigns the production id.
    const starorgHosts = ['https://starorg.tools/*', 'https://dev.starorg.tools/*'];
    // Issue Council (Settings → Issue Council, opt-in): a subdomain the required RSI host doesn't cover. Asked for when
    // the user turns it on; the content script for it is registered at runtime (`scripting`) only while granted, so
    // nothing about it is in `content_scripts` and an update asks for nothing new.
    // The Impound (Settings → Integrations, opt-in): same pattern, for RSI prices and owned marks there.
    // StarOrg Lab (Settings → Integrations, opt-in): same pattern; its *Load from RSI+* gets the ship list on a click.
    const optionalHosts = [...starorgHosts, 'https://issue-council.robertsspaceindustries.com/*', 'https://theimpound.com/*', 'https://lab.starorg.tools/*'];
    return {
      // Name and summary come from `public/_locales/<lang>/messages.json` (extName, extDescription): a language is added
      // by adding a folder there, with no code change. English is the only one for now.
      name: '__MSG_extName__',
      default_locale: 'en',
      ...(versionName ? { version_name: versionName } : {}),
      description: '__MSG_extDescription__',
      // unlimitedStorage: big hangars/buybacks + read marks can pass storage.local's 10 MB default quota.
      // cookies: read the Rsi-Token cookie so the background can call Spectrum's API (X-Rsi-Token header) without a tab.
      // offscreen (Chromium): a service worker can't play audio; the party-mode ding plays in an offscreen document.
      // Firefox has no such permission — its MV2 background is a page and plays the ding itself (lib/sound.ts).
      // identity: `launchWebAuthFlow` for the optional StarOrg Tools sign-in (Discord through StarOrg, PKCE); it grants
      // no data access by itself and does nothing until the user presses Connect.
      // scripting: register the Issue Council content script at runtime once its optional host is granted (no install warning).
      permissions: ['storage', 'unlimitedStorage', 'alarms', 'notifications', 'cookies', 'identity', 'scripting', ...(firefox ? [] : ['offscreen'])],
      host_permissions: ['https://robertsspaceindustries.com/*'],
      ...(firefox ? { optional_permissions: optionalHosts } : { optional_host_permissions: optionalHosts }),
      // split (Chromium): incognito gets its own background (own cookie jar → its own RSI login, polling, party mode)
      // and its hub/popup open in incognito. Account data is namespaced per context in lib/settings.ts (storage is
      // shared). Spanning would be simpler, but Chrome refuses to show extension pages inside incognito windows in that
      // mode (the hub always lands in a normal window) and there is only one cookie jar. Dev (`wxt`) is split too: its
      // hot reload registers content scripts from both backgrounds and the loser throws "Duplicate script ID" —
      // harmless (registration is extension-wide), swallowed in background.ts.
      // Firefox installs `split` as `not_allowed` (private windows invisible), so the key is left out there: spanning,
      // one login shared with private windows, like the dev build.
      ...(firefox ? {} : { incognito: 'split' as const }),
      ...(firefox
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'rsi-plus@nylegarcia.github.io',
                // 128: `world: "MAIN"` content scripts in the manifest (spectrum-hook).
                strict_min_version: '128.0',
                // AMO requires a data-collection declaration for new submissions. Nothing is required (RSI+ works with
                // no data leaving the browser); the optional StarOrg Tools sync sends the RSI handle (personally
                // identifying) and the ship list read from RSI's hangar pages (website content), asked for on Connect
                // together with the host (PRIVACY.md). Pledge values are never sent, so no financial category.
                data_collection_permissions: { required: ['none'], optional: ['personallyIdentifyingInfo', 'websiteContent'] },
              },
            },
          }
        : {}),
    };
  },
  // Firefox's sources zip (for AMO review) needs the code, not the store kit, docs or screenshots.
  zip: { excludeSources: ['store/**', 'docs/**', 'public/undo/**', '*.zip', '.claude/**'] },
});
