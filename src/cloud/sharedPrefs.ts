const SHARED_PREFS = ['palette', 'categoryLabels', 'categoryIcons', 'paletteVersion', 'categoryLayoutVersion'] as const;

/** Only organization choices travel between devices. Layout, sound and shortcuts stay local. */
export function sharedPrefs(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(SHARED_PREFS.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
}

export function applySharedPrefs(local: Record<string, unknown>, remote: Record<string, unknown>) {
  const result = {...local};
  for (const key of SHARED_PREFS) delete result[key];
  return {...result, ...sharedPrefs(remote)};
}
