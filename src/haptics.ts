import {hapticsEnabled} from './prefs';

/** Feedback is optional. A disconnected bridge must never turn a successful edit into an error. */
export function hapticStep() {
  if (typeof window === 'undefined' || !window.daru?.hapticStep || !hapticsEnabled()) return;
  try { void window.daru.hapticStep()?.catch(() => {}); } catch { /* window closing */ }
}
