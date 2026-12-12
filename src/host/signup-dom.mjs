/** DOM builder for the Show of Hands free teacher newsletter signup page. */
import { getBrandLogoUrl, initClassroomTheme } from '../shared/theme.mjs';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (['id', 'type', 'name', 'placeholder', 'value', 'for', 'maxlength', 'autocomplete'].includes(k)) {
      if (k === 'for' || k === 'maxlength') node.setAttribute(k, v);
      else node[k] = v;
      if (k === 'name' || k === 'type') node.setAttribute(k, v);
    } else if (k === 'required') {
      node.required = Boolean(v);
      if (v) node.setAttribute('required', '');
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

export function buildSignupDom(rootEl) {
  initClassroomTheme();
  rootEl.replaceChildren();

  const seatStatusBadge = el('span', {
    id: 'seatStatusBadge',
    className: 'badge',
    text: 'BETA SEATS: -- / 100 CLAIMED'
  });

  const linkGoToHost = el('a', {
    id: 'linkGoToHost',
    className: 'auth-footer-link',
    href: '/classroom/voting/host',
    text: 'Sign In →'
  });

  const btnRevealSignupForm = el('button', {
    id: 'btnRevealSignupForm',
    className: 'btn btn-primary signup-cta-btn',
    type: 'button',
    text: 'Sign up for our newsletter to use Show of Hands for free.'
  });

  const signupFullNotice = el('p', {
    id: 'signupFullNotice',
    className: 'auth-notice hidden',
    text: 'Beta Full (100/100 members) — New signups are currently paused.'
  });

  const signupNameInput = el('input', {
    id: 'signupNameInput',
    name: 'name',
    type: 'text',
    required: true,
    maxlength: '120',
    placeholder: 'Your full name',
    autocomplete: 'name'
  });

  const signupEmailInput = el('input', {
    id: 'signupEmailInput',
    name: 'email',
    type: 'email',
    required: true,
    placeholder: 'teacher@school.edu',
    autocomplete: 'email'
  });

  const signupHpInput = el('input', {
    id: 'signupHpInput',
    name: 'hp',
    type: 'text',
    className: 'hidden',
    tabindex: '-1',
    autocomplete: 'off',
    'aria-hidden': 'true'
  });

  const interestAiCheckbox = el('input', {
    id: 'interestAiCheckbox',
    type: 'checkbox',
    name: 'AI',
    className: 'signup-interest-input'
  });

  const interestTravelCheckbox = el('input', {
    id: 'interestTravelCheckbox',
    type: 'checkbox',
    name: 'Travel',
    className: 'signup-interest-input'
  });

  const signupInterestsFieldset = el('fieldset', {
    id: 'signupInterestsFieldset',
    className: 'signup-interests'
  }, [
    el('legend', { className: 'signup-interests-legend', text: 'What are you interested in?' }),
    el('div', { className: 'signup-interest-chips' }, [
      el('label', { className: 'signup-interest-chip', for: 'interestAiCheckbox' }, [
        interestAiCheckbox,
        el('span', { text: 'AI' })
      ]),
      el('label', { className: 'signup-interest-chip', for: 'interestTravelCheckbox' }, [
        interestTravelCheckbox,
        el('span', { text: 'Travel' })
      ])
    ]),
    el('p', {
      className: 'helper-caption signup-interests-note',
      text: 'Your free Show of Hands account automatically includes Product updates.'
    })
  ]);

  const btnGoogleSignup = el('button', {
    id: 'btnGoogleSignup',
    className: 'btn btn-primary auth-google-btn',
    type: 'button',
    text: 'Sign up with Google'
  });

  const btnSignupSubmit = el('button', {
    id: 'btnSignupSubmit',
    className: 'btn btn-success',
    type: 'submit',
    text: 'Send My Confirmation & Login Link'
  });

  const signupStatusMsg = el('p', { id: 'signupStatusMsg', className: 'muted-text hidden' });
  const linkOauthOpenConsole = el('a', {
    id: 'linkOauthOpenConsole',
    className: 'btn btn-success hidden',
    href: '/classroom/voting/host',
    text: 'I Confirmed My Email — Open Console →'
  });
  const signupErrorMsg = el('p', { id: 'signupErrorMsg', className: 'error-text hidden' });

  const signupForm = el('form', { id: 'signupForm', className: 'auth-fields' }, [
    el('label', { className: 'field-label', for: 'signupNameInput', text: 'Full Name' }),
    signupNameInput,
    el('label', { className: 'field-label', for: 'signupEmailInput', text: 'School or Personal Email' }),
    signupEmailInput,
    signupHpInput,
    btnSignupSubmit,
    signupStatusMsg,
    linkOauthOpenConsole,
    signupErrorMsg
  ]);

  const signupFormWrap = el('div', { id: 'signupFormWrap', className: 'auth-fields hidden' }, [
    signupInterestsFieldset,
    btnGoogleSignup,
    el('div', { className: 'auth-divider' }, [el('span', { text: 'or with email' })]),
    signupForm
  ]);

  const card = el('section', { className: 'card auth-gate-card' }, [
    el('div', { className: 'auth-gate-header' }, [
      el('div', { className: 'brand-lockup' }, [
        el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 44, height: 44, className: 'brand-logo-md' }),
        el('div', {}, [
          el('h1', { style: 'margin:0;font-size:1.3rem;', text: 'Show of Hands — Free Teacher Sign Up' }),
          el('p', { className: 'muted-text', style: 'margin:4px 0 0;font-weight:400;', text: 'Interactive classroom polling & quizzes.' })
        ])
      ]),
      seatStatusBadge
    ]),
    el('p', {
      className: 'signup-intro',
      text: 'Run 2D opinion grids, live D3 avatar clusters, graded extra-credit quizzes, and persistent rooms & question sets with zero student logins.'
    }),
    el('p', { className: 'auth-footer-callout' }, [
      el('span', { text: 'Already confirmed? ' }),
      linkGoToHost
    ]),
    signupFullNotice,
    el('div', { className: 'signup-cta-wrap' }, [
      btnRevealSignupForm
    ]),
    signupFormWrap
  ]);

  const main = el('main', { id: 'signupGate', className: 'auth-gate-wrap' }, [card]);
  rootEl.appendChild(main);

  return {
    main, card, seatStatusBadge, linkGoToHost,
    btnRevealSignupForm, signupFullNotice, signupFormWrap, signupForm,
    signupNameInput, signupEmailInput, signupHpInput,
    signupInterestsFieldset, interestAiCheckbox, interestTravelCheckbox,
    btnGoogleSignup, btnSignupSubmit, signupStatusMsg, linkOauthOpenConsole, signupErrorMsg
  };
}
