/**
 * A short, bright two-note chime for finishing something. Synthesized, so there is
 * no audio file to ship; quiet enough to repeat many times a day.
 */
let context: AudioContext | null = null;

export function playDone(enabled = true) {
  if (!enabled) return;
  const Ctx = (window as unknown as {AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext}).AudioContext
    ?? (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctx) return;
  try {
    context ??= new Ctx();
    const ctx = context;
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + 0.01;
    const master = ctx.createGain();
    master.gain.value = 0.18;
    master.connect(ctx.destination);
    // E6 then B6: a rising fifth reads as "done". Each note gets a soft octave and a glassy partial.
    for (const [freq, delay] of [[1318.51, 0], [1975.53, 0.085]] as const) {
      for (const [mult, level, type] of [[1, 1, 'sine'], [2, 0.16, 'sine'], [3.98, 0.05, 'triangle']] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq * mult;
        const at = t + delay;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(level, at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + (mult === 1 ? 0.62 : 0.3));
        osc.connect(gain).connect(master);
        osc.start(at);
        osc.stop(at + 0.7);
      }
    }
  } catch { /* sound is a nicety */ }
}
