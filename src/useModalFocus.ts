import {useEffect, type RefObject} from 'react';

/** Trap keyboard focus without changing the active operating-system window. */
export function useModalFocus(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open || !ref.current) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href],[tabindex="0"]')).filter(x => !x.hidden);
    controls()[0]?.focus({preventScroll: true});
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); close();}
      if (event.key !== 'Tab') return;
      const list = controls(), first = list[0], last = list.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {event.preventDefault(); last?.focus();}
      else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {event.preventDefault(); first?.focus();}
    };
    dialog.addEventListener('keydown', key);
    return () => {dialog.removeEventListener('keydown', key); previous?.focus({preventScroll: true});};
  }, [open, ref, close]);
}
