/**
 * StarOrg Lab (opt-in: Settings → Integrations → StarOrg Lab). Registered at runtime by the background only while the
 * setting is on and lab.starorg.tools is granted (`registration: 'runtime'`). Draws nothing, reads nothing on the page
 * and says nothing by itself: it only answers *Load from RSI+* with ship names (`lib/lab-fleet.ts`), and only while a
 * click is active. Anything else gets no answer.
 */
import { isLabRequest, LAB_API, LAB_ORIGIN, type LabFleet } from '@/lib/lab-fleet';
import { bg } from '@/lib/messages';

export default defineContentScript({
  matches: ['https://lab.starorg.tools/*'],
  registration: 'runtime',
  main(ctx) {
    if (location.origin !== LAB_ORIGIN) return;
    ctx.addEventListener(window, 'message', async (e: MessageEvent) => {
      if (e.source !== window || e.origin !== LAB_ORIGIN || !isLabRequest(e.data) || navigator.userActivation?.isActive !== true) return;
      const { status, ships } = await bg({ type: 'lab:ships' }).catch((): LabFleet => ({ status: 'error', ships: [] }));
      window.postMessage({ from: 'rsi-plus', type: 'ships', v: LAB_API, status, ships }, LAB_ORIGIN);
    });
  },
});
