// @vitest-environment happy-dom
// Screenshare mode: the CCU planner's Wizard "Pick the source and the target" hint must not print the saving vs MSRP
// when owned CCUs are in the chain — MSRP difference − (pay now + later) − saving gives the masked paid amount away.
import { afterEach, describe, expect, it } from 'vitest';
import { routeHint } from '@/components/CcuPanel.svelte';
import { MASK, setPrivacy } from '@/lib/privacy.svelte';

// 3 steps, $40 now, $10 later in 1 step; owned CCUs in the chain cost $17.77; saved $12.34 vs MSRP
const withOwned = { steps: 3, payNow: 4000, later: 1000, waits: 1, paid: 1777, savedReal: 1234 };

afterEach(() => setPrivacy(false));

describe('CcuPanel route hint in screenshare mode', () => {
  it('shows the saving with privacy off', () => {
    expect(routeHint(withOwned)).toBe('3 steps · pay $40 now · $10 later (1 step wait for a sale) · $12.34 under MSRP');
  });
  it('masks the saving with privacy on when owned CCUs are in the chain', () => {
    setPrivacy(true);
    const text = routeHint(withOwned);
    expect(text).not.toContain('12.34');
    expect(text).toContain(`$${MASK} under MSRP`);
    expect(text).toContain('pay $40 now'); // store prices stay readable
  });
  it('keeps the saving readable with privacy on when nothing owned is in the chain', () => {
    setPrivacy(true);
    expect(routeHint({ ...withOwned, paid: 0, waits: 0 })).toBe('3 steps · pay $40 now · $12.34 under MSRP');
  });
});
