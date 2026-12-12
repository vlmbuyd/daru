type Token = {text: string; id: number};
type Piece = {text: string; id?: number};
const words = (text: string) => text.match(/[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu) ?? [];

/** Align recognizer revisions, preserving the identity of unchanged words. */
function matching(before: Token[], after: string[]): [number, number][] {
  let head = 0, tail = 0;
  while (head < before.length && head < after.length && before[head].text === after[head]) head++;
  while (tail < before.length - head && tail < after.length - head && before.at(-tail - 1)!.text === after.at(-tail - 1)) tail++;
  const pairs: [number, number][] = Array.from({length: head}, (_, i) => [i, i]);
  const n = before.length - head - tail, m = after.length - head - tail;
  // Bound work for unusually long recordings; the unaligned middle stays protected after editing.
  if (n * m <= 400_000) {
    const rows = Array.from({length: n + 1}, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      rows[i][j] = before[head + i].text === after[head + j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (before[head + i].text === after[head + j]) { pairs.push([head + i++, head + j++]); }
      else if (rows[i + 1][j] >= rows[i][j + 1]) i++;
      else j++;
    }
  }
  for (let i = tail; i > 0; i--) pairs.push([before.length - i, after.length - i]);
  return pairs;
}

/** User edits own their words. Live recognition and polishing may only replace untouched speech. */
export function createDictationDraft(base = '') {
  let serial = 0;
  let voice: Token[] = [];
  let pieces: Piece[] = base ? [{text: base}] : [];
  let started = false;
  const value = () => pieces.map(x => x.text).join('');
  function edit(text: string) {
    const old = value();
    let start = 0, end = 0;
    while (start < old.length && start < text.length && old[start] === text[start]) start++;
    while (end < old.length - start && end < text.length - start && old.at(-end - 1) === text.at(-end - 1)) end++;
    if (start === old.length && start === text.length) return;
    const finish = old.length - end;
    const inserted = text.slice(start, text.length - end);
    const left: Piece[] = [], right: Piece[] = [];
    let offset = 0;
    for (const p of pieces) {
      const next = offset + p.text.length;
      if (next <= start) left.push(next === start && /[\p{L}\p{N}]$/u.test(p.text) && /^[\p{L}\p{N}]/u.test(inserted) ? {text: p.text} : p);
      else if (offset >= finish) right.push(offset === finish && /^[\p{L}\p{N}]/u.test(p.text) && /[\p{L}\p{N}]$/u.test(inserted) ? {text: p.text} : p);
      else {
        if (offset < start) left.push({text: p.text.slice(0, start - offset)});
        if (next > finish) right.push({text: p.text.slice(finish - offset)});
      }
      offset = next;
    }
    pieces = [...left, {text: inserted}, ...right].filter(x => x.text);
  }
  function update(text: string) {
    if (!text.trim()) return value();
    if (!started) {
      if (value() && !/\s$/.test(value())) pieces.push({text: ' ', id: ++serial});
      started = true;
    }
    const next = words(text), pairs = matching(voice, next);
    const tokens = next.map(text => ({text, id: ++serial}));
    for (const [i, j] of pairs) tokens[j].id = voice[i].id;
    let a = 0, b = 0;
    for (const [i, j] of [...pairs, [voice.length, next.length]]) {
      if (a !== i || b !== j) {
        const ids = new Set(voice.slice(a, i).map(x => x.id));
        const indices = pieces.flatMap((p, k) => p.id !== undefined && ids.has(p.id) ? [k] : []);
        if (indices.length === ids.size) {
          const following = new Set(voice.slice(i).map(x => x.id));
          const target = indices[0] ?? pieces.findIndex(p => p.id !== undefined && following.has(p.id));
          const at = target < 0 ? pieces.length : target;
          pieces.splice(at, 0, ...tokens.slice(b, j));
          pieces = pieces.filter(p => p.id === undefined || !ids.has(p.id));
        } else {
          // A manual edit overlaps this correction. Preserve the whole edited phrase.
          pieces = pieces.map(p => p.id !== undefined && ids.has(p.id) ? {text: p.text} : p);
        }
      }
      a = i + 1; b = j + 1;
    }
    voice = tokens;
    return value();
  }
  return {value, edit, update, cancel: () => { pieces = pieces.filter(p => p.id === undefined); return value(); }};
}

export function selectionAfterChange(before: string, after: string, selection: [number, number]): [number, number] {
  let head = 0, tail = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  while (tail < before.length - head && tail < after.length - head && before.at(-tail - 1) === after.at(-tail - 1)) tail++;
  return selection.map(n => n <= head ? n : n >= before.length - tail ? n + after.length - before.length : Math.min(n, after.length - tail)) as [number, number];
}
