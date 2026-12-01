// @vitest-environment happy-dom
// Regression: a patch-notes-style subject by an ordinary Spectrum user must not raise an ic-fixed Feed event
// (nor take the genuine event's dedup key); a staff-authored notes thread still does.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULTS } from '@/lib/settings';
import type { FeedEvent } from '@/lib/watch';

const ORIGIN = 'https://robertsspaceindustries.com';
const noop: any = new Proxy({}, { get: () => () => {} });

function thread(over: Record<string, unknown>) {
  return {
    id: '1', time_created: 1, time_modified: 1, channel_id: '777001', type: 'discussion', slug: 'x', subject: '',
    is_locked: false, is_pinned: false, is_sinked: false, is_erased: false, tracked_post_role_id: null, highlight_role_id: null,
    label: null, member: null, replies_count: 0, views_count: 0, latest_activity: null, ...over,
  } as any;
}
const issue = { code: 'STARC-424242', title: 'Elevator panel unresponsive', status: 'confirmed', contributions: 9, updatedAt: 1, rel: ['watched'] } as any;
const BODY = '<h2>Bug Fixes</h2><ul><li>STARC-424242 - Elevator panels respond again</li></ul>';
const SUBJECT = 'Star Citizen Alpha 4.11.0 LIVE Patch Notes';
const forged = thread({ slug: 'totally-real-notes', subject: SUBJECT, member: { id: '5', nickname: 'rando', displayname: 'rando', avatar: null, isGM: false } });
// A staff reply in a user's thread sets tracked_post_role_id: that alone is not provenance.
const devReplied = thread({ slug: 'dev-replied', subject: SUBJECT, tracked_post_role_id: '2', member: { id: '6', nickname: 'rando2', displayname: 'rando2', avatar: null, isGM: false } });
const genuine = thread({ slug: 'official-notes', channel_id: '190048', subject: 'Star Citizen Alpha 4.11.0 LIVE Release Notes', tracked_post_role_id: '2', member: { id: '9', nickname: 'CIG-Staff', displayname: 'CIG', avatar: null, isGM: true } });

const memberInfo = (nick: string) =>
  `<div class="forum-thread-member-info"><span class="displayname">${nick}</span><span class="nickname"><span class="nickname-separator">@</span>${nick}</span></div>`;

/** Opens `open`, with the first post on screen written by `author` (default: the thread's author). */
function visit(mod: any, spy: any, open: any, threads: any[], author: string | null = open.member?.nickname ?? null): FeedEvent[] {
  spy.mockClear();
  (window as any).happyDOM.setURL(`${ORIGIN}/spectrum/community/SC/forum/${open.channel_id}/thread/${open.slug}`);
  document.body.innerHTML = `<div class="forum-thread-item">${author ? memberInfo(author) : ''}<div class="content-blocks">${BODY}</div></div>`;
  return paint(mod, spy, threads);
}
function paint(mod: any, spy: any, threads: any[]): FeedEvent[] {
  mod.setDecorState({
    settings: { ...DEFAULTS, issueCouncil: true, icPatchNotify: true },
    read: {} as any, watches: { authors: [], keywords: [] } as any,
    threads: new Map(threads.map((t) => [t.slug, t])), listed: new Set(),
    ic: { [issue.code]: issue }, icMentions: {}, icLinks: {}, intelOf: () => null,
  });
  mod.decorate(noop);
  return spy.mock.calls.filter((c: any[]) => c[0]?.type === 'ic:events').flatMap((c: any[]) => c[0].events);
}

describe('patch notes provenance', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    fakeBrowser.reset();
  });

  it('a non-staff thread with a patch-notes subject sends no ic:events, but its lines are still marked', async () => {
    const spy = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ added: 1 } as any);
    const mod = await import('@/entrypoints/spectrum.content/decorate');
    expect(visit(mod, spy, forged, [forged])).toHaveLength(0);
    expect(document.querySelector('.sp-pn-line')).not.toBeNull();
    expect(visit(mod, spy, devReplied, [devReplied])).toHaveLength(0);
  });

  it('the genuine staff thread still notifies after a forged one was opened in the same lifetime', async () => {
    const spy = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ added: 1 } as any);
    const mod = await import('@/entrypoints/spectrum.content/decorate');
    expect(visit(mod, spy, forged, [forged, genuine])).toHaveLength(0);
    const g = visit(mod, spy, genuine, [forged, genuine]);
    expect(g).toHaveLength(1);
    expect(g[0]!.key).toBe('ic-fixed:STARC-424242:4.11.0 LIVE');
    expect(g[0]!.url).toContain('/thread/official-notes');
  });

  it('a staff thread whose first post on screen is by someone else sends no ic:events', async () => {
    const spy = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ added: 1 } as any);
    const mod = await import('@/entrypoints/spectrum.content/decorate');
    expect(visit(mod, spy, genuine, [genuine], 'rando')).toHaveLength(0);
    expect(visit(mod, spy, genuine, [genuine], null)).toHaveLength(0);
    expect(document.querySelector('.sp-pn-line')).not.toBeNull();
    // Same author, other case: still the thread author.
    expect(visit(mod, spy, genuine, [genuine], 'cig-staff')).toHaveLength(1);
  });

  it('fails closed when the thread has no member or no isGM', async () => {
    const spy = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ added: 1 } as any);
    const mod = await import('@/entrypoints/spectrum.content/decorate');
    const noMember = thread({ slug: 'no-member', subject: SUBJECT, member: null });
    expect(visit(mod, spy, noMember, [noMember], 'CIG-Staff')).toHaveLength(0);
    const noFlag = thread({ slug: 'no-flag', subject: SUBJECT, member: { id: '9', nickname: 'CIG-Staff', displayname: 'CIG', avatar: null } });
    expect(visit(mod, spy, noFlag, [noFlag])).toHaveLength(0);
  });

  it('repaints when the thread summary later turns out staff-authored', async () => {
    const spy = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ added: 1 } as any);
    const mod = await import('@/entrypoints/spectrum.content/decorate');
    const summary = { ...genuine, member: { ...genuine.member, isGM: undefined } };
    expect(visit(mod, spy, genuine, [summary])).toHaveLength(0);
    expect(paint(mod, spy, [summary])).toHaveLength(0); // settles: tags in place, same key from here on
    spy.mockClear();
    expect(paint(mod, spy, [genuine])).toHaveLength(1);
  });
});
