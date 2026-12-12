/** Pointer clicks do not leave button focus behind when a view changes. Keyboard focus stays. */
export function installPointerFocus(root: Document = document) {
  root.addEventListener('click', e => {
    if (!(e instanceof MouseEvent) || e.detail === 0 || !(e.target instanceof Element)) return;
    const button = e.target.closest<HTMLButtonElement>('button');
    if (!button) return;
    queueMicrotask(() => { if (root.activeElement === button) button.blur(); });
  });
}
