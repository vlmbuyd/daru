import React from 'react';

/**
 * 다루's character: a soft mint cloud with two little pill eyes, glazed like the
 * 3D objects on the 다루 tab (light from the top left, a soft shade underneath,
 * blush and a catchlight). No mouth, so it still reads at 20px and on the app icon.
 * `mood` moves the eyes; CSS adds the blink, the bob while thinking and the squash
 * while listening. `tint` recolors the whole character for later customization.
 */
export type Mood = 'idle' | 'thinking' | 'happy' | 'listening';

/** Light, body and shade colors of the glaze, plus the blush. */
export type MascotTint = {hi: string; mid: string; lo: string; cheek: string};
export const MASCOT_TINTS = {
  mint: {hi: '#dcfff3', mid: '#7fe0c4', lo: '#3c9d84', cheek: '#ff9fb4'},
  peach: {hi: '#fff1e4', mid: '#ffb98f', lo: '#c56f4b', cheek: '#ff8f9c'},
  sky: {hi: '#e8f3ff', mid: '#93c2ff', lo: '#4b74c4', cheek: '#ffa3c2'},
  lilac: {hi: '#f6edff', mid: '#c4a6f5', lo: '#7655b8', cheek: '#ff9fc4'},
} satisfies Record<string, MascotTint>;

/** The cloud as circles of one color; drawn together they make one puffy shape. */
export const MASCOT_LOBES: [number, number, number][] = [
  [32, 35, 18], [20, 26, 11], [32, 19.5, 12], [44, 26, 11], [49.5, 38, 10], [42, 48.5, 11], [22, 48.5, 11], [14.5, 38, 10], [32, 49.5, 12],
];

const EYES: Record<Mood, {dx: number; dy: number; h: number}> = {
  idle: {dx: 0, dy: 0, h: 8},
  happy: {dx: 0, dy: 1, h: 5},
  thinking: {dx: 2, dy: -2.5, h: 7},
  listening: {dx: 0, dy: 0, h: 9.5},
};

type Props = {size?: number; mood?: Mood; className?: string; tint?: MascotTint};

export function Mascot({size = 28, mood = 'idle', className = '', tint = MASCOT_TINTS.mint}: Props) {
  const id = React.useId().replace(/:/g, '');
  const e = EYES[mood];
  const lobes = MASCOT_LOBES.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />);
  const detailed = size >= 20;
  return (
    <svg className={`mascot is-${mood} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}b`} gradientUnits="userSpaceOnUse" cx="22" cy="17" r="50">
          <stop offset="0" stopColor={tint.hi} />
          <stop offset=".42" stopColor={tint.mid} />
          <stop offset="1" stopColor={tint.lo} />
        </radialGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".55" stopColor={tint.lo} stopOpacity="0" />
          <stop offset="1" stopColor={tint.lo} stopOpacity=".55" />
        </linearGradient>
        <clipPath id={`${id}c`}>{lobes}</clipPath>
      </defs>
      <g className="mascot-body">
        <g fill={`url(#${id}b)`}>{lobes}</g>
        {detailed && <g clipPath={`url(#${id}c)`}>
          {/* Shade under the belly and a glossy highlight up top give it volume. */}
          <rect x="0" y="10" width="64" height="54" fill={`url(#${id}s)`} />
          <ellipse cx="23" cy="17" rx="9" ry="5" fill="#fff" opacity=".5" transform="rotate(-24 23 17)" />
          <circle cx="40" cy="15.5" r="2" fill="#fff" opacity=".55" />
        </g>}
        {detailed && <g className="mascot-cheeks" fill={tint.cheek} opacity=".5">
          <ellipse cx="20.5" cy="39" rx="3.6" ry="2.2" />
          <ellipse cx="43.5" cy="39" rx="3.6" ry="2.2" />
        </g>}
        <g className="mascot-eyes" transform={`translate(${e.dx} ${e.dy})`}>
          <g transform="rotate(-6 32 31.5)">
            <rect className="mascot-eye" x="24" y={31.5 - e.h / 2} width="4.4" height={e.h} rx="2.2" fill="#14211d" />
            <rect className="mascot-eye" x="35.6" y={31.5 - e.h / 2} width="4.4" height={e.h} rx="2.2" fill="#14211d" />
            {detailed && e.h > 6 && <g fill="#fff" className="mascot-shine">
              <circle cx="27.2" cy={31.5 - e.h / 2 + 2.2} r="1" />
              <circle cx="38.8" cy={31.5 - e.h / 2 + 2.2} r="1" />
            </g>}
          </g>
        </g>
      </g>
    </svg>
  );
}
