import type { OrgCache } from './orgs';
import type { Catalog, PaintCatalog } from './store';
import type { FriendsData } from './api';
import type { Channel } from './types';

export type BgRequest =
  | { type: 'poll:now' }
  /** `windowId`: open the hub in that window (popup passes its own; content scripts are placed by the sender's tab). */
  | { type: 'hub:open'; tab?: HubTab; params?: Record<string, string>; windowId?: number }
  | { type: 'feed:seen'; keys?: string[] }
  | { type: 'feed:clear'; keys?: string[] }
  | { type: 'channels:list' }
  | { type: 'friends:get' }
  | { type: 'friends:remove'; ids: string[] }
  | { type: 'friends:request'; action: 'accept' | 'decline' | 'cancel'; ids: string[] }
  | { type: 'orgs:get'; nicknames: string[]; force?: boolean }
  | { type: 'intel:player'; handle: string; force?: boolean }
  | { type: 'intel:org'; sid: string; force?: boolean }
  | { type: 'intel:members'; sid: string; page: number; force?: boolean }
  | { type: 'catalog:get'; fresh?: boolean }
  | { type: 'paints:get'; fresh?: boolean }
  /** Play the party-mode ding now (settings preview). */
  | { type: 'sound:ding' }
  /** Issue Council content script: tracked issues that changed (Feed + notification). */
  | { type: 'ic:events'; events: import('./watch').FeedEvent[] }
  /** Settings → Issue Council switched or access granted: (un)register the Issue Council content script now. */
  | { type: 'ic:sync' }
  | { type: 'imp:sync' }
  | { type: 'lab:sync' }
  /** StarOrg Lab's content script: the ship list for *Load from RSI+* (refused while the setting is off). */
  | { type: 'lab:ships' };

/** Hub pages (`hub.html#<tab>`). One sidebar entry each; `ships` (→ fleet) and `notifications` (→ feed, store view) are legacy aliases. */
export type HubTab = 'feed' | 'watching' | 'issues' | 'intel' | 'friends' | 'mutes' | 'hangar' | 'melt' | 'fleet' | 'paints' | 'items' | 'buyback' | 'wallet' | 'store' | 'browse' | 'notifications' | 'ccu' | 'ccus' | 'paint-rebuy' | 'settings' | 'ships' | 'waves';

export interface BulkResult {
  done: string[];
  failed: { id: string; error: string }[];
}

export interface BgResponses {
  'poll:now': { events: number; error: string | null };
  'hub:open': { ok: true };
  'feed:seen': { ok: true };
  'feed:clear': { ok: true };
  'channels:list': Channel[];
  'friends:get': FriendsData;
  'friends:remove': BulkResult;
  'friends:request': BulkResult;
  'orgs:get': OrgCache;
  'intel:player': import('./intel').PlayerLookup;
  'intel:org': import('./intel').OrgLookup;
  'intel:members': import('./intel').IntelCache['members'][string];
  'catalog:get': Catalog;
  'paints:get': PaintCatalog;
  'sound:ding': { ok: true };
  'ic:events': { added: number };
  'ic:sync': { registered: boolean };
  'imp:sync': { registered: boolean };
  'lab:sync': { registered: boolean };
  'lab:ships': import('./lab-fleet').LabFleet;
}

type Envelope<T> = { ok: true; data: T } | { ok: false; error: string };

export async function bg<K extends BgRequest['type']>(msg: Extract<BgRequest, { type: K }>): Promise<BgResponses[K]> {
  const r = (await browser.runtime.sendMessage(msg)) as Envelope<BgResponses[K]> | undefined;
  if (!r) throw new Error('Background did not respond');
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

export function respond<T>(p: Promise<T>): Promise<Envelope<T>> {
  return p.then(
    (data) => ({ ok: true as const, data }),
    (e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }),
  );
}
