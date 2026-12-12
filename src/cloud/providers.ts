export type LoginProvider = 'google' | 'kakao';
export type LoginStatus = 'checking' | 'ready' | 'unavailable' | 'unconfigured';

/** Only advertise providers actually enabled by the project's Auth service. */
export async function readLoginProviders(url: string, key: string, request: typeof fetch = fetch): Promise<LoginProvider[] | null> {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key) return null;
  try {
    const response = await request(`${url}/auth/v1/settings`, {
      headers: {apikey: key}, cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const settings = await response.json();
    if (!settings?.external || typeof settings.external !== 'object' || Array.isArray(settings.external)) return null;
    return (['google', 'kakao'] as const).filter(provider => settings.external[provider] === true);
  } catch {return null;}
}
