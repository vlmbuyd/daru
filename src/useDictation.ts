import {workspaceStorage as localStorage} from './workspaceStorage';
import {useEffect, useRef, useState} from 'react';
import {createDictationDraft, selectionAfterChange} from './dictationDraft';

export type DictationState = 'off' | 'starting' | 'listening' | 'polishing' | 'paused';
export type DictationEvent =
  | {type: 'ready'}
  | {type: 'partial' | 'final' | 'polished'; text: string}
  | {type: 'level'; value: number}
  | {type: 'polishing'; by: string}
  | {type: 'error'; message: string}
  | {type: 'end'};
export type DictationPrefs = {polish: boolean};
const KEY = 'daru.dictation.v1';
export function loadDictationPrefs(): DictationPrefs {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return {polish: v.polish !== false}; } catch { return {polish: true}; }
}
export function saveDictationPrefs(p: DictationPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {}
}
type Options = {
  sessionKey?: string; getText: () => string;
  getSelection?: () => [number, number] | undefined;
  setText: (v: string, selection?: [number, number]) => void; onSend: (v: string) => void;
};
export function useDictation(options: Options) {
  const desktop = window.daru;
  const [available, setAvailable] = useState(false);
  const [state, setState] = useState<DictationState>('off');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [polisher, setPolisher] = useState<string>();
  const stateRef = useRef(state);
  const latest = useRef(options); latest.current = options;
  const draft = useRef(createDictationDraft());
  const sendOnEnd = useRef(false), pauseOnEnd = useRef(false), ignore = useRef(true);
  const composing = useRef(false), endedDuringCompose = useRef(false);
  const pending = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  function transition(next: DictationState) { stateRef.current = next; setState(next); }
  function apply(text: string) {
    const {getText, getSelection, setText} = latest.current;
    const before = draft.current.value();
    const selection = getText() === before ? getSelection?.() : undefined;
    const after = draft.current.update(text);
    setText(after, selection && selectionAfterChange(before, after, selection));
  }
  function finish() {
    transition(pauseOnEnd.current ? 'paused' : 'off');
    setLevel(0);
    if (sendOnEnd.current) {
      sendOnEnd.current = false;
      const text = draft.current.value();
      if (text.trim()) latest.current.onSend(text);
    }
  }
  useEffect(() => {
    let mounted = true;
    void desktop?.dictationStatus?.().then(s => { if (mounted) setAvailable(s.available); }).catch(() => {});
    return () => { mounted = false; };
  }, [desktop]);
  useEffect(() => {
    return desktop?.onDictation?.((e: DictationEvent) => {
      if (ignore.current) return;
      if (e.type === 'ready') transition('listening');
      if (e.type === 'level') setLevel(Math.max(0, Math.min(1, e.value)));
      if ((e.type === 'partial' || e.type === 'final' || e.type === 'polished') && e.text.trim()) {
        if (composing.current) pending.current = e.text;
        else apply(e.text);
      }
      if (e.type === 'polishing') { setPolisher(e.by); transition('polishing'); }
      if (e.type === 'error') { sendOnEnd.current = false; setError(e.message); }
      if (e.type === 'end') {
        if (composing.current) endedDuringCompose.current = true;
        else finish();
      }
    });
  }, [desktop]);
  useEffect(() => () => {
    generation.current++;
    ignore.current = true;
    if (stateRef.current !== 'off' && stateRef.current !== 'paused') void desktop?.cancelDictation?.();
    stateRef.current = 'off';
    setState('off');
  }, [options.sessionKey, desktop]);

  async function start() {
    if (!desktop?.startDictation || !['off', 'paused'].includes(stateRef.current)) return;
    const request = ++generation.current;
    setError(''); setPolisher(undefined);
    ignore.current = false; sendOnEnd.current = false; pauseOnEnd.current = false;
    endedDuringCompose.current = false; pending.current = undefined;
    draft.current = createDictationDraft(latest.current.getText());
    transition('starting');
    try {
      const result = await desktop.startDictation(loadDictationPrefs());
      if (request === generation.current && !result.ok && !ignore.current) { transition('off'); setError(result.message ?? '받아쓰기를 시작하지 못했어요.'); }
    } catch (e) { if (request === generation.current && !ignore.current) { transition('off'); setError((e as Error).message); } }
  }
  function edit(text: string) {
    if (stateRef.current !== 'off') draft.current.edit(text);
    latest.current.setText(text);
  }
  function stop(send = false, pause = false) {
    if (stateRef.current === 'off') return;
    sendOnEnd.current = send; pauseOnEnd.current = pause;
    if (stateRef.current === 'paused') { finish(); return; }
    void desktop?.stopDictation?.();
  }
  function cancel() {
    generation.current++;
    sendOnEnd.current = false; pauseOnEnd.current = false; ignore.current = true; pending.current = undefined;
    // Stopping with Escape keeps both speech and edits, so a correction is never lost.
    void desktop?.cancelDictation?.();
    transition('off'); setLevel(0);
  }
  return {
    available, state, level, error, polisher, edit,
    toggle: () => (['off', 'paused'].includes(stateRef.current) ? void start() : stop(false)),
    pause: () => stop(false, true), resume: start, stop, cancel,
    compositionStart: () => { composing.current = true; },
    compositionEnd: () => {
      composing.current = false;
      if (pending.current !== undefined) { apply(pending.current); pending.current = undefined; }
      if (endedDuringCompose.current) { endedDuringCompose.current = false; finish(); }
    },
  };
}
