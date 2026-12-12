/**
 * A small celebration when something is ticked off: the circle pops, a ring
 * ripples out and the card glows for a moment. Done through one listener so every
 * checkbox (timetable, month, panel, brief) gets it, but never on page load.
 */
export function installCheckPop(root: Document = document) {
  root.addEventListener('change', e => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement) || box.type !== 'checkbox' || !box.checked) return;
    if (!box.closest('.list-task, .today-cards li, .chat-task-tray li[data-item-id], .ev, .task, .m-entry, .tl-lane-card, .brief-card li, .today-row, .agenda-item')) return;
    const card = box.closest<HTMLElement>('.list-task, .today-cards li, .chat-task-tray li[data-item-id], .ev, .task, .m-entry, .tl-lane-card, .brief-card li, .today-row, .agenda-item');
    for (const el of [box, card]) {
      if (!el) continue;
      el.classList.remove('just-checked');
      void el.offsetWidth; // restart the animation
      el.classList.add('just-checked');
      window.setTimeout(() => el.classList.remove('just-checked'), 900);
    }
  }, true);
}
