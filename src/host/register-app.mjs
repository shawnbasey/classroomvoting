/** Invite-gated teacher account registration runtime for /classroom/voting/register. */
import { loadClassroomConfig } from '../shared/config-loader.mjs';
import { mountBugReporter } from '../shared/bug-reporter.mjs';
import { buildRegisterDom } from './register-dom.mjs';

function setMsg(el, msg) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function navigateToHost() {
  const loc = globalThis.window?.location;
  if (!loc) return;
  if (typeof loc.assign === 'function') loc.assign('/classroom/voting/host');
  else loc.href = '/classroom/voting/host';
}

async function tryOauthConfirmedUnlock(sb) {
  if (!sb?.auth?.getSession) return false;
  try {
    const sessionRes = await sb.auth.getSession();
    const token = sessionRes?.data?.session?.access_token;
    if (!token) return false;
    const accRes = await fetch('/api/classroom/teacher-access', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'classroom-auth', Authorization: `Bearer ${token}` },
      body: '{}'
    });
    const accData = await accRes.json().catch(() => null);
    if (accRes.ok && accData?.status === 'READY') { navigateToHost(); return true; }
  } catch {}
  return false;
}

export async function initRegisterApp(opts = {}) {
  const mount = opts.rootEl || document.getElementById('registerApp') || document.body;
  const dom = buildRegisterDom(mount);

  let sb = null;
  try {
    const cfg = await loadClassroomConfig();
    if (typeof opts.createSupabaseClient === 'function' && cfg?.supabaseUrl && cfg?.supabaseAnonKey) {
      sb = opts.createSupabaseClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    }
  } catch {
    // Non-fatal in offline/mocked environments.
  }

  let verifiedEmail = '';
  let lastPayload = null;
  let verifyInFlight = false;
  let authInFlight = false;

  if (globalThis.document?.body && sb) {
    mountBugReporter({
      sb,
      getEmail: () => verifiedEmail || (dom.gateEmailInput.value || '').trim()
    });
  }

  function showGateError(msg) {
    setMsg(dom.registerErrorMsg, msg);
    dom.registerErrorWrap.classList.toggle('hidden', !msg);
  }

  function unlockAccountForm(email) {
    verifiedEmail = String(email || '').trim();
    dom.regEmailInput.value = verifiedEmail;
    dom.regEmailInput.readOnly = true;
    dom.regEmailInput.setAttribute?.('readonly', 'readonly');
    dom.registerInviteGate.classList.add('hidden');
    dom.registerPendingWrap.classList.add('hidden');
    showGateError('');
    dom.registerAccountFormWrap.classList.remove('hidden');
    dom.regPasswordInput.focus?.();
  }

  async function verifyInvite(payload) {
    if (verifyInFlight) return;
    verifyInFlight = true;
    lastPayload = payload;
    dom.btnVerifyCode.disabled = true;
    dom.btnVerifyAgain.disabled = true;
    showGateError('');
    setMsg(dom.registerCheckingMsg, 'Verifying your Show of Hands invite...');
    try {
      const res = await fetch('/api/classroom/verify-invite', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'classroom-auth'
        },
        body: JSON.stringify(payload)
      });
      let data = null;
      try { data = await res.json(); } catch {}

      if (res.ok && data?.status === 'VERIFIED' && data?.email) {
        unlockAccountForm(data.email);
        return;
      }

      verifiedEmail = '';
      dom.registerAccountFormWrap.classList.add('hidden');

      if (res.ok && data?.status === 'PENDING_CONFIRMATION') {
        dom.registerInviteGate.classList.add('hidden');
        dom.registerPendingWrap.classList.remove('hidden');
        return;
      }

      dom.registerPendingWrap.classList.add('hidden');
      dom.registerInviteGate.classList.remove('hidden');
      const fallbackMsg = data?.status === 'NOT_SUBSCRIBED' || res.status === 403
        ? 'An active Show of Hands newsletter subscription is required before creating an account.'
        : `Invite verification failed (${res.status}).`;
      showGateError(data?.error || data?.message || fallbackMsg);
    } catch (err) {
      verifiedEmail = '';
      dom.registerAccountFormWrap.classList.add('hidden');
      dom.registerPendingWrap.classList.add('hidden');
      dom.registerInviteGate.classList.remove('hidden');
      showGateError(err?.message || 'Unable to verify invite. Please try again.');
    } finally {
      setMsg(dom.registerCheckingMsg, '');
      verifyInFlight = false;
      dom.btnVerifyCode.disabled = false;
      dom.btnVerifyAgain.disabled = false;
    }
  }

  const search = globalThis.window?.location?.search || '';
  const searchParams = new URLSearchParams(search);
  const inviteParam = (searchParams.get('invite') || '').trim();
  const confirmedParam = (searchParams.get('confirmed') || '').trim();
  if (inviteParam) {
    dom.registerInviteGate.classList.add('hidden');
    await verifyInvite({ invite: inviteParam });
  } else {
    dom.registerInviteGate.classList.remove('hidden');
    dom.registerAccountFormWrap.classList.add('hidden');
    if (confirmedParam === '1') {
      if (await tryOauthConfirmedUnlock(sb)) return dom;
      let showConfirmedNotice = true;
      setMsg(dom.registerCheckingMsg, 'Verifying your confirmation...');
      try {
        const vRes = await fetch('/api/classroom/verify-invite', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'classroom-auth' },
          body: JSON.stringify({ confirmed: true })
        });
        const vData = await vRes.json().catch(() => null);
        if (vRes.ok && vData?.status === 'VERIFIED' && vData?.email) {
          showConfirmedNotice = false;
          unlockAccountForm(vData.email);
        } else if (vRes.ok && vData?.status === 'PENDING_CONFIRMATION') {
          showConfirmedNotice = false;
          lastPayload = { confirmed: true };
          dom.registerInviteGate.classList.add('hidden');
          dom.registerPendingWrap.classList.remove('hidden');
        }
      } catch {
        // Fall back to showing #regConfirmedNotice.
      } finally {
        setMsg(dom.registerCheckingMsg, '');
      }
      if (showConfirmedNotice) {
        setMsg(
          dom.regConfirmedNotice,
          "Check your inbox for your 'Welcome to Show of Hands' email and click your personal registration link — or enter your email and 8-character Access Code below. If you can't find it, then check your spam."
        );
      }
    }
  }

  dom.btnVerifyCode.addEventListener('click', async () => {
    const email = (dom.gateEmailInput.value || '').trim();
    const accessCode = (dom.gateCodeInput.value || '').trim();
    if (!email || !email.includes('@')) {
      showGateError('Enter a valid email address.');
      return;
    }
    if (!accessCode) {
      showGateError('Enter your access code from the confirmation email.');
      return;
    }
    await verifyInvite({ email, accessCode });
  });

  dom.btnVerifyAgain.addEventListener('click', async () => {
    if (lastPayload) {
      await verifyInvite(lastPayload);
      return;
    }
    if (inviteParam) {
      await verifyInvite({ invite: inviteParam });
      return;
    }
    dom.registerPendingWrap.classList.add('hidden');
    dom.registerInviteGate.classList.remove('hidden');
  });

  dom.btnShowCodeGate.addEventListener('click', () => {
    dom.registerPendingWrap.classList.add('hidden');
    showGateError('');
    dom.registerInviteGate.classList.remove('hidden');
    dom.gateEmailInput.focus?.();
  });

  dom.btnRegisterSubmit.addEventListener('click', async () => {
    if (authInFlight) return;
    setMsg(dom.registerFormErrorMsg, '');
    setMsg(dom.registerStatusMsg, '');
    dom.linkRegisterHost.classList.add('hidden');

    if (!verifiedEmail) {
      setMsg(dom.registerFormErrorMsg, 'Please verify your invite first.');
      return;
    }
    const password = dom.regPasswordInput.value || '';
    if (password.length < 8) {
      setMsg(dom.registerFormErrorMsg, 'Password must be at least 8 characters.');
      return;
    }
    if (!sb?.auth) {
      setMsg(dom.registerFormErrorMsg, 'Authentication service unavailable.');
      return;
    }

    authInFlight = true;
    dom.btnRegisterSubmit.disabled = true;
    try {
      let res = await sb.auth.signUp({ email: verifiedEmail, password });
      if (res?.error && /already registered|already exists|user already/i.test(String(res.error.message || ''))) {
        res = await sb.auth.signInWithPassword({ email: verifiedEmail, password });
      }
      if (res?.error) {
        setMsg(dom.registerFormErrorMsg, res.error.message);
        return;
      }
      if (res?.data?.session?.access_token) {
        navigateToHost();
        return;
      }
      setMsg(dom.registerStatusMsg, 'Account created! Check your email to confirm, then sign in on the Instructor Console.');
      dom.linkRegisterHost.classList.remove('hidden');
    } catch (err) {
      setMsg(dom.registerFormErrorMsg, err?.message || 'Unable to complete account setup.');
    } finally {
      authInFlight = false;
      dom.btnRegisterSubmit.disabled = false;
    }
  });

  dom.btnRegisterGoogle.addEventListener('click', async () => {
    if (authInFlight || !verifiedEmail || !sb?.auth) return;
    setMsg(dom.registerFormErrorMsg, '');
    authInFlight = true;
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/classroom/voting/host` }
      });
      if (error) setMsg(dom.registerFormErrorMsg, error.message);
    } catch (err) {
      setMsg(dom.registerFormErrorMsg, err?.message || 'Google sign-in failed.');
    } finally {
      authInFlight = false;
    }
  });

  return dom;
}
