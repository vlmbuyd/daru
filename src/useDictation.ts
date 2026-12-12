import {workspaceStorage as localStorage} from './workspaceStorage';
import {useEffect, useRef, useState} from 'react';

/**
 * Voice dictation for the chat. The Mac's own speech recognizer writes words as
 * you speak; when ChatGPT is connected, the recording is transcribed again by
 * ChatGPT when you stop and replaces the live text with a cleaner version.
 */
export type DictationState = 'off' | 'starting' | 'listening' | 'polishing';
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

type Options = {getText: () => string; setText: (v: string) => void; onSend: (v: string) => void};

export function useDictation({getText, setText, onSend}: Options) {
  const desktop = window.daru;
  const [available, setAvailable] = useState(false);
  const [state, setState] = useState<DictationState>('off');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [polisher, setPolisher] = useState<string>();
  const base = useRef('');
  // 'end' can arrive in the same render batch as the last transcription.
  const latestText = useRef('');
  const sendOnEnd = useRef(false);
  const ignore = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const latest = useRef({getText, setText, onSend});
  latest.current = {getText, setText, onSend};

  useEffect(() => {
    if (!desktop?.dictationStatus) return;
    void desktop.dictationStatus().then(s => setAvailable(s.available)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!desktop?.onDictation) return;
    return desktop.onDictation((e: DictationEvent) => {
      const {setText, onSend} = latest.current;
      if (e.type === 'ready') setState('listening');
      if (e.type === 'level') setLevel(Math.max(0, Math.min(1, e.value)));
      if ((e.type === 'partial' || e.type === 'final' || e.type === 'polished') && !ignore.current && e.text.trim()) {
        latestText.current = base.current + e.text;
        setText(latestText.current);
      }
      if (e.type === 'polishing') { setPolisher(e.by); setState('polishing'); }
      if (e.type === 'error') { sendOnEnd.current = false; setError(e.message); }
      if (e.type === 'end') {
        setState('off');
        setLevel(0);
        if (sendOnEnd.current) { sendOnEnd.current = false; const v = latestText.current; if (v.trim()) onSend(v); }
      }
    });
  }, []);

  async function start() {
    if (!desktop?.startDictation || stateRef.current !== 'off') return;
    setError('');
    ignore.current = false;
    const current = latest.current.getText();
    latestText.current = current;
    base.current = current && !/\s$/.test(current) ? current + ' ' : current;
    setState('starting');
    try {
      const result = await desktop.startDictation(loadDictationPrefs());
      if (!result.ok) { setState('off'); setError(result.message ?? '받아쓰기를 시작하지 못했어요.'); }
    } catch (e) {
      setState('off');
      setError((e as Error).message);
    }
  }

  function stop(send = false) {
    if (stateRef.current === 'off') return;
    sendOnEnd.current = send;
    void desktop?.stopDictation();
  }

  function cancel() {
    sendOnEnd.current = false;
    ignore.current = true;
    latest.current.setText(base.current.trimEnd());
    void desktop?.cancelDictation();
  }

  return {
    available, state, level, error, polisher,
    toggle: () => (stateRef.current === 'off' ? void start() : stop(false)),
    stop, cancel,
  };
}
