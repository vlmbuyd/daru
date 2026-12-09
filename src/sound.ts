/**
 * The "done" sound: a soft, clear glass bell. Two pure tones a major sixth apart
 * (G5 then E6) with a gentle attack, no metallic overtones, a warm low-pass and a
 * faint echo for air. Synthesized, so there is no audio file to ship, and quiet
 * enough to hear many times a day.
 */
let context: AudioContext | null = null;

type Ctx = typeof AudioContext;

export function playDone(enabled = true) {
  if (!enabled) return;
  const w = window as unknown as {AudioContext?: Ctx; webkitAudioContext?: Ctx};
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return;
  try {
    context ??= new Ctor();
    const ctx = context;
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + 0.02;

    const out = ctx.createGain();
    out.gain.value = 0.16;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 5200;
    tone.Q.value = 0.4;
    tone.connect(out).connect(ctx.destination);

    // A faint, short echo gives the bell some room without sounding like a toy chime.
    const echo = ctx.createDelay(0.5);
    echo.delayTime.value = 0.13;
    const echoGain = ctx.createGain();
    echoGain.gain.value = 0.16;
    tone.connect(echo).connect(echoGain).connect(out);

    const note = (freq: number, at: number, level: number, length: number) => {
      // Fundamental plus a whisper of the octave: round and glassy, not tinny.
      for (const [mult, amount] of [[1, 1], [2, 0.12]] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * mult, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(level * amount, at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + length * (mult === 1 ? 1 : 0.45));
        osc.connect(gain).connect(tone);
        osc.start(at);
        osc.stop(at + length + 0.05);
      }
    };
    note(783.99, t, 0.55, 0.5);          // G5, short lead-in
    note(1318.51, t + 0.075, 0.85, 1.1); // E6, the ring that stays
  } catch { /* sound is a nicety */ }
}
