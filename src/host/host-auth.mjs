/** Teacher Supabase Auth + Google OAuth + Sendy newsletter gate controller for host console. */
import { loadHostAccessKey } from '../shared/config-loader.mjs';
import { deriveOwnerPinHash } from '../shared/crypto.mjs';
import { buildHostAuthDom } from './host-auth-dom.mjs';

function setMsg(el, msg) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

async function requestTeacherAccess(accessToken, subscribeNewsletter) {
  const res = await fetch('/api/classroom/teacher-access', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'classroom-auth',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ subscribeNewsletter: Boolean(subscribeNewsletter) })
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Teacher access check failed (${res.status})`);
  }
  return data;
}

export async function performHostSignOut(sb, authMode) {
  if (authMode === 'supabase' && sb?.auth?.signOut) {
    await sb.auth.signOut().catch(() => {});
  }
  await fetch('/api/classroom/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'classroom-auth' }
  }).catch(() => {});
  window.location.reload();
}

export async function resolveHostSession({ sb, rootEl, onReady }) {
  if (!sb?.auth) {
    const hostAccessKey = await loadHostAccessKey();
    await onReady({ hostAccessKey, email: '', isAdmin: false, authMode: 'legacy' });
    return;
  }

  const dom = buildHostAuthDom(rootEl);
  let mode = 'signin';
  let seatStatus = { seats_taken: 0, seats_max: 100, signups_open: true, is_full: false };
  let authInFlight = false;
  let unlocked = false;
  let activeAccessToken = '';

  function syncModeUi() {
    const isSignUp = mode === 'signup' && !seatStatus.is_full;
    if (mode === 'signup' && seatStatus.is_full) mode = 'signin';
    dom.tabSignIn.className = `btn${!isSignUp ? ' btn-primary' : ''}`;
    dom.tabSignUp.className = `btn${isSignUp ? ' btn-primary' : ''}`;
    dom.newsletterConsentWrap.classList.toggle('hidden', !isSignUp);
    dom.btnEmailAuthSubmit.textContent = isSignUp ? 'Create Free Account' : 'Sign In';
    setMsg(dom.authErrorMsg, '');
    setMsg(dom.authStatusMsg, '');
  }

  async function completeUnlock(accessData) {
    if (unlocked) return;
    unlocked = true;
    try {
      const ownerHash = await deriveOwnerPinHash(accessData.hostKey);
      await sb.rpc('register_my_teacher_workspace', { p_owner_hash: ownerHash });
    } catch {
      // Non-fatal in mock environments or first-boot race.
    }
    await onReady({
      hostAccessKey: accessData.hostKey,
      email: accessData.email || '',
      isAdmin: Boolean(accessData.isAdmin),
      authMode: 'supabase'
    });
  }

  async function exchangeAccessToken(accessToken, subscribeNewsletter, errorTarget = dom.authErrorMsg) {
    activeAccessToken = accessToken;
    const accessData = await requestTeacherAccess(accessToken, subscribeNewsletter);
    if (accessData.status === 'NEEDS_NEWSLETTER_CONSENT') {
      dom.authStepSignin.classList.add('hidden');
      dom.authStepNewsletter.classList.remove('hidden');
      setMsg(dom.newsletterErrorMsg, '');
      return false;
    }
    if (accessData.status === 'READY' && accessData.hostKey) {
      await completeUnlock(accessData);
      return true;
    }
    setMsg(errorTarget, 'Unexpected response from teacher access service.');
    return false;
  }

  try {
    const seatRes = await sb.rpc('get_classroom_seat_status');
    if (seatRes?.data && typeof seatRes.data === 'object') {
      seatStatus = { ...seatStatus, ...seatRes.data };
    }
  } catch {}

  dom.seatStatusBadge.textContent = `BETA SEATS: ${seatStatus.seats_taken ?? 0} / ${seatStatus.seats_max ?? 100} CLAIMED`;
  if (seatStatus.is_full) {
    dom.tabSignUp.disabled = true;
    dom.authFullNotice.classList.remove('hidden');
    mode = 'signin';
  }
  syncModeUi();

  dom.tabSignIn.addEventListener('click', () => { mode = 'signin'; syncModeUi(); });
  dom.tabSignUp.addEventListener('click', () => {
    if (seatStatus.is_full) return;
    mode = 'signup';
    syncModeUi();
  });

  dom.btnGoogleAuth.addEventListener('click', async () => {
    if (authInFlight) return;
    setMsg(dom.authErrorMsg, '');
    authInFlight = true;
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/classroom/voting/host` }
      });
      if (error) setMsg(dom.authErrorMsg, error.message);
    } catch (err) {
      setMsg(dom.authErrorMsg, err?.message || 'Google sign-in failed.');
    } finally {
      authInFlight = false;
    }
  });

  dom.btnEmailAuthSubmit.addEventListener('click', async () => {
    if (authInFlight) return;
    setMsg(dom.authErrorMsg, '');
    setMsg(dom.authStatusMsg, '');
    const email = (dom.authEmailInput.value || '').trim();
    const password = dom.authPasswordInput.value || '';
    if (!email || !email.includes('@')) { setMsg(dom.authErrorMsg, 'Enter a valid email address.'); return; }
    if (password.length < 8) { setMsg(dom.authErrorMsg, 'Password must be at least 8 characters.'); return; }
    if (mode === 'signup') {
      if (seatStatus.is_full) { setMsg(dom.authErrorMsg, 'Beta is full (100/100 members).'); return; }
      if (!dom.newsletterConsentCheckbox.checked) {
        setMsg(dom.authErrorMsg, 'Newsletter subscription is required for a free teacher account.');
        return;
      }
    }
    authInFlight = true;
    dom.btnEmailAuthSubmit.disabled = true;
    try {
      const res = mode === 'signup'
        ? await sb.auth.signUp({ email, password })
        : await sb.auth.signInWithPassword({ email, password });
      if (res?.error) { setMsg(dom.authErrorMsg, res.error.message); return; }
      const token = res?.data?.session?.access_token;
      if (!token) {
        setMsg(dom.authStatusMsg, 'Check your email to confirm your account, then sign in.');
        return;
      }
      await exchangeAccessToken(token, mode === 'signup');
    } catch (err) {
      setMsg(dom.authErrorMsg, err?.message || 'Authentication failed.');
    } finally {
      authInFlight = false;
      dom.btnEmailAuthSubmit.disabled = false;
    }
  });

  dom.btnUnlockNewsletter.addEventListener('click', async () => {
    if (authInFlight || !activeAccessToken) return;
    setMsg(dom.newsletterErrorMsg, '');
    if (!dom.unlockNewsletterCheckbox.checked) {
      setMsg(dom.newsletterErrorMsg, 'Please check the newsletter consent box to unlock access.');
      return;
    }
    authInFlight = true;
    dom.btnUnlockNewsletter.disabled = true;
    try {
      await exchangeAccessToken(activeAccessToken, true, dom.newsletterErrorMsg);
    } catch (err) {
      setMsg(dom.newsletterErrorMsg, err?.message || 'Unable to verify newsletter subscription.');
    } finally {
      authInFlight = false;
      dom.btnUnlockNewsletter.disabled = false;
    }
  });

  dom.btnAuthSignOutStep.addEventListener('click', () => performHostSignOut(sb, 'supabase'));

  const { data: sessionRes } = await sb.auth.getSession();
  const initialToken = sessionRes?.session?.access_token;
  if (initialToken) {
    try {
      await exchangeAccessToken(initialToken, false);
    } catch (err) {
      setMsg(dom.authErrorMsg, err?.message || 'Session expired. Please sign in again.');
    }
  }
}
