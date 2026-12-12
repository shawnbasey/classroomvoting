/** Teacher Supabase Auth + Google OAuth + newsletter subscription gate controller for host console. */
import { loadHostAccessKey } from '../shared/config-loader.mjs';
import { deriveOwnerPinHash } from '../shared/crypto.mjs';
import { buildHostAuthDom } from './host-auth-dom.mjs';

function setMsg(el, msg) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

async function requestTeacherAccess(accessToken) {
  const res = await fetch('/api/classroom/teacher-access', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'classroom-auth',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({})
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
  let seatStatus = { seats_taken: 0, seats_max: 100, signups_open: true, is_full: false };
  let authInFlight = false;
  let unlocked = false;
  let activeAccessToken = '';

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

  async function exchangeAccessToken(accessToken, errorTarget = dom.authErrorMsg) {
    activeAccessToken = accessToken;
    const accessData = await requestTeacherAccess(accessToken);
    if (accessData.status === 'NEEDS_NEWSLETTER_SUBSCRIPTION') {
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
    dom.authFullNotice.classList.remove('hidden');
  }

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
    authInFlight = true;
    dom.btnEmailAuthSubmit.disabled = true;
    try {
      const res = await sb.auth.signInWithPassword({ email, password });
      if (res?.error) { setMsg(dom.authErrorMsg, res.error.message); return; }
      const token = res?.data?.session?.access_token;
      if (!token) {
        setMsg(dom.authStatusMsg, 'Check your email to confirm your account, then sign in.');
        return;
      }
      await exchangeAccessToken(token);
    } catch (err) {
      setMsg(dom.authErrorMsg, err?.message || 'Authentication failed.');
    } finally {
      authInFlight = false;
      dom.btnEmailAuthSubmit.disabled = false;
    }
  });

  dom.btnCheckAgain.addEventListener('click', async () => {
    if (authInFlight || !activeAccessToken) return;
    setMsg(dom.newsletterErrorMsg, '');
    authInFlight = true;
    dom.btnCheckAgain.disabled = true;
    try {
      await exchangeAccessToken(activeAccessToken, dom.newsletterErrorMsg);
    } catch (err) {
      setMsg(dom.newsletterErrorMsg, err?.message || 'Unable to verify newsletter subscription.');
    } finally {
      authInFlight = false;
      dom.btnCheckAgain.disabled = false;
    }
  });

  dom.btnAuthSignOutStep.addEventListener('click', () => performHostSignOut(sb, 'supabase'));

  const { data: sessionRes } = await sb.auth.getSession();
  const initialSession = sessionRes?.session;
  const initialToken = initialSession?.access_token;
  if (initialToken) {
    activeAccessToken = initialToken;
    let oauthRaw = null;
    try {
      oauthRaw = globalThis.sessionStorage?.getItem?.('soh_oauth_signup');
      if (oauthRaw) globalThis.sessionStorage?.removeItem?.('soh_oauth_signup');
    } catch {}
    if (oauthRaw && initialSession?.user?.email) {
      let saved = null;
      try { saved = JSON.parse(oauthRaw); } catch {}
      const user = initialSession.user;
      const meta = user.user_metadata || {};
      const googleName = String(meta.full_name || meta.name || user.email.split('@')[0] || 'Teacher').trim().slice(0, 120);
      let statusMsg = "Check your email to confirm your Show of Hands access and receive your login link. If you can't find it, then check your spam.";
      try {
        const subRes = await fetch('/api/subscribe', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: googleName, email: user.email, hp: '', type: 'show-of-hands',
            Releases: true, AI: Boolean(saved?.AI), Travel: Boolean(saved?.Travel)
          })
        });
        const subData = await subRes.json().catch(() => null);
        if (!subRes.ok || subData?.ok === false) {
          setMsg(dom.newsletterErrorMsg, subData?.error || subData?.message || `Signup failed (${subRes.status}).`);
        } else if (subData?.message) {
          statusMsg = subData.message;
        }
      } catch (err) {
        setMsg(dom.newsletterErrorMsg, err?.message || 'Unable to submit signup.');
      }
      dom.authStepSignin.classList.add('hidden');
      dom.authStepNewsletter.classList.remove('hidden');
      if (dom.newsletterInfoMsg) dom.newsletterInfoMsg.textContent = statusMsg;
    } else {
      try {
        await exchangeAccessToken(initialToken);
      } catch (err) {
        setMsg(dom.authErrorMsg, err?.message || 'Session expired. Please sign in again.');
      }
    }
  }
}
