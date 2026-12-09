import {useEffect, useLayoutEffect, useRef} from 'react';

/**
 * Two-finger horizontal swipes on a trackpad arrive as wheel events with deltaX.
 * With macOS natural scrolling, fingers moving right give deltaX < 0 (go back),
 * fingers moving left give deltaX > 0 (go forward).
 *
 * Timetable columns and month rows follow the fingers one to one, momentum
 * included, so the speed of the trackpad is the speed of the calendar. When the
 * fingers stop, they glide to the nearest day or week. Other
 * views lean with the fingers and turn as many pages as the swipe travelled.
 */
export const SWIPE_QUIET = 140;
/** A swipe this long always moves at least one step, so a light flick never springs back. */
export const SWIPE_MIN = 40;
/**
 * 월간 and 연간 turn one page per swipe: the page turns once the fingers travel this
 * far, and the rest of that swipe (trackpad momentum included) is spent, so a quick
 * flick never skips several months or years.
 */
export const PAGE_AT = 90;

/** Where a paged view settles: one page toward the fingers, or back where it was. */
export const pageTarget = (distance: number) => Math.abs(distance) >= SWIPE_MIN ? Math.sign(distance) : 0;

export type Gesture = {axis: 'none' | 'x' | 'y'; last: number};
export const idleGesture = (): Gesture => ({axis: 'none', last: -Infinity});

/** Locks one gesture to an axis from its first event; a pause starts a new gesture. */
export function lockAxis(g: Gesture, dx: number, dy: number, time: number) {
  if (time - g.last > SWIPE_QUIET) g.axis = 'none';
  g.last = time;
  if (g.axis === 'none' && (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5)) g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  return g.axis;
}

/**
 * Where a swipe settles, in units of `unit` px rounded to `stride` units. `from` is
 * where this gesture began; a swipe that would land back there but travelled at
 * least SWIPE_MIN goes one stride on, so a light flick never springs back.
 */
export function snapTarget(distance: number, unit: number, stride = 1, from = 0) {
  const n = Math.round(distance / unit / stride) * stride;
  const moved = distance - from * unit;
  if (n === from && Math.abs(moved) >= SWIPE_MIN) return from + Math.sign(moved) * stride;
  return n || 0; // never −0
}

/** Content leans toward the fingers with growing resistance, up to `limit` px. */
export const rubber = (distance: number, limit = 72) => Math.sign(distance) * limit * (1 - Math.exp(-Math.abs(distance) / (limit * 1.8)));

const reduceMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/** Something under the pointer that scrolls sideways on its own keeps the gesture. */
function scrollsSideways(target: EventTarget | null, stop: HTMLElement) {
  for (let el = target instanceof HTMLElement ? target : null; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(window.getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/** A soft page-turn for views that do not scroll continuously. */
export function slideIn(pane: HTMLElement | null, direction: number, distance = 28) {
  pane?.style.removeProperty('transform');
  if (!pane || typeof pane.animate !== 'function' || reduceMotion()) return;
  pane.animate(
    [{transform: `translateX(${direction * distance}px)`, opacity: 0.5}, {transform: 'translateX(0)', opacity: 1}],
    {duration: 320, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)'},
  );
}

type Options = {
  /** Month rows scroll vertically while horizontal swipes still page by month. */
  axis?: 'x' | 'y';
  /** Cancel pending momentum on navigation with a button or keyboard shortcut. */
  resetKey?: string;
  area: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  /** Timetable: columns follow the fingers. Otherwise the [data-swipe-pane] leans. */
  continuous: boolean;
  /** Pixels per day column (continuous) or per step (other views). */
  unit: () => number;
  /** Days per step when settling: 7 in 주간, else 1. */
  stride: number;
  /** Columns (or month rows) currently rendered beyond the anchor. */
  shift: number;
  onShift: (steps: number) => void;
  /** Settles the move: days (continuous) or steps (other views) from the anchor. */
  onCommit: (steps: number) => void;
  /**
   * The side hint, e.g. "3일 뒤". `target` is where the view would settle, in days
   * (continuous) or pages from the anchor; `direction` is the way the fingers go.
   */
  label?: (target: number, direction: number) => string;
};

export function useSwipe(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const api = useRef({apply: () => {}, animateBy: (_steps: number) => {}, target: (): number => 0});

  useEffect(() => {
    const gesture = idleGesture();
    const vertical = options.axis === 'y';
    let distance = 0;     // px travelled since the anchor, forward positive
    let requested = 0;    // days asked of the timetable so far
    let unit = 0;
    let aim = 0;          // days the current glide is heading to
    let origin = 0;       // where the current gesture began, in days
    let spent = false;    // a paged view already turned for this swipe
    let frame = 0, settle = 0;
    let root: HTMLElement | null = null;
    const pane = () => root?.querySelector<HTMLElement>('[data-swipe-pane]') ?? null;

    const position = (offset: number) => {
      if (!root) return;
      if (vertical) {
        root.querySelector<HTMLElement>('.m-grid')?.style.setProperty('--swipe-y', `${offset}px`);
      } else {
        for (const strip of root.querySelectorAll<HTMLElement>('.tl-strip')) strip.style.setProperty('--swipe-x', `${offset}px`);
      }
    };
    const apply = () => {
      const o = latest.current;
      if (!root?.isConnected) return;
      if (o.continuous) {
        // Set on the strips themselves (a non-inherited property), so only they restyle each frame.
        position(o.shift * unit - distance);
      }
      else {
        const p = pane();
        if (p && !reduceMotion()) p.style.transform = distance ? `translateX(${rubber(-distance)}px)` : '';
      }
    };
    const hint = (show: boolean) => {
      const o = latest.current;
      if (!root?.isConnected || !o.label) return;
      if (!show || !distance) {
        root.dataset.swipe = '';
        root.classList.remove('swipe-ready');
        return;
      }
      const direction = Math.sign(distance);
      const target = o.continuous ? snapTarget(distance, unit, o.stride, origin) : pageTarget(distance);
      const from = o.continuous ? origin : 0;
      const side = distance > 0 ? 'next' : 'prev';
      root.dataset.swipe = side;
      root.style.setProperty('--swipe', String(Math.min(1, Math.abs(distance) / SWIPE_MIN)));
      root.classList.toggle('swipe-ready', target !== from);
      const text = root.querySelector(`.swipe-${side} span`);
      if (text) text.textContent = o.label(target === from ? from + direction * (o.continuous ? o.stride : 1) : target, direction);
    };
    const follow = () => {
      const k = Math.round(distance / unit);
      if (latest.current.continuous && k !== requested) {
        requested = k;
        latest.current.onShift(k);
      }
      apply();
    };
    const stop = () => { window.cancelAnimationFrame(frame); frame = 0; };
    const done = (steps: number) => {
      distance = 0;
      requested = 0;
      hint(false);
      const o = latest.current;
      if (o.continuous) {
        // A reduced-motion flick may start and finish within the same React render.
        position(0);
        if (steps) o.onCommit(steps);
        else o.onShift(0);
      } else if (steps) {
        o.onCommit(steps);
        slideIn(pane(), Math.sign(steps));
      } else {
        const p = pane(), from = p?.style.transform;
        apply();
        if (p && from && typeof p.animate === 'function' && !reduceMotion())
          p.animate([{transform: from}, {transform: 'translateX(0)'}], {duration: 240, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)'});
      }
    };
    /** Glides the columns to `steps` days from the anchor, then settles there. */
    const glide = (steps: number) => {
      stop();
      aim = steps;
      const from = distance, to = steps * unit;
      const duration = reduceMotion() ? 0 : Math.min(460, 220 + Math.abs(to - from) * 0.22);
      const start = performance.now();
      const tick = () => {
        const t = duration ? Math.min(1, Math.max(0, (performance.now() - start) / duration)) : 1;
        distance = from + (to - from) * easeOut(t);
        follow();
        if (t < 1) frame = window.requestAnimationFrame(tick);
        else { frame = 0; done(steps); }
      };
      frame = window.requestAnimationFrame(tick);
    };
    const end = () => {
      const o = latest.current;
      if (o.continuous) glide(snapTarget(distance, unit, o.stride, origin));
      else done(spent ? 0 : pageTarget(distance));
      spent = false;
    };
    const measure = () => {
      root = latest.current.area.current;
      unit = Math.max(1, latest.current.unit());
    };

    const wheel = (e: WheelEvent) => {
      const area = latest.current.area.current;
      const target = e.target as Node | null;
      if (!area || !target || !area.contains(target)) return;
      // Pinch zoom (ctrl+wheel) and ⌘-scroll keep their own meaning.
      if (e.ctrlKey || e.metaKey || !latest.current.enabled) return;
      if ((target as HTMLElement).closest?.('dialog,[role="dialog"]')) return;
      const now = performance.now();
      const fresh = now - gesture.last > SWIPE_QUIET;
      if (!vertical && fresh && scrollsSideways(e.target, area)) return;
      const page = vertical ? area.clientHeight : area.clientWidth;
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page : 1;
      const dx = e.deltaX * scale, dy = e.deltaY * scale;
      if (lockAxis(gesture, dx, dy, now) !== (vertical ? 'y' : 'x')) return;
      e.preventDefault();
      if (!distance && !frame) measure();
      if (fresh) { origin = frame ? aim : Math.round(distance / unit); spent = false; }
      window.clearTimeout(settle);
      settle = window.setTimeout(end, SWIPE_QUIET);
      // The page already turned; the rest of this swipe is momentum.
      if (spent) return;
      stop(); // a new swipe catches the columns mid-glide
      distance += vertical ? dy : dx;
      if (!latest.current.continuous && Math.abs(distance) >= PAGE_AT) {
        spent = true;
        done(Math.sign(distance));
        return;
      }
      follow();
      hint(true);
    };

    api.current.apply = apply;
    // Days from the anchor where the timetable is heading (mid-glide) or resting.
    api.current.target = () => frame ? aim : unit ? Math.round(distance / unit) : 0;
    // Buttons and arrow keys glide the same way a swipe settles; pressing again mid-glide adds on.
    api.current.animateBy = (steps: number) => {
      window.clearTimeout(settle);
      if (!frame && !distance) measure();
      glide((frame ? aim : Math.round(distance / unit)) + steps);
    };
    document.addEventListener('wheel', wheel, {passive: false});
    return () => {
      document.removeEventListener('wheel', wheel);
      window.clearTimeout(settle);
      stop();
      if (root) {
        if (options.continuous) position(0);
        else pane()?.style.removeProperty('transform');
        hint(false);
      }
    };
  }, [options.axis, options.resetKey, options.continuous]);

  // Once React has drawn the new shift, place the strip so nothing jumps.
  useLayoutEffect(() => api.current.apply(), [options.shift, options.continuous]);

  return api.current;
}
