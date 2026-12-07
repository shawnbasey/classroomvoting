/** Resolves Supabase classroom config from window.APP_CONFIG or /api/classroom/config. */
export async function loadClassroomConfig() {
  const winCfg = globalThis.window?.APP_CONFIG ?? globalThis.APP_CONFIG;
  if (
    winCfg
    && typeof winCfg.supabaseUrl === 'string'
    && winCfg.supabaseUrl.trim()
    && typeof winCfg.supabaseAnonKey === 'string'
    && winCfg.supabaseAnonKey.trim()
  ) {
    return {
      supabaseUrl: winCfg.supabaseUrl.trim(),
      supabaseAnonKey: winCfg.supabaseAnonKey.trim()
    };
  }

  const res = await fetch('/api/classroom/config', {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) {
    throw new Error(`Failed to load classroom config (${res.status})`);
  }
  const data = await res.json();
  if (
    !data
    || typeof data.supabaseUrl !== 'string'
    || !data.supabaseUrl.trim()
    || typeof data.supabaseAnonKey !== 'string'
    || !data.supabaseAnonKey.trim()
  ) {
    throw new Error('Classroom config missing supabaseUrl or supabaseAnonKey');
  }
  return {
    supabaseUrl: data.supabaseUrl.trim(),
    supabaseAnonKey: data.supabaseAnonKey.trim()
  };
}
