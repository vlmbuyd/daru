import type {Item} from '../domain';
export type Snapshot = {records: Item[]; profile: Record<string, unknown>; prefs: Record<string, unknown>; persona: Record<string, unknown>};
export const emptySnapshot = (): Snapshot => ({records: [], profile: {}, prefs: {}, persona: {}});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Merge against the last acknowledged snapshot, never against device clocks. */
export function mergeSnapshots(base: Snapshot, local: Snapshot, remote: Snapshot): {snapshot: Snapshot; conflicts: number} {
  let conflicts = 0;
  const records: Item[] = [], b = new Map(base.records.map(x => [x.id, x])), l = new Map(local.records.map(x => [x.id, x])), r = new Map(remote.records.map(x => [x.id, x]));
  for (const id of new Set([...b.keys(), ...l.keys(), ...r.keys()])) {
    const before = b.get(id), mine = l.get(id), theirs = r.get(id);
    if (same(mine, before)) { if (theirs) records.push(theirs); }
    else if (same(theirs, before) || same(mine, theirs)) { if (mine) records.push(mine); }
    else {
      conflicts++;
      // Delete/edit races preserve the edit. Two edits keep both versions for review.
      if (theirs) records.push(theirs);
      if (mine) records.push(theirs ? {...mine, id: crypto.randomUUID(), title: `${mine.title} (다른 기기의 수정본)`, source: '동기화 충돌 복구'} : mine);
    }
  }
  const fields = (key: 'profile' | 'prefs' | 'persona') => {
    const value: Record<string, unknown> = {};
    for (const field of new Set([...Object.keys(base[key]), ...Object.keys(local[key]), ...Object.keys(remote[key])])) {
      const before = base[key][field], mine = local[key][field], theirs = remote[key][field];
      if (same(mine, before)) { if (theirs !== undefined) value[field] = theirs; }
      else { if (!same(theirs, before) && !same(mine, theirs)) conflicts++; if (mine !== undefined) value[field] = mine; }
    }
    return value;
  };
  return {snapshot: {records, profile: fields('profile'), prefs: fields('prefs'), persona: fields('persona')}, conflicts};
}
