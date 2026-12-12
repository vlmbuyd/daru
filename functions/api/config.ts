type Env = {SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string; AI?: unknown};
export const onRequestGet = ({env}: {env: Env}) => Response.json({url:env.SUPABASE_URL || '', publishableKey:env.SUPABASE_PUBLISHABLE_KEY || '', ai:!!env.AI}, {headers:{'Cache-Control':'no-store'}});
