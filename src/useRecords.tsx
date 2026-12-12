import React, {useCallback, useEffect, useRef, useState} from 'react';
import {validate, type Item} from './domain';
import {forgetUndo, rememberUndo, reverseRecords} from './undo';
import {syncOvernightEdits} from './series';
import {storage} from './storage';

export type SaveOptions = {
  undoKey?: string;
  onUndo?: () => void;
  reversing?: boolean;
  skipHistory?: boolean;
};

/** Only a successful read can authorize edits, including the first save of a planned routine. */
export function useRecords() {
  const [items, setItems] = useState<Item[]>([]);
  const ref = useRef(items);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const loaded = useRef(false);
  const generation = useRef(0);
  const replaceRecords = useCallback((list: Item[]) => {
    generation.current++;
    ref.current = list;
    setItems(list);
  }, []);
  const reload = useCallback(async () => {
    const request = ++generation.current;
    try {
      const list = await storage.read();
      if (request !== generation.current) return;
      replaceRecords(list);
      loaded.current = true;
      setState('ready');
    } catch {
      if (request !== generation.current) return;
      loaded.current = false;
      setState('failed');
    }
  }, [replaceRecords]);
  useEffect(() => {
    void reload();
    const changed = () => void reload();
    window.addEventListener('plop-records', changed);
    const off = window.daru?.onRecordsChanged(changed);
    return () => { generation.current++; off?.(); window.removeEventListener('plop-records', changed); };
  }, [reload]);

  const write = useCallback(async (next: Item[]) => {
    if (!loaded.current) return false;
    validate(next);
    const before = ref.current;
    replaceRecords(next);
    try {
      await storage.write(next);
      return true;
    } catch (error) {
      if (ref.current === next) {
        replaceRecords(before);
        await reload();
      }
      throw error;
    }
  }, [replaceRecords, reload]);

  function change(next: Item[], options: SaveOptions = {}) {
    if (!options.reversing) next = syncOvernightEdits(ref.current, next);
    const reverse = options.skipHistory || options.reversing ? undefined : reverseRecords(ref.current, next);
    const saved = write(next);
    if (options.reversing && options.undoKey) {
      const key = options.undoKey;
      void saved.then(ok => { if (ok) forgetUndo(key); }, () => {});
    }
    const undo = reverse && rememberUndo(async () => {
      const restored = reverse(ref.current);
      if (!restored) return 'stale';
      if (!await write(restored)) return false;
      options.onUndo?.();
    }, saved, options.undoKey);
    return {saved, undo};
  }

  const status = state === 'ready' ? null : (
    <div className="record-status" role={state === 'failed' ? 'alert' : 'status'}>
      {state === 'failed'
        ? <><p>일정을 불러오지 못했어요.</p><button className="primary small" type="button" onClick={reload}>다시 불러오기</button></>
        : <p>일정을 불러오고 있어요.</p>}
    </div>
  );
  return {items, ref, loaded, ready: state === 'ready', status, change, reload};
}
