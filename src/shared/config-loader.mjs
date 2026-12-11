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

/** Resolves host workspace access key from window.APP_CONFIG, /api/classroom/host-session, or standalone fallback. */
export async function loadHostAccessKey() {
  const winKey = globalThis.window?.APP_CONFIG?.hostKey ?? globalThis.APP_CONFIG?.hostKey;
  if (typeof winKey === 'string' && winKey.trim().length >= 8) {
    return winKey.trim();
  }
  try {
    const res = await fetch('/api/classroom/host-session', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.hostKey === 'string' && data.hostKey.trim().length >= 8) {
        return data.hostKey.trim();
      }
    }
  } catch {}
  return 'standalone-default-host-key-v1';
}
