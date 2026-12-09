import {useRef} from 'react';
import type React from 'react';

/**
 * One Enter submits, Hangul included. Browsers differ: Chrome sends the Enter
 * that finishes a syllable while composing and then (sometimes) a plain echo of
 * it; Safari sends only the plain one after compositionend. So an Enter during
 * composition is remembered and fires once the syllable is committed, and any
 * echo within a short moment is ignored.
 */
export function useImeEnter(submit: () => void, {allowShift = false} = {}) {
  const composing = useRef(false);
  const pending = useRef(false);
  const firedAt = useRef(0);
  // The latest submit, so a deferred Enter sees the committed text.
  const latest = useRef(submit);
  latest.current = submit;

  const fire = () => {
    pending.current = false;
    if (Date.now() - firedAt.current < 150) return;
    firedAt.current = Date.now();
    latest.current();
  };
  const isEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && (allowShift || !e.shiftKey) && !e.metaKey && !e.ctrlKey && !e.altKey;

  return {
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: () => {
      composing.current = false;
      if (pending.current) window.setTimeout(() => { if (pending.current) fire(); }, 0);
    },
    /** Returns true when the key was an Enter that this handled (submitted or deferred). */
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!isEnter(e)) return false;
      if (e.nativeEvent.isComposing || composing.current || e.keyCode === 229) { pending.current = true; return true; }
      e.preventDefault();
      if (!pending.current) fire();
      return true;
    },
  };
}
