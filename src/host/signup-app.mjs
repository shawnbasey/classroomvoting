/** Free teacher newsletter signup runtime for /classroom/voting/signup. */
import { loadClassroomConfig } from '../shared/config-loader.mjs';
import { mountBugReporter } from '../shared/bug-reporter.mjs';
import { buildSignupDom } from './signup-dom.mjs';

const OAUTH_STORAGE_KEY = 'soh_oauth_signup';

function setMsg(el, msg) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function isValidEmail(email) {
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function navigateToHost() {
  const loc = globalThis.window?.location;
  if (!loc) return;
  if (typeof loc.assign === 'function') loc.assign('/classroom/voting/host');
  else loc.href = '/classroom/voting/host';
}

function readAndClearOauthPrefs() {
  try {
    const raw = globalThis.sessionStorage?.getItem?.(OAUTH_STORAGE_KEY);
    globalThis.sessionStorage?.removeItem?.(OAUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function handleOauthSignupReturn({ sb, dom, seatStatus }) {
  const search = globalThis.window?.location?.search || '';
  const isOauthParam = new URLSearchParams(search).get('oauth') === '1';
  let hasStoredPrefs = false;
  try { hasStoredPrefs = Boolean(globalThis.sessionStorage?.getItem?.(OAUTH_STORAGE_KEY)); } catch {}
  if ((!isOauthParam && !hasStoredPrefs) || !sb?.auth?.getSession) return;

  const sessionRes = await sb.auth.getSession();
  const session = sessionRes?.data?.session;
  const email = String(session?.user?.email || '').trim();
  if (!session?.access_token || !email) return;

  dom.signupFormWrap.classList.remove('hidden');
  try {
    const accRes = await fetch('/api/classroom/teacher-access', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'classroom-auth',
        Authorization: `Bearer ${session.access_token}`
      },
      body: '{}'
    });
    const accData = await accRes.json().catch(() => null);
    if (accRes.ok && accData?.status === 'READY') {
      readAndClearOauthPrefs();
      navigateToHost();
      return;
    }
  } catch {
    // Fall through to Sendy subscription if teacher-access check fails.
  }

  const saved = readAndClearOauthPrefs();
  if (seatStatus.is_full) {
    setMsg(dom.signupErrorMsg, 'Beta Full (100/100 members)');
    return;
  }
  const meta = session.user.user_metadata || {};
  const googleName = String(meta.full_name || meta.name || email.split('@')[0] || 'Teacher').trim().slice(0, 120);
  if (dom.interestAiCheckbox) dom.interestAiCheckbox.checked = Boolean(saved?.AI);
  if (dom.interestTravelCheckbox) dom.interestTravelCheckbox.checked = Boolean(saved?.Travel);

  try {
    const subRes = await fetch('/api/subscribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: googleName, email, hp: '', type: 'show-of-hands',
        Releases: true, AI: Boolean(saved?.AI), Travel: Boolean(saved?.Travel)
      })
    });
    const subData = await subRes.json().catch(() => null);
    if (!subRes.ok || subData?.ok === false) {
      setMsg(dom.signupErrorMsg, subData?.error || subData?.message || `Signup failed (${subRes.status}).`);
      return;
    }
    setMsg(dom.signupStatusMsg, subData?.message || "Check your email to confirm your Show of Hands access and receive your login link. If you can't find it, then check your spam.");
    dom.linkOauthOpenConsole?.classList.remove('hidden');
  } catch (err) {
    setMsg(dom.signupErrorMsg, err?.message || 'Unable to submit signup.');
  }
}

export async function initSignupApp(opts = {}) {
  const mount = opts.rootEl || document.getElementById('signupApp') || document.body;
  const dom = buildSignupDom(mount);

  let sb = null;
  try {
    const cfg = await loadClassroomConfig();
    if (typeof opts.createSupabaseClient === 'function' && cfg?.supabaseUrl && cfg?.supabaseAnonKey) {
      sb = opts.createSupabaseClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    }
  } catch {
    // Non-fatal in offline/mocked environments.
  }

  if (globalThis.document?.body && sb) {
    mountBugReporter({ sb, getEmail: () => (dom.signupEmailInput.value || '').trim() });
  }

  let seatStatus = { seats_taken: 0, seats_max: 100, signups_open: true, is_full: false };
  if (sb?.rpc) {
    try {
      const seatRes = await sb.rpc('get_classroom_seat_status');
      if (seatRes?.data && typeof seatRes.data === 'object') seatStatus = { ...seatStatus, ...seatRes.data };
    } catch {}
  }

  dom.seatStatusBadge.textContent = `BETA SEATS: ${seatStatus.seats_taken ?? 0} / ${seatStatus.seats_max ?? 100} CLAIMED`;
  if (seatStatus.is_full) {
    dom.btnSignupSubmit.disabled = true;
    if (dom.btnGoogleSignup) dom.btnGoogleSignup.disabled = true;
    if (dom.interestAiCheckbox) dom.interestAiCheckbox.disabled = true;
    if (dom.interestTravelCheckbox) dom.interestTravelCheckbox.disabled = true;
    dom.signupFullNotice.textContent = 'Beta Full (100/100 members) — New signups are currently paused.';
    dom.signupFullNotice.classList.remove('hidden');
  }

  dom.btnRevealSignupForm.addEventListener('click', () => {
    dom.signupFormWrap.classList.remove('hidden');
    dom.signupNameInput.focus?.();
  });

  let inFlight = false;
  dom.btnGoogleSignup?.addEventListener('click', async () => {
    if (inFlight || seatStatus.is_full) return;
    setMsg(dom.signupErrorMsg, '');
    setMsg(dom.signupStatusMsg, '');
    if (!sb?.auth?.signInWithOAuth) {
      setMsg(dom.signupErrorMsg, 'Authentication service unavailable.');
      return;
    }
    try {
      globalThis.sessionStorage?.setItem?.(OAUTH_STORAGE_KEY, JSON.stringify({
        AI: Boolean(dom.interestAiCheckbox?.checked),
        Travel: Boolean(dom.interestTravelCheckbox?.checked)
      }));
    } catch {}
    inFlight = true;
    dom.btnGoogleSignup.disabled = true;
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/classroom/voting/signup?oauth=1` }
      });
      if (error) setMsg(dom.signupErrorMsg, error.message);
    } catch (err) {
      setMsg(dom.signupErrorMsg, err?.message || 'Google sign-up failed.');
    } finally {
      inFlight = false;
      dom.btnGoogleSignup.disabled = Boolean(seatStatus.is_full);
    }
  });

  dom.signupForm.addEventListener('submit', async (e) => {
    e?.preventDefault?.();
    if (inFlight) return;
    setMsg(dom.signupErrorMsg, '');
    setMsg(dom.signupStatusMsg, '');
    if (seatStatus.is_full) { setMsg(dom.signupErrorMsg, 'Beta Full (100/100 members)'); return; }

    const name = (dom.signupNameInput.value || '').trim();
    const email = (dom.signupEmailInput.value || '').trim();
    const hp = dom.signupHpInput.value || '';
    if (!name || name.length > 120) { setMsg(dom.signupErrorMsg, 'Please enter your name (1–120 characters).'); return; }
    if (!isValidEmail(email)) { setMsg(dom.signupErrorMsg, 'Enter a valid email address.'); return; }

    inFlight = true;
    dom.btnSignupSubmit.disabled = true;
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name, email, hp, type: 'show-of-hands',
          Releases: true, AI: Boolean(dom.interestAiCheckbox?.checked), Travel: Boolean(dom.interestTravelCheckbox?.checked)
        })
      });
      let data = null;
      try { data = await res.json(); } catch {}
      if (!res.ok || data?.ok === false) {
        setMsg(dom.signupErrorMsg, data?.error || data?.message || `Signup failed (${res.status}).`);
        return;
      }
      setMsg(dom.signupStatusMsg, data?.message || "Check your email for your confirmation link and setup invite. If you can't find it, then check your spam.");
      dom.signupForm.reset?.();
      if (dom.interestAiCheckbox) dom.interestAiCheckbox.checked = false;
      if (dom.interestTravelCheckbox) dom.interestTravelCheckbox.checked = false;
    } catch (err) {
      setMsg(dom.signupErrorMsg, err?.message || 'Unable to submit signup.');
    } finally {
      inFlight = false;
      dom.btnSignupSubmit.disabled = Boolean(seatStatus.is_full);
    }
  });

  await handleOauthSignupReturn({ sb, dom, seatStatus });
  return dom;
}
