import type {Item} from './domain';
import type {Draft} from './commands';
import type {ChatEntry, Undo} from './chatStore';

/** Re-sending an edited request must not silently repeat an earlier write. */
export function previewChanges(before: Item[], next: Item[], undo: Undo): Draft[] {
  const byId = new Map(next.map(item => [item.id, item]));
  const originals = new Map(before.map(item => [item.id, item]));
  return [...undo.previous.map(item => item.id), ...undo.added].map(id => {
    const previous = originals.get(id), item = byId.get(id);
    return {key: id, item: item ?? previous!, before: previous, remove: !item, warnings: [], line: ''};
  });
}

export function appliedVersions(items: Item[], undo?: Undo) {
  if (!undo) return;
  const versions = new Map(items.map(item => [item.id, item.updatedAt]));
  return [...undo.previous.map(item => item.id), ...undo.added].map(id => ({id, updatedAt: versions.get(id)}));
}

export function canUndo(items: Item[], entry: ChatEntry) {
  if (!entry.undo || entry.undone) return false;
  const versions = new Map(items.map(item => [item.id, item.updatedAt]));
  return entry.applied
    ? entry.applied.every(x => versions.get(x.id) === x.updatedAt)
    : [...entry.undo.previous.map(item => item.id), ...entry.undo.added].every(id => {
      // Legacy history only carries a message timestamp, never overwrite later edits.
      const version = versions.get(id);
      return !!version && Date.parse(version) <= entry.at;
    });
}

export function staleReview(items: Item[], drafts: Draft[]) {
  const versions = new Map(items.map(item => [item.id, item.updatedAt]));
  return drafts.some(d => versions.get(d.item.id) !== d.before?.updatedAt);
}
