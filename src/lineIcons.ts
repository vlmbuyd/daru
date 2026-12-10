/**
 * Line icons for categories, drawn like the bedtime and meal icons:
 * one 24×24 box, 1.7 stroke, round ends, no fill.
 */
export const lineIcons = {
  sleep: {label: '잠', d: 'M20.5 14.4A9 9 0 0 1 9.6 3.5a8.8 8.8 0 1 0 10.9 10.9Z'},
  meal: {label: '식사', d: 'M4.5 3.5v5a3 3 0 0 0 6 0v-5 M7.5 3.5v17 M19 20.5v-17c-2.5 1.6-4 4.5-4 9.5h4'},
  coffee: {label: '커피', d: 'M5 9h11v4.5a5.5 5.5 0 0 1-5.5 5.5h0A5.5 5.5 0 0 1 5 13.5z M16 10.5h1.2a2.5 2.5 0 0 1 0 5H16 M8.5 3.5c-.9 1 .9 2 0 3 M12 3.5c-.9 1 .9 2 0 3'},
  work: {label: '업무', d: 'M4 8h16v11H4z M9 8V5.5h6V8 M4 13h16 M11 13v1.5h2V13'},
  book: {label: '책', d: 'M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z M12 6.5v13'},
  laptop: {label: '노트북', d: 'M5.5 6h13v9h-13z M3 18.5h18'},
  code: {label: '코드', d: 'M8.5 8l-4 4 4 4 M15.5 8l4 4-4 4 M13.5 5.5l-3 13'},
  project: {label: '프로젝트', d: 'M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4'},
  target: {label: '목표', d: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16 M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8 M12 12h.01'},
  people: {label: '사람들', d: 'M9 5.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6 M3.5 19c.8-3 2.8-4.5 5.5-4.5s4.7 1.5 5.5 4.5 M16 6a2.5 2.5 0 0 1 0 5 M17 14.5c2 .3 3.2 1.8 3.7 4.5'},
  chat: {label: '대화', d: 'M5 5.5h14v10H10l-4 3.5v-3.5H5z M9 10.5h.01 M12 10.5h.01 M15 10.5h.01'},
  heart: {label: '하트', d: 'M12 19s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 7 2.2C19 14.7 12 19 12 19z'},
  fitness: {label: '운동', d: 'M6.5 7.5v9 M17.5 7.5v9 M4 10v4 M20 10v4 M6.5 12h11'},
  travel: {label: '여행', d: 'M20.5 3.5 3.5 10.5l7 3 3 7z M10.5 13.5l4-4'},
  home: {label: '집', d: 'M4 11l8-6.5 8 6.5 M6 9.5v10h12v-10 M10 19.5v-5h4v5'},
  money: {label: '돈', d: 'M4 7.5h16v11H4z M4 7.5 15 4.5v3 M16 13h1.5'},
  health: {label: '건강', d: 'M9.5 4.5h5v5h5v5h-5v5h-5v-5h-5v-5h5z'},
  music: {label: '음악', d: 'M9 17.5V6l10-2v11.5 M9 17.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0 M19 15.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0'},
  game: {label: '게임', d: 'M7 8.5h10a4 4 0 0 1 4 4v1a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5v-1a4 4 0 0 1 4-4z M7.5 11v3 M6 12.5h3 M15.5 11.5h.01 M17.5 13.5h.01'},
  shopping: {label: '쇼핑', d: 'M5 8h14l-1 12H6z M9 8V6.5a3 3 0 0 1 6 0V8'},
  pen: {label: '글쓰기', d: 'M15.5 4.5l4 4L9 19H5v-4z M13.5 6.5l4 4'},
  flag: {label: '깃발', d: 'M5.5 20.5v-16 M5.5 5h11l-2 3.5 2 3.5h-11'},
  calendar: {label: '달력', d: 'M4 5.5h16v14H4z M4 10h16 M8 3.5v4 M16 3.5v4'},
  star: {label: '별', d: 'M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z'},
  plant: {label: '식물', d: 'M5 19c0-8 5-13 14-14 0 9-5 14-13 14z M5 19l7-7'},
  camera: {label: '카메라', d: 'M4 8h4l1.5-2h5L16 8h4v11H4z M12 10.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6'},
  phone: {label: '휴대폰', d: 'M7 3.5h10v17H7z M11 17.5h2'},
  sun: {label: '해', d: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8 M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6 7 7 M17 17l1.4 1.4 M18.4 5.6 17 7 M7 17l-1.4 1.4'},
  cake: {label: '케이크', d: 'M3 20h18M4 20v-8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8M4 14q2 3 4 0 2 3 4 0 2 3 4 0 2 3 4 0M12 10V7m0-2c-2 0-1-2 0-3 1 1 2 3 0 3Z'},
} as const;
export type LineIconName = keyof typeof lineIcons;
export const lineIconNames = Object.keys(lineIcons) as LineIconName[];

/** The path to draw for a category icon value, or undefined for an emoji. */
export function iconPath(icon: string | undefined) {
  if (!icon) return undefined;
  if (icon.startsWith('line:')) return (lineIcons as Record<string, {d: string}>)[icon.slice(5)]?.d;
  if (icon.startsWith('svg:')) return icon.slice(4).trim();
  return undefined;
}

export const isKnownIcon = (icon: string) => !icon.startsWith('line:') || Object.hasOwn(lineIcons, icon.slice(5));

/** How an icon reads in a sentence: the emoji itself, or a short name. */
export function iconText(icon: string) {
  if (icon.startsWith('line:')) return ((lineIcons as Record<string, {label: string}>)[icon.slice(5)]?.label ?? '기본') + ' 아이콘';
  if (icon.startsWith('svg:')) return '새로 그린 아이콘';
  return icon;
}
