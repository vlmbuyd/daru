import {usePersona, type Persona} from '../persona';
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

type Props = {size?: number; mood?: Mood; className?: string; tint?: MascotTint; shape?: Persona['shape']; material?: Persona['material']};

export function Mascot({size = 28, mood = 'idle', className = '', tint: chosenTint, shape: chosenShape, material: chosenMaterial}: Props) {
  const persona = usePersona();
  const tint = chosenTint || MASCOT_TINTS[persona.tint];
  const shape = chosenShape || persona.shape;
  const material = chosenMaterial || persona.material;
  const body = shape === 'cloud' ? MASCOT_LOBES.map(([cx,cy,r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r}/>)
    : shape === 'drop' ? <path d="M33 5C29 16 10 26 10 40a22 22 0 0 0 44 0C54 26 39 20 33 5Z"/>
    : <path d="M9 29C9 13 24 10 37 13s20 13 19 27S40 58 25 55 7 43 9 29Z"/>;
  const id = React.useId().replace(/:/g, '');
  const e = EYES[mood];
  return (
    <svg className={`mascot is-${mood} is-${material} shape-${shape} ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="20" y1="8" x2="40" y2="60">
          <stop offset="0" stopColor={tint.top} />
          <stop offset="1" stopColor={tint.bottom} />
        </linearGradient>
        <clipPath id={`${id}clip`}>{body}</clipPath>
        <radialGradient id={`${id}shine`} cx=".3" cy=".18" r=".85"><stop stopColor="white" stopOpacity=".8"/><stop offset=".4" stopColor="white" stopOpacity=".05"/><stop offset="1" stopColor={tint.bottom} stopOpacity=".6"/></radialGradient>
        <pattern id={`${id}grain`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".55" fill="white" opacity=".13"/><circle cx="3" cy="3" r=".45" fill="#17382d" opacity=".1"/></pattern>
      </defs>
      <g className="mascot-body">
        <g fill={`url(#${id}b)`}>
          {body}
        </g>
        {material !== 'soft' && <g clipPath={`url(#${id}clip)`}>
          <rect width="64" height="64" fill={material === 'glass' ? `url(#${id}shine)` : `url(#${id}grain)`}/>
          {material === 'glass' && <><ellipse cx="24" cy="20" rx="9" ry="4" fill="white" opacity=".32" transform="rotate(-30 24 20)"/><path d="M46 46q-7 9-18 7" fill="none" stroke="white" strokeOpacity=".32" strokeWidth="2" strokeLinecap="round"/></>}
        </g>}
        <g className="mascot-eyes" fill="#14211d" transform={`translate(${e.dx} ${e.dy})`}>
          <g className="mascot-gaze">
            <rect className="mascot-eye" x="24" y={31.5 - e.h / 2} width="4.4" height={e.h} rx="2.2" transform="rotate(-6 26.2 31.5)" />
            <rect className="mascot-eye" x="35.6" y={31.5 - e.h / 2} width="4.4" height={e.h} rx="2.2" transform="rotate(-6 37.8 31.5)" />
          </g>
        </g>
      </g>
    </svg>
  );
}
