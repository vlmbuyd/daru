/** Writes text to the clipboard: through the app in Electron, where the page itself may not. */
export async function copyText(text: string) {
  if (window.daru?.copyText) {
    if (!(await window.daru.copyText(text))) throw Error('복사하지 못했어요.');
    return;
  }
  await navigator.clipboard.writeText(text);
}
