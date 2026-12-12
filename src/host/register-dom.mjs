/** DOM builder for the Show of Hands gated teacher account registration page. */
import { getBrandLogoUrl, initClassroomTheme } from '../shared/theme.mjs';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (['id', 'type', 'name', 'placeholder', 'value', 'for', 'maxlength', 'autocomplete'].includes(k)) {
      if (k === 'for' || k === 'maxlength') node.setAttribute(k, v);
      else node[k] = v;
    } else if (k === 'readOnly') {
      node.readOnly = Boolean(v);
      if (v) node.setAttribute('readonly', 'readonly');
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

export function buildRegisterDom(rootEl) {
  initClassroomTheme();
  rootEl.replaceChildren();

  const registerCheckingMsg = el('p', {
    id: 'registerCheckingMsg',
    className: 'muted-text hidden',
    text: 'Verifying your Show of Hands invite...'
  });

  const gateEmailInput = el('input', {
    id: 'gateEmailInput',
    type: 'email',
    placeholder: 'teacher@school.edu',
    autocomplete: 'email'
  });
  const gateCodeInput = el('input', {
    id: 'gateCodeInput',
    type: 'text',
    placeholder: 'XXXX-XXXX',
    maxlength: '12',
    autocomplete: 'one-time-code'
  });
  const btnVerifyCode = el('button', {
    id: 'btnVerifyCode',
    className: 'btn btn-primary',
    type: 'button',
    text: 'Verify Access Code'
  });
  const linkGateSignup = el('a', {
    id: 'linkGateSignup',
    className: 'auth-footer-link',
    href: '/classroom/voting/signup',
    text: "Don't have an invite yet? Sign up for free →"
  });

  const regConfirmedNotice = el('p', {
    id: 'regConfirmedNotice',
    className: 'auth-notice hidden',
    role: 'status',
    text: ''
  });

  const registerInviteGate = el('div', { id: 'registerInviteGate', className: 'auth-step' }, [
    regConfirmedNotice,
    el('p', {
      className: 'muted-text',
      text: 'Enter the email and access code from your Show of Hands confirmation email to unlock account creation.'
    }),
    el('label', { className: 'field-label', for: 'gateEmailInput', text: 'Email Address' }),
    gateEmailInput,
    el('label', { className: 'field-label', for: 'gateCodeInput', text: 'Access Code' }),
    gateCodeInput,
    btnVerifyCode,
    el('p', { className: 'auth-footer-callout' }, [linkGateSignup])
  ]);

  const btnVerifyAgain = el('button', {
    id: 'btnVerifyAgain',
    className: 'btn btn-primary',
    type: 'button',
    text: 'Verify Again'
  });
  const linkPendingSignup = el('a', {
    id: 'linkPendingSignup',
    className: 'btn btn-ghost',
    href: '/classroom/voting/signup',
    text: 'Sign Up Again →'
  });
  const btnShowCodeGate = el('button', {
    id: 'btnShowCodeGate',
    className: 'btn btn-ghost',
    type: 'button',
    text: 'Enter Email & Access Code'
  });

  const registerPendingWrap = el('div', { id: 'registerPendingWrap', className: 'auth-step hidden' }, [
    el('p', {
      className: 'auth-notice',
      text: 'Almost there! Click the confirmation link in your Show of Hands email first, then click Verify Again.'
    }),
    el('div', { className: 'auth-actions-row' }, [
      btnVerifyAgain,
      btnShowCodeGate,
      linkPendingSignup
    ])
  ]);

  const registerErrorMsg = el('p', { id: 'registerErrorMsg', className: 'error-text hidden' });
  const linkErrorSignup = el('a', {
    id: 'linkErrorSignup',
    className: 'auth-footer-link',
    href: '/classroom/voting/signup',
    text: 'Sign up for free on Show of Hands →'
  });
  const registerErrorWrap = el('div', { id: 'registerErrorWrap', className: 'auth-step hidden' }, [
    registerErrorMsg,
    el('p', { className: 'muted-text', style: 'margin:0;' }, [linkErrorSignup])
  ]);

  const regEmailInput = el('input', {
    id: 'regEmailInput',
    className: 'auth-input-locked',
    type: 'email',
    readOnly: true,
    autocomplete: 'email'
  });
  const regPasswordInput = el('input', {
    id: 'regPasswordInput',
    type: 'password',
    placeholder: 'Password (min 8 characters)',
    autocomplete: 'new-password'
  });
  const btnRegisterSubmit = el('button', {
    id: 'btnRegisterSubmit',
    className: 'btn btn-success',
    type: 'button',
    text: 'Create Account & Open Console'
  });
  const btnRegisterGoogle = el('button', {
    id: 'btnRegisterGoogle',
    className: 'btn btn-primary auth-google-btn',
    type: 'button',
    text: 'Continue with Google'
  });
  const registerStatusMsg = el('p', { id: 'registerStatusMsg', className: 'muted-text hidden' });
  const linkRegisterHost = el('a', {
    id: 'linkRegisterHost',
    className: 'auth-footer-link hidden',
    href: '/classroom/voting/host',
    text: 'Go to Instructor Sign In →'
  });
  const registerFormErrorMsg = el('p', { id: 'registerFormErrorMsg', className: 'error-text hidden' });

  const registerAccountFormWrap = el('div', { id: 'registerAccountFormWrap', className: 'auth-step hidden' }, [
    el('label', { className: 'field-label', for: 'regEmailInput', text: 'Verified Teacher Email' }),
    regEmailInput,
    el('label', { className: 'field-label', for: 'regPasswordInput', text: 'Create Password' }),
    regPasswordInput,
    btnRegisterSubmit,
    el('div', { className: 'auth-divider' }, [el('span', { text: 'or' })]),
    btnRegisterGoogle,
    registerStatusMsg,
    linkRegisterHost,
    registerFormErrorMsg
  ]);

  const card = el('section', { className: 'card auth-gate-card' }, [
    el('div', { className: 'auth-gate-header' }, [
      el('div', { className: 'brand-lockup' }, [
        el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 44, height: 44, className: 'brand-logo-md' }),
        el('div', {}, [
          el('h1', { style: 'margin:0;font-size:1.3rem;', text: 'Show of Hands — Complete Account Setup' }),
          el('p', { className: 'muted-text', style: 'margin:4px 0 0;font-weight:400;', text: 'Verify your newsletter invite to unlock your instructor console.' })
        ])
      ])
    ]),
    registerCheckingMsg,
    registerErrorWrap,
    registerPendingWrap,
    registerInviteGate,
    registerAccountFormWrap
  ]);

  const main = el('main', { id: 'registerGate', className: 'auth-gate-wrap' }, [card]);
  rootEl.appendChild(main);

  return {
    main, card, registerCheckingMsg,
    registerInviteGate, regConfirmedNotice, gateEmailInput, gateCodeInput, btnVerifyCode, linkGateSignup,
    registerPendingWrap, btnVerifyAgain, btnShowCodeGate, linkPendingSignup,
    registerErrorWrap, registerErrorMsg, linkErrorSignup,
    registerAccountFormWrap, regEmailInput, regPasswordInput,
    btnRegisterSubmit, btnRegisterGoogle, registerStatusMsg, linkRegisterHost, registerFormErrorMsg
  };
}
