import React, {useCallback, useEffect, useRef, useState} from 'react';
import type {Item} from './domain';
import {storage} from './storage';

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
    const off = window.daru?.onRecordsChanged(() => void reload());
    return () => { generation.current++; off?.(); };
  }, [reload]);

  const status = state === 'ready' ? null : (
    <div className="record-status" role={state === 'failed' ? 'alert' : 'status'}>
      {state === 'failed'
        ? <><p>일정을 불러오지 못했어요.</p><button className="primary small" type="button" onClick={reload}>다시 불러오기</button></>
        : <p>일정을 불러오고 있어요.</p>}
    </div>
  );
  return {items, ref, loaded, ready: state === 'ready', status, replaceRecords, reload};
}
