import {validate, type Item} from './domain';
import {byTime, classify} from './rules';

export type ImportRow = {
  remote: Item;
  local?: Item;
  action: 'add' | 'link' | 'replace' | 'refresh' | 'unchanged' | 'ambiguous';
};

const signature = (x: Item) => JSON.stringify([x.title.trim(), x.date, x.time, x.time ? x.duration : 0]);
const sourceKey = (x: Item) => JSON.stringify([x.google!.account, x.google!.id]);
const splitDay = (x: Item) => /^google-[a-f0-9]{64}-\d{4}-\d{2}-\d{2}$/.test(x.id);

function groupBy(items: Item[], key: (item: Item) => string) {
  const map = new Map<string, Item[]>();
  for (const item of items) {
    const k = key(item);
    const row = map.get(k) ?? [];
    row.push(item);
    map.set(k, row);
  }
  return map;
}

/** Compare a single snapshot. A missing Google event never deletes a local record. */
export function previewGoogle(items: Item[], remote: Item[]): ImportRow[] {
  validate(remote);
  if (remote.some(x => !x.google)) throw Error('Google에서 일정 정보를 확인하지 못했어요.');
  const byId = new Map(items.map(x => [x.id, x]));
  const linked = groupBy(items.filter(x => x.google), sourceKey);
  const unlinked = groupBy(items.filter(x => !x.google && x.kind !== 'note' && !x.routine), signature);
  const copies = groupBy(remote, signature);
  return [...remote].sort(byTime).map(row => {
    const known = linked.get(sourceKey(row)) ?? [];
    const sameId = byId.get(row.id);
    const result = (action: ImportRow['action'], local?: Item): ImportRow => ({remote: row, local, action});
    // A multi-day event has one ID in Google but one record per day in Daru.
    // If a single-day event became a multi-day one, do not guess which day to replace.
    if (sameId && !known.includes(sameId)) return result('ambiguous');
    if (known.some(x => splitDay(x) !== splitDay(row))) return result('ambiguous');
    if (!splitDay(row) && known.length > 1) return result('ambiguous');
    const local = splitDay(row) ? sameId : known[0];
    if (local) {
      if (signature(local) !== signature(row)) return result('replace', local);
      return result(local.google?.etag !== row.google?.etag ? 'refresh' : 'unchanged', local);
    }
    const matches = unlinked.get(signature(row)) ?? [];
    if (matches.length === 0) return result('add');
    if (matches.length === 1 && copies.get(signature(row))?.length === 1) return result('link', matches[0]);
    return result('ambiguous');
  });
}

export function mergeGoogle(items: Item[], rows: ImportRow[]): Item[] {
  const stamp = new Date().toISOString();
  const changes = new Map<string, Item>();
  const added: Item[] = [];
  const byId = new Map(items.map(x => [x.id, x]));
  for (const {remote, local, action} of rows) {
    if (action === 'unchanged' || action === 'ambiguous') continue;
    if (!local) {
      added.push({...remote, category: classify(remote.title, items), updatedAt: stamp});
      continue;
    }
    if (byId.get(local.id) !== local || changes.has(local.id))
      throw Error('다루에서 일정이 바뀌었어요. 다시 불러와 주세요.');
    // Only Google-owned fields are refreshed. Preserve completion, notes, category, color and visibility.
    changes.set(local.id, {
      ...local, title: remote.title, date: remote.date, time: remote.time, google: remote.google,
      duration: remote.time ? remote.duration : local.duration, updatedAt: stamp,
    });
  }
  const next = [...items.map(x => changes.get(x.id) ?? x), ...added];
  validate(next);
  return next;
}
