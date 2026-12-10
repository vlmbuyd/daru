import React, {useId} from 'react';

type ObjectKind = 'cake' | 'clock' | 'calendar' | 'check' | 'bell';
const colors = {
  cake: ['#fff1fa', '#ff94c3', '#c74280'], clock: ['#ffe5bb', '#ff966a', '#ae423a'],
  calendar: ['#e5efff', '#95b6fa', '#4d66ae'], check: ['#d8fff2', '#7fdec3', '#218574'],
  bell: ['#fff5c4', '#ffc66b', '#c77b3e'],
};

/** Small glazed objects, painted in layers so the silhouettes still read at 16px. */
export function DaruObject({kind, size = 32}: {kind:ObjectKind; size?:number}) {
  const id = useId().replace(/:/g, '');
  const [hi, mid, lo] = colors[kind];
  const body = 'url(#' + id + '-body)', face = 'url(#' + id + '-face)';
  return <svg className={'daru-object object-' + kind} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id={id + '-body'} cx=".27" cy=".15" r=".87">
        <stop stopColor={hi}/><stop offset=".49" stopColor={mid}/><stop offset="1" stopColor={lo}/>
      </radialGradient>
      <linearGradient id={id + '-face'} x1="0" y1="0" x2=".45" y2="1">
        <stop stopColor="#fff"/><stop offset=".64" stopColor={hi}/><stop offset="1" stopColor={mid}/>
      </linearGradient>
    </defs>
    {kind === 'cake' && <>
      <path d="M18 10h4v10h-4z" fill="#ffcf80"/>
      <path d="M20 1c1 4 4 5 3 8s-6 3-6-1c0-2 2-4 3-7Z" fill="#ffb24f"/>
      <ellipse cx="20" cy="8" rx="1.4" ry="2.4" fill="#fff5c0"/>
      <path d="M4 19q0-6 16-6t16 6v12c0 8-32 8-32 0z" fill={body}/>
      <path d="M4 26c9 4 24 4 32 0v4c-9 4-23 4-32 0z" fill="#fff0e9" opacity=".84"/>
      <path d="M4 18c1-7 31-7 32 0v4q-2 4-5 0c-3-2-2 6-6 5s-2-6-6-5-3 3-6 2-2-4-5-3-4 0-4-3Z" fill={face}/>
      <ellipse cx="20" cy="17" rx="13.6" ry="3.3" fill="#fff8f9"/>
      <path d="M20 12v5" stroke="#f39c61" strokeWidth="3.5" strokeLinecap="round"/>
      <circle cx="11" cy="16" r="2.6" fill={body}/><circle cx="29" cy="16" r="2.6" fill={body}/>
    </>}
    {kind === 'clock' && <g transform="rotate(-9 20 20)">
      <path d="M12 30l-2 5m18-5 2 5" stroke={lo} strokeWidth="4" strokeLinecap="round"/>
      <ellipse cx="10" cy="8" rx="7" ry="4.6" transform="rotate(-30 10 8)" fill={body}/>
      <ellipse cx="30" cy="8" rx="7" ry="4.6" transform="rotate(30 30 8)" fill={body}/>
      <circle cx="20" cy="21" r="15.4" fill={body}/>
      <circle cx="19.4" cy="20.2" r="11.9" fill={face}/><circle cx="19.3" cy="20" r="10" fill="#fff4e3"/>
      <g className="obj-hands">
        <path d="M19 13v7l5 3" fill="none" stroke="#894c43" strokeWidth="2.8" strokeLinecap="round"/>
      </g>
      <circle cx="19" cy="20" r="2" fill={mid}/>
    </g>}
    {kind === 'calendar' && <g transform="rotate(7 20 20)">
      <rect x="5" y="7" width="31" height="29" rx="7" fill={body}/>
      <rect x="4" y="6" width="30" height="27" rx="6" fill={face}/>
      <path d="M4 15v-3a6 6 0 0 1 6-6h18a6 6 0 0 1 6 6v3z" fill={body}/>
      <path d="M12 4v5m14-5v5" stroke="#eef1ff" strokeWidth="4" strokeLinecap="round"/>
      <g className="obj-days">
        {[12,19,26].map(x => <g key={x}><circle cx={x} cy="20" r="2" fill={lo}/><circle cx={x} cy="26" r="2" fill={lo} opacity=".58"/></g>)}
      </g>
      <path className="obj-page" d="M4 15h30v12a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z" fill={face}/>
    </g>}
    {kind === 'check' && <g transform="rotate(-7 20 20)">
      <rect x="5" y="4" width="31" height="32" rx="10" fill={body}/>
      <path d="M10 11q1-3 6-3h7" fill="none" stroke="#fff" opacity=".52" strokeWidth="2" strokeLinecap="round"/>
      <path className="obj-tick" pathLength={1} d="M13 21l5 5 10-11" stroke="#196953" opacity=".5" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
      <path className="obj-tick" pathLength={1} d="M13 20l5 5 10-11" stroke="#f3fffb" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
    </g>}
    {kind === 'bell' && <g transform="rotate(12 20 20)">
      <circle cx="20" cy="7" r="4" fill={body}/><circle cx="20" cy="31" r="5" fill={body}/>
      <path d="M9 17a11 11 0 0 1 22 0c0 7 5 8 4 11s-29 3-30 0 4-4 4-11Z" fill={body}/>
      <path d="M12 18q0-6 5-8" fill="none" stroke={hi} strokeWidth="2.5" strokeLinecap="round"/>
      <ellipse cx="20" cy="28" rx="14" ry="2.8" fill={face}/>
    </g>}
  </svg>;
}

export const BirthdayIcon = ({size = 16}: {size?:number}) => <DaruObject kind="cake" size={size} />;

/** Birthdays keep the cake; other days to remember get a ribbon. */
export function AnnualIcon({item, size = 16}: {item: {title: string}; size?: number}) {
  if (/(?:생일|생신)$/.test(item.title.trim())) return <BirthdayIcon size={size} />;
  return <span className="annual-icon" aria-hidden="true" style={{fontSize: Math.round(size * 0.82), width: size, height: size}}>🎗️</span>;
}
