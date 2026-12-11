/** DOM builder for the Show of Hands instructor authentication and newsletter unlock gate. */
import { getBrandLogoUrl, initClassroomTheme } from '../shared/theme.mjs';
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (['id', 'type', 'placeholder', 'value', 'for'].includes(k)) {
      if (k === 'for') node.setAttribute('for', v);
      else node[k] = v;
    } else if (k === 'href') {
      node.href = v;
      node.setAttribute('href', v);
    } else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

export function buildHostAuthDom(rootEl) {
  initClassroomTheme();
  rootEl.replaceChildren();
  const seatStatusBadge = el('span', {
    id: 'seatStatusBadge',
    className: 'badge',
    text: 'BETA SEATS: -- / 100 CLAIMED'
  });
  const authFullNotice = el('p', {
    id: 'authFullNotice',
    className: 'auth-notice hidden',
    text: 'Beta Full (100/100 members) — Existing members may sign in below.'
  });

  const btnGoogleAuth = el('button', {
    id: 'btnGoogleAuth',
    className: 'btn btn-primary auth-google-btn',
    type: 'button',
    text: 'Continue with Google'
  });
  const googleAuthNote = el('p', {
    id: 'googleAuthNote',
    className: 'helper-caption',
    text: 'Existing Google accounts may sign in; new signups are capped at 100 members.'
  });

  const tabSignIn = el('button', { id: 'tabSignIn', className: 'btn btn-primary', type: 'button', text: 'Sign In' });
  const tabSignUp = el('button', { id: 'tabSignUp', className: 'btn', type: 'button', text: 'Create Free Account' });
  const authEmailInput = el('input', {
    id: 'authEmailInput',
    type: 'email',
    placeholder: 'teacher@school.edu',
    autocomplete: 'email'
  });
  const authPasswordInput = el('input', {
    id: 'authPasswordInput',
    type: 'password',
    placeholder: 'Password (min 8 characters)',
    autocomplete: 'current-password'
  });

  const newsletterConsentCheckbox = el('input', {
    id: 'newsletterConsentCheckbox',
    type: 'checkbox',
    className: 'auth-checkbox'
  });
  const newsletterConsentWrap = el('label', {
    id: 'newsletterConsentWrap',
    className: 'auth-consent-row hidden',
    for: 'newsletterConsentCheckbox'
  }, [
    newsletterConsentCheckbox,
    el('span', {
      text: 'Free Teacher Access: Subscribe me to the Saint Facetious newsletter (required for free account; existing subscribers unlock automatically).'
    })
  ]);

  const btnEmailAuthSubmit = el('button', {
    id: 'btnEmailAuthSubmit',
    className: 'btn btn-success',
    type: 'button',
    text: 'Sign In'
  });
  const authStatusMsg = el('p', { id: 'authStatusMsg', className: 'muted-text hidden' });
  const authErrorMsg = el('p', { id: 'authErrorMsg', className: 'error-text hidden' });

  const authStepSignin = el('div', { id: 'authStepSignin', className: 'auth-step' }, [
    btnGoogleAuth,
    googleAuthNote,
    el('div', { className: 'auth-divider' }, [el('span', { text: 'or with email' })]),
    el('div', { className: 'auth-tabs' }, [tabSignIn, tabSignUp]),
    el('div', { className: 'auth-fields' }, [
      authEmailInput,
      authPasswordInput,
      newsletterConsentWrap,
      btnEmailAuthSubmit
    ]),
    authStatusMsg,
    authErrorMsg
  ]);

  const unlockNewsletterCheckbox = el('input', {
    id: 'unlockNewsletterCheckbox',
    type: 'checkbox',
    className: 'auth-checkbox'
  });
  const btnUnlockNewsletter = el('button', {
    id: 'btnUnlockNewsletter',
    className: 'btn btn-success',
    type: 'button',
    text: 'Subscribe & Unlock Console →'
  });
  const btnAuthSignOutStep = el('button', {
    id: 'btnAuthSignOutStep',
    className: 'btn btn-ghost',
    type: 'button',
    text: 'Sign Out'
  });
  const newsletterErrorMsg = el('p', { id: 'newsletterErrorMsg', className: 'error-text hidden' });

  const authStepNewsletter = el('div', { id: 'authStepNewsletter', className: 'auth-step hidden' }, [
    el('h2', { style: 'margin:0 0 6px;font-size:1.1rem;', text: 'Newsletter Unlock' }),
    el('p', {
      className: 'muted-text',
      text: "Almost in! Teacher's Tools is free for Saint Facetious newsletter subscribers."
    }),
    el('label', { className: 'auth-consent-row', for: 'unlockNewsletterCheckbox' }, [
      unlockNewsletterCheckbox,
      el('span', { text: 'Subscribe me to the Saint Facetious newsletter for free instructor console access.' })
    ]),
    el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;' }, [
      btnUnlockNewsletter,
      btnAuthSignOutStep
    ]),
    newsletterErrorMsg
  ]);

  const gate = el('div', { id: 'hostAuthGate', className: 'auth-gate-wrap' }, [
    el('section', { className: 'card auth-gate-card' }, [
      el('div', { className: 'auth-gate-header' }, [
        el('div', { className: 'brand-lockup' }, [
          el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 44, height: 44, className: 'brand-logo-md' }),
          el('div', {}, [
            el('h1', { style: 'margin:0;font-size:1.3rem;', text: 'Show of Hands — Instructor Console' }),
            el('p', { className: 'muted-text', style: 'margin:4px 0 0;font-weight:400;', text: 'Free for Saint Facetious newsletter members.' })
          ])
        ]),
        seatStatusBadge
      ]),
      authFullNotice,
      authStepSignin,
      authStepNewsletter
    ])
  ]);

  rootEl.appendChild(gate);
  return {
    gate, seatStatusBadge, authFullNotice, authStepSignin,
    btnGoogleAuth, googleAuthNote, tabSignIn, tabSignUp,
    authEmailInput, authPasswordInput, newsletterConsentWrap, newsletterConsentCheckbox,
    btnEmailAuthSubmit, authStatusMsg, authErrorMsg,
    authStepNewsletter, unlockNewsletterCheckbox, btnUnlockNewsletter, btnAuthSignOutStep, newsletterErrorMsg
  };
}
