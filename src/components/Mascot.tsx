import {usePersona} from '../persona';
import React from 'react';

/**
 * 플롭's character: a soft mint cloud with two little pill eyes. Flat and simple,
 * no mouth, so it reads at 20px as well as on the app icon. `mood` moves the
 * eyes; CSS adds the blink, the glance around while thinking and the squash
 * while listening. `tint` swaps the two body colors for later customization.
 */
export type Mood = 'idle' | 'thinking' | 'happy' | 'listening';

/** Top and bottom of the body gradient. */
export type MascotTint = {top: string; bottom: string};
export const MASCOT_TINTS = {
  mint: {top: '#7fe0c4', bottom: '#4fb79b'},
  peach: {top: '#ffc29e', bottom: '#e89470'},
  sky: {top: '#9cc8ff', bottom: '#6b9be6'},
  lilac: {top: '#cdb2f7', bottom: '#a184dc'},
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

type Props = {size?: number; mood?: Mood; className?: string; tint?: MascotTint; accessory?: 'none'|'sprout'|'star'};

export function Mascot({size = 28, mood = 'idle', className = '', tint: chosenTint, accessory: chosenAccessory}: Props) {
  const persona = usePersona();
  const tint = chosenTint || MASCOT_TINTS[persona.tint];
  const accessory = chosenAccessory || persona.accessory;
  const id = React.useId().replace(/:/g, '');
  const e = EYES[mood];
  return (
    <svg className={`mascot is-${mood} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="20" y1="8" x2="40" y2="60">
          <stop offset="0" stopColor={tint.top} />
          <stop offset="1" stopColor={tint.bottom} />
        </linearGradient>
      </defs>
      <g className="mascot-body">
        <g fill={`url(#${id}b)`}>
          {MASCOT_LOBES.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />)}
        </g>
        <g className="mascot-eyes" fill="#14211d" transform={`translate(${e.dx} ${e.dy})`}>
          <g className="mascot-gaze">
            <rect className="mascot-eye" x="24" y={31.5 - e.h / 2} width="4.4" height={e.h} rx="2.2" transform="rotate(-6 26.2 31.5)" />
            <rect className="mascot-eye" x="35.6" y={31.5 - e.h / 2} width="4.4" height={e.h} rx="2.2" transform="rotate(-6 37.8 31.5)" />
          </g>
        </g>
        {accessory === 'sprout' && <g fill="#254b3c"><path d="M32 12 Q22 13 25 4 Q34 4 32 12 M32 12 Q42 12 41 3 Q32 3 32 12"/><path d="M32 10v8" stroke="#254b3c" strokeWidth="2"/></g>}
        {accessory === 'star' && <path d="m46 12 2.1 4.2 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7Z" fill="#ffe49a"/>}
      </g>
    </svg>
  );
}
