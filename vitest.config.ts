import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

// svelte(): compiles `.svelte.ts` rune modules (e.g. privacy.svelte.ts) that WxtVitest alone leaves untouched.
// resolve.conditions 'browser': `svelte` resolves to its client build, so component tests can mount() (the server build
// throws there). The extension only ever runs in a browser, so no test needs the server build.
export default defineConfig({ plugins: [svelte(), WxtVitest()], resolve: { conditions: ['browser'] } });
