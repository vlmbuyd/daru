import React from 'react';

const paths = {
  cake: 'M3 20h18M4 20v-8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8M4 14q2 3 4 0 2 3 4 0 2 3 4 0 2 3 4 0M12 10V7m0-2c-2 0-1-2 0-3 1 1 2 3 0 3Z',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0 M15.2 15.2 20 20',
  calendar: 'M4 5.5h16v14H4z M4 10h16 M8 3.5v4 M16 3.5v4',
  stats: 'M5 19v-6 M10 19V8 M15 19v-9 M20 19V5',
  settings: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M13 5v4 M7 15v4',
  chat: 'M5 5.5h14v10H10l-4 3.5v-3.5H5z',
  close: 'M6 6l12 12 M18 6L6 18',
  left: 'M14.5 6l-6 6 6 6',
  right: 'M9.5 6l6 6-6 6',
  sliders: 'M5 8h8 M17 8h2 M5 16h3 M12 16h7 M15 6v4 M10 14v4',
  panel: 'M4 5.5h16v13H4z M15 5.5v13',
  send: 'M5 12h13 M13 7l5 5-5 5',
  update: 'M12 4v11 M7.5 10.5 12 15l4.5-4.5 M5 19.5h14',
  plus: 'M12 6v12 M6 12h12',
  fold: 'M8 4.5l4 4 4-4 M8 19.5l4-4 4 4 M5 12h14',
  unfold: 'M8 8l4-4 4 4 M8 16l4 4 4-4',
  refresh: 'M19 12a7 7 0 1 1-2.05-4.95 M19 4.5v4h-4',
  check: 'M5.5 12.5l4 4 9-9',
  trash: 'M5 7h14 M10 7V5h4v2 M7 7l1 12h8l1-12',
  spark: 'M12 4v4 M12 16v4 M4 12h4 M16 12h4 M7 7l2 2 M15 15l2 2 M17 7l-2 2 M9 15l-2 2',
  arrow: 'M6 12h12 M13 7l5 5-5 5',
  clock: 'M12 4.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15 M12 8v4.5l3 1.8',
  play: 'M8 5.5v13l10-6.5z',
  mic: 'M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3z M6.5 11a5.5 5.5 0 0 0 11 0 M12 16.5v4 M9 20.5h6',
  user: 'M12 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7 M5 19.5c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8',
  keyboard: 'M3.5 7h17v10h-17z M7 10.5h.01 M10.5 10.5h.01 M14 10.5h.01 M17.5 10.5h.01 M8 14h8',
  heart: 'M12 19s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 7 2.2C19 14.7 12 19 12 19z',
  database: 'M5 6.5c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5-7-1.1-7-2.5z M5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11 M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5',
};

export type IconName = keyof typeof paths;

export function Icon({name, size = 18}: {name: IconName; size?: number}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}
