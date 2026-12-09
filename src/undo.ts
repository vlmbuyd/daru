import {useEffect, useRef} from 'react';
import type {Item} from './domain';

type Result = void | boolean | 'stale';
type Step = {
  revert: () => Result | Promise<Result>;
  saved?: Promise<boolean>;
  key?: string;
};

const steps: Step[] = [];
let queue = Promise.resolve();
let report: ((message: string, error: boolean) => void) | undefined;

function remove(step: Step) {
  const index = steps.indexOf(step);
  if (index >= 0) steps.splice(index, 1);
}

export function forgetUndo(key: string) {
  const step = steps.find(s => s.key === key);
  if (step) remove(step);
}

/** Register in gesture order. A quick undo waits for the corresponding save. */
export function rememberUndo(revert: Step['revert'], saved?: Promise<boolean>, key?: string) {
  const step = {revert, saved, key};
  steps.push(step);
  if (steps.length > 100) steps.shift();
  if (saved) void saved.then(ok => { if (!ok) remove(step); }, () => remove(step));
  return () => undo(step);
}

function undo(target?: Step) {
  queue = queue.then(async () => {
    const step = target ?? steps.at(-1);
    if (!step || !steps.includes(step)) return;
    if (step.saved && !await step.saved) return;
    if (!steps.includes(step)) return;
    const result = await step.revert();
    if (result === false) throw Error('write');
    remove(step);
    if (result === 'stale') report?.('다른 곳에서 변경한 항목이 있어 이 작업을 되돌릴 수 없어요.', true);
    else report?.('되돌렸어요.', false);
  }).catch(() => report?.('변경을 되돌리지 못했어요. 다시 시도해 주세요.', true));
  return queue;
}

/** Let the native editor undo text, including the last deletion in an empty field. */
function requestsUndo(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey)) return false;
  if (e.code !== 'KeyZ' && e.key.toLowerCase() !== 'z') return false;
  const el = e.target;
  if (!(el instanceof HTMLElement)) return true;
  if (el.closest('[contenteditable]:not([contenteditable=false]), [role=dialog], dialog, [data-undo-local]')) return false;
  if (el.matches('.agent-form textarea, .panel .capture textarea') && !(el as HTMLTextAreaElement).value) return true;
  return !el.matches('textarea, input:not([type=checkbox],[type=radio],[type=color],[type=button],[type=range])');
}

export function useUndoKeys(notify?: typeof report) {
  const callback = useRef(notify);
  callback.current = notify;
  useEffect(() => {
    report = (text, error) => callback.current?.(text, error);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!requestsUndo(event) || !steps.length) return;
      event.preventDefault();
      void undo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      steps.length = 0;
      report = undefined;
    };
  }, []);
}

/** Retain only touched rows. Edits to unrelated records in another window survive. */
export function reverseRecords(before: Item[], after: Item[]) {
  const initial = new Map(before.map(x => [x.id, x]));
  const expected = new Map(after.map(x => [x.id, x]));
  const changed = new Map<string, {before?: Item; after?: Item}>();
  const deleted: {index: number; item: Item}[] = [];
  before.forEach((item, index) => {
    const next = expected.get(item.id);
    if (next === item || (next && JSON.stringify(item) === JSON.stringify(next))) return;
    changed.set(item.id, {before: item, after: next});
    if (!next) deleted.push({index, item});
  });
  for (const item of after) if (!initial.has(item.id)) changed.set(item.id, {after: item});
  if (!changed.size) return;
  return (current: Item[]) => {
    const live = new Map(current.map(x => [x.id, x]));
    for (const [id, edit] of changed) {
      if (JSON.stringify(live.get(id)) !== JSON.stringify(edit.after)) return null;
    }
    const restored = current.filter(x => !changed.has(x.id) || changed.get(x.id)?.before)
      .map(x => changed.get(x.id)?.before ?? x);
    for (const {item, index} of deleted) restored.splice(index, 0, item);
    return restored;
  };
}
