/** Free teacher newsletter signup runtime for /classroom/voting/signup. */
import { loadClassroomConfig } from '../shared/config-loader.mjs';
import { mountBugReporter } from '../shared/bug-reporter.mjs';
import { buildSignupDom } from './signup-dom.mjs';

function setMsg(el, msg) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function isValidEmail(email) {
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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
      if (seatRes?.data && typeof seatRes.data === 'object') {
        seatStatus = { ...seatStatus, ...seatRes.data };
      }
    } catch {
      // Non-fatal if seat RPC is unavailable.
    }
  }

  dom.seatStatusBadge.textContent = `BETA SEATS: ${seatStatus.seats_taken ?? 0} / ${seatStatus.seats_max ?? 100} CLAIMED`;
  if (seatStatus.is_full) {
    dom.btnSignupSubmit.disabled = true;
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
  dom.signupForm.addEventListener('submit', async (e) => {
    e?.preventDefault?.();
    if (inFlight) return;
    setMsg(dom.signupErrorMsg, '');
    setMsg(dom.signupStatusMsg, '');

    if (seatStatus.is_full) {
      setMsg(dom.signupErrorMsg, 'Beta Full (100/100 members)');
      return;
    }

    const name = (dom.signupNameInput.value || '').trim();
    const email = (dom.signupEmailInput.value || '').trim();
    const hp = dom.signupHpInput.value || '';

    if (!name || name.length > 120) {
      setMsg(dom.signupErrorMsg, 'Please enter your name (1–120 characters).');
      return;
    }
    if (!isValidEmail(email)) {
      setMsg(dom.signupErrorMsg, 'Enter a valid email address.');
      return;
    }

    inFlight = true;
    dom.btnSignupSubmit.disabled = true;
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          hp,
          type: 'show-of-hands',
          Releases: true,
          AI: Boolean(dom.interestAiCheckbox?.checked),
          Travel: Boolean(dom.interestTravelCheckbox?.checked)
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
    } catch (err) {
      setMsg(dom.signupErrorMsg, err?.message || 'Unable to submit signup.');
    } finally {
      inFlight = false;
      dom.btnSignupSubmit.disabled = Boolean(seatStatus.is_full);
    }
  });

  return dom;
}
