import { storeLogItem, storeSnapshotItem } from './settings';
import { recordStore, releaseAll, type StoreChange, type StoreEntry, type StoreSnapshot } from './storelog';

let queue: Promise<unknown> = Promise.resolve();
/** Fold a fresh copy of one store source into the saved snapshot + log (one at a time, so two copies never race). */
export function saveStoreCopy(source: keyof StoreSnapshot, entries: StoreEntry[], now = Date.now()): Promise<StoreChange[]> {
  const run = queue.then(async () => {
    const r = recordStore(await storeSnapshotItem.getValue(), await storeLogItem.getValue(), source, entries, now);
    await storeSnapshotItem.setValue(r.snap);
    if (r.logged.length) await storeLogItem.setValue(r.log);
    return r.logged;
  });
  queue = run.catch(() => {});
  return run;
}

/**
 * End every hold now, from the copies already saved (no request to RSI): mark the holds as real, then fold each
 * source's saved copy in again so its removals are logged.
 */
export function releaseHolds(copies: Partial<Record<keyof StoreSnapshot, StoreEntry[]>>, now = Date.now()): Promise<StoreChange[]> {
  const run = queue.then(async () => {
    let snap = releaseAll(await storeSnapshotItem.getValue());
    let log = await storeLogItem.getValue();
    const logged: StoreChange[] = [];
    for (const [source, entries] of Object.entries(copies) as [keyof StoreSnapshot, StoreEntry[]][]) {
      const r = recordStore(snap, log, source, entries, now);
      snap = r.snap;
      log = r.log;
      logged.push(...r.logged);
    }
    await storeSnapshotItem.setValue(snap);
    if (logged.length) await storeLogItem.setValue(log);
    return logged;
  });
  queue = run.catch(() => {});
  return run;
}
