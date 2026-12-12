import {isAnnual, isDue, validDate, type Item} from './domain';
import {isDaily, routineIcon} from './daily';

export type ListDrop = {date: string; beforeId?: string};
export const canArrange = (x: Item) => !x.google?.readOnly && !x.routine && !isDaily(x) && !routineIcon(x) && !isAnnual(x);
export const compareListItems = (a: Item, b: Item) =>
  (a.listOrder ?? Number.MAX_SAFE_INTEGER) - (b.listOrder ?? Number.MAX_SAFE_INTEGER)
  || Number(b.priority === '높음') - Number(a.priority === '높음')
  || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

/** One shared-record transaction, so ordering, redating and undo stay together. */
export function arrangeList(items: Item[], id: string, target: ListDrop): Item[] {
  const item = items.find(x => x.id === id);
  if (!item || !canArrange(item)) throw Error('이 일정은 여기서 옮길 수 없어요.');
  if (target.date && !validDate(target.date)) throw Error('옮길 날짜를 확인해 주세요.');
  if (!target.date) {
    if (isDue(item) || item.kind === 'event' || item.studyLog || item.continuationOf || item.done)
      throw Error('기한과 기록이 있는 일은 날짜를 유지해 주세요.');
    if (!item.date && !item.time) return items;
    return items.map(x => x.id === id ? {...x, date: '', time: '', listOrder: undefined, updatedAt: new Date().toISOString()} : x);
  }
  const peers = items.filter(x => x.id !== id && x.date === target.date && x.done === item.done && canArrange(x)).sort(compareListItems);
  const index = target.beforeId ? peers.findIndex(x => x.id === target.beforeId) : -1;
  peers.splice(index < 0 ? peers.length : index, 0, item);
  const ranks = new Map(peers.map((x, i) => [x.id, i]));
  const stamp = new Date().toISOString();
  const next = items.map(x => {
    if (!ranks.has(x.id)) return x;
    const date = x.id === id ? target.date : x.date;
    const kind = x.id === id && x.kind === 'note' ? 'task' : x.kind;
    const listOrder = ranks.get(x.id)!;
    return date === x.date && kind === x.kind && listOrder === x.listOrder ? x : {...x, date, kind, listOrder, updatedAt: stamp};
  });
  return next.every((x, i) => x === items[i]) ? items : next;
}
