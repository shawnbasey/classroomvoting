/** DOM builder for the Show of Hands Owner Admin Console (/classroom/admin). */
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

export function buildAdminDom(rootEl) {
  initClassroomTheme();
  rootEl.replaceChildren();
  const wrap = el('div', { className: 'admin-shell' });

  // 1. Sign-In Card
  const btnAdminGoogleAuth = el('button', {
    id: 'btnAdminGoogleAuth',
    className: 'btn btn-primary auth-google-btn',
    type: 'button',
    text: 'Continue with Google'
  });
  const adminEmailInput = el('input', {
    id: 'adminEmailInput',
    type: 'email',
    placeholder: 'facutsciam@gmail.com',
    autocomplete: 'email'
  });
  const adminPasswordInput = el('input', {
    id: 'adminPasswordInput',
    type: 'password',
    placeholder: 'Password',
    autocomplete: 'current-password'
  });
  const btnAdminEmailSignIn = el('button', {
    id: 'btnAdminEmailSignIn',
    className: 'btn btn-success',
    type: 'button',
    text: 'Sign In'
  });
  const adminAuthError = el('p', { id: 'adminAuthError', className: 'error-text hidden' });
  const adminAuthCard = el('section', { id: 'adminAuthCard', className: 'card auth-gate-card' }, [
    el('div', { className: 'brand-lockup', style: 'margin-bottom:6px;' }, [
      el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 32, height: 32, className: 'brand-logo-sm' }),
      el('h1', { style: 'margin:0;font-size:1.3rem;', text: 'Show of Hands — Admin' })
    ]),
    el('p', { className: 'muted-text', style: 'margin:0 0 12px;', text: 'Sign in with the owner administrator account.' }),
    btnAdminGoogleAuth,
    el('div', { className: 'auth-divider' }, [el('span', { text: 'or with email' })]),
    el('div', { className: 'auth-fields' }, [adminEmailInput, adminPasswordInput, btnAdminEmailSignIn]),
    adminAuthError
  ]);

  // 2. Forbidden Card
  const adminForbiddenMsg = el('p', {
    id: 'adminForbiddenMsg',
    className: 'error-text',
    text: '403 — Owner Admin Access Only (facutsciam@gmail.com)'
  });
  const btnAdminForbiddenSignOut = el('button', {
    id: 'btnAdminForbiddenSignOut',
    className: 'btn',
    type: 'button',
    text: 'Sign Out'
  });
  const adminForbiddenCard = el('section', { id: 'adminForbiddenCard', className: 'card auth-gate-card hidden' }, [
    el('h1', { style: 'margin:0 0 8px;font-size:1.25rem;', text: 'Access Restricted' }),
    adminForbiddenMsg,
    el('div', { style: 'margin-top:12px;display:flex;gap:8px;' }, [
      btnAdminForbiddenSignOut,
      el('a', { className: 'btn btn-ghost', href: '/classroom/voting/host', text: '← Back to Host Console' })
    ])
  ]);

  // 3. Dashboard Shell
  const adminSeatCountBadge = el('span', {
    id: 'adminSeatCountBadge',
    className: 'badge',
    text: 'Seats Claimed: 0 / 100'
  });
  const btnToggleSignups = el('button', {
    id: 'btnToggleSignups',
    className: 'btn btn-warn',
    type: 'button',
    text: 'Pause New Signups'
  });
  const linkBackToHost = el('a', {
    id: 'linkBackToHost',
    className: 'btn btn-ghost',
    href: '/classroom/voting/host',
    text: '← Back to Host Console'
  });
  const btnAdminSignOut = el('button', {
    id: 'btnAdminSignOut',
    className: 'btn btn-ghost',
    type: 'button',
    text: 'Sign Out'
  });

  const adminStatusMsg = el('p', { id: 'adminStatusMsg', className: 'muted-text hidden' });
  const adminErrorMsg = el('p', { id: 'adminErrorMsg', className: 'error-text hidden' });
  const adminTeachersBody = el('tbody', { id: 'adminTeachersBody' });
  const adminFeedbackFilter = el('select', { id: 'adminFeedbackFilter', style: 'width:auto;' }, [
    el('option', { value: 'all', text: 'All' }),
    el('option', { value: 'open', text: 'Open' }),
    el('option', { value: 'resolved', text: 'Resolved' })
  ]);
  const adminFeedbackBody = el('tbody', { id: 'adminFeedbackBody' });

  const adminShell = el('div', { id: 'adminShell', className: 'admin-dashboard hidden' }, [
    el('header', { className: 'card admin-header-card' }, [
      el('div', { className: 'admin-header-row' }, [
        el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 32, height: 32, className: 'brand-logo-sm' }),
        el('h1', { style: 'margin:0;font-size:1.35rem;', text: 'Show of Hands — Admin' }),
        adminSeatCountBadge
      ]),
      el('div', { className: 'admin-header-actions' }, [
        btnToggleSignups,
        linkBackToHost,
        btnAdminSignOut
      ])
    ]),
    adminStatusMsg,
    adminErrorMsg,
    el('section', { className: 'card' }, [
      el('h2', { style: 'margin:0 0 10px;font-size:1.1rem;', text: 'Teacher Accounts' }),
      el('div', { className: 'admin-table-wrap' }, [
        el('table', { id: 'adminTeachersTable', className: 'roster-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Email' }),
              el('th', { text: 'Role' }),
              el('th', { text: 'Newsletter' }),
              el('th', { text: 'Plan' }),
              el('th', { text: 'Rooms' }),
              el('th', { text: 'Sets' }),
              el('th', { text: 'Joined' }),
              el('th', { text: 'Action' })
            ])
          ]),
          adminTeachersBody
        ])
      ])
    ]),
    el('section', { className: 'card' }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;' }, [
        el('h2', { style: 'margin:0;font-size:1.1rem;', text: 'Bug & Feature Inbox' }),
        el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
          el('label', { className: 'muted-text', for: 'adminFeedbackFilter', text: 'Filter:' }),
          adminFeedbackFilter
        ])
      ]),
      el('div', { className: 'admin-table-wrap' }, [
        el('table', { id: 'adminFeedbackTable', className: 'roster-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Kind' }),
              el('th', { text: 'Page' }),
              el('th', { text: 'Contact Email' }),
              el('th', { text: 'Description' }),
              el('th', { text: 'Created' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Actions' })
            ])
          ]),
          adminFeedbackBody
        ])
      ])
    ])
  ]);

  // 4. Confirmation Modal
  const adminConfirmTitle = el('h2', { id: 'adminConfirmTitle', style: 'margin:0 0 8px;', text: 'Confirm Action' });
  const adminConfirmBody = el('p', { id: 'adminConfirmBody', className: 'muted-text', style: 'margin:0 0 16px;' });
  const btnAdminConfirmCancel = el('button', { id: 'btnAdminConfirmCancel', className: 'btn', type: 'button', text: 'Cancel' });
  const btnAdminConfirmOk = el('button', { id: 'btnAdminConfirmOk', className: 'btn btn-danger', type: 'button', text: 'Confirm' });
  const adminConfirmModalBackdrop = el('div', { id: 'adminConfirmModalBackdrop', className: 'modal-backdrop hidden' }, [
    el('div', {
      className: 'modal-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'adminConfirmTitle',
      style: 'max-width:460px;'
    }, [
      adminConfirmTitle,
      adminConfirmBody,
      el('div', { style: 'display:flex;justify-content:flex-end;gap:8px;' }, [btnAdminConfirmCancel, btnAdminConfirmOk])
    ])
  ]);

  wrap.append(adminAuthCard, adminForbiddenCard, adminShell, adminConfirmModalBackdrop);
  rootEl.appendChild(wrap);

  return {
    adminAuthCard, btnAdminGoogleAuth, adminEmailInput, adminPasswordInput, btnAdminEmailSignIn, adminAuthError,
    adminForbiddenCard, adminForbiddenMsg, btnAdminForbiddenSignOut,
    adminShell, adminSeatCountBadge, btnToggleSignups, linkBackToHost, btnAdminSignOut,
    adminStatusMsg, adminErrorMsg, adminTeachersBody, adminFeedbackFilter, adminFeedbackBody,
    adminConfirmModalBackdrop, adminConfirmTitle, adminConfirmBody, btnAdminConfirmCancel, btnAdminConfirmOk
  };
}
