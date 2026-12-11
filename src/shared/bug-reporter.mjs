/** Floating bug report & feature request modal for ClassPulse pages. */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (['id', 'type', 'placeholder', 'value', 'rows', 'autocomplete'].includes(k)) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

function getFeedbackClientKey() {
  const storageKey = 'classpulse_feedback_key';
  try {
    const existing = globalThis.localStorage?.getItem(storageKey);
    if (existing && existing.length >= 16 && existing.length <= 128) return existing;
  } catch {}
  const generated = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`.padEnd(24, '0');
  try { globalThis.localStorage?.setItem(storageKey, generated); } catch {}
  return generated;
}

function setMsg(node, msg) {
  node.textContent = msg || '';
  node.classList.toggle('hidden', !msg);
}

export function mountBugReporter({ sb, getEmail, rootEl = document.body } = {}) {
  if (!rootEl || !sb?.rpc) return null;
  const existingBtn = rootEl.querySelector?.('#btnOpenBugReport');
  if (existingBtn) return { btnOpen: existingBtn };

  const btnOpen = el('button', {
    id: 'btnOpenBugReport',
    className: 'bug-fab',
    type: 'button',
    text: '🐛 Report Bug'
  });

  const bugModalTitle = el('h2', {
    id: 'bugModalTitle',
    style: 'margin:0 0 8px;font-size:1.1rem;',
    text: 'Report a Bug or Feature Idea'
  });
  const bugKindSelect = el('select', { id: 'bugKindSelect' }, [
    el('option', { value: 'bug', text: 'Bug Report' }),
    el('option', { value: 'feature', text: 'Feature Request' })
  ]);
  const bugDescInput = el('textarea', {
    id: 'bugDescInput',
    rows: 4,
    placeholder: 'Describe the bug or feature idea...'
  });
  const bugEmailInput = el('input', {
    id: 'bugEmailInput',
    type: 'email',
    placeholder: 'Optional contact email'
  });
  const bugHpInput = el('input', {
    id: 'bugHpInput',
    className: 'hidden',
    type: 'text',
    tabindex: '-1',
    autocomplete: 'off',
    'aria-hidden': 'true'
  });
  const bugErrorMsg = el('p', { id: 'bugErrorMsg', className: 'error-text hidden' });
  const bugStatusMsg = el('p', { id: 'bugStatusMsg', className: 'muted-text hidden' });
  const btnCancel = el('button', { id: 'btnCancelBugReport', className: 'btn', type: 'button', text: 'Cancel' });
  const btnSubmit = el('button', { id: 'btnSubmitBugReport', className: 'btn btn-primary', type: 'button', text: 'Send to Admin' });

  const dialog = el('div', {
    className: 'modal-dialog bug-modal-dialog',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'bugModalTitle'
  }, [
    bugModalTitle,
    el('div', { className: 'bug-form-fields' }, [
      el('label', { className: 'field-label', for: 'bugKindSelect', text: 'Type' }),
      bugKindSelect,
      el('label', { className: 'field-label', for: 'bugDescInput', text: 'Description (10–2000 characters)' }),
      bugDescInput,
      el('label', { className: 'field-label', for: 'bugEmailInput', text: 'Email (optional)' }),
      bugEmailInput,
      bugHpInput
    ]),
    bugErrorMsg,
    bugStatusMsg,
    el('div', { className: 'bug-modal-actions' }, [btnCancel, btnSubmit])
  ]);

  const backdrop = el('div', { id: 'bugModalBackdrop', className: 'modal-backdrop hidden' }, [dialog]);
  const region = el('div', {
    className: 'bug-reporter-region',
    role: 'region',
    'aria-label': 'Bug and feature reporter'
  }, [btnOpen, backdrop]);

  let submitInFlight = false;

  function closeModal() {
    if (submitInFlight) return;
    backdrop.classList.add('hidden');
  }

  function openModal() {
    setMsg(bugErrorMsg, '');
    setMsg(bugStatusMsg, '');
    const emailVal = typeof getEmail === 'function' ? String(getEmail() || '').trim() : '';
    if (!bugEmailInput.value && emailVal) bugEmailInput.value = emailVal;
    backdrop.classList.remove('hidden');
    btnCancel.focus?.();
  }

  btnOpen.addEventListener('click', openModal);
  btnCancel.addEventListener('click', closeModal);
  document?.addEventListener?.('keydown', (e) => {
    if (e.key === 'Escape' && !backdrop.classList.contains('hidden')) closeModal();
  });

  btnSubmit.addEventListener('click', async () => {
    if (submitInFlight) return;
    setMsg(bugErrorMsg, '');
    setMsg(bugStatusMsg, '');
    const desc = (bugDescInput.value || '').trim();
    if (desc.length < 10 || desc.length > 2000) {
      setMsg(bugErrorMsg, 'Please enter between 10 and 2000 characters.');
      return;
    }
    const contactEmail = (bugEmailInput.value || '').trim();
    if (contactEmail.length > 254) {
      setMsg(bugErrorMsg, 'Contact email must be 254 characters or fewer.');
      return;
    }

    submitInFlight = true;
    btnSubmit.disabled = true;
    try {
      const { error } = await sb.rpc('submit_feedback_report', {
        p_kind: bugKindSelect.value || 'bug',
        p_description: desc,
        p_contact_email: contactEmail,
        p_page_path: String(globalThis.window?.location?.pathname || '/').slice(0, 200),
        p_client_key: getFeedbackClientKey(),
        p_honeypot: bugHpInput.value || ''
      });
      if (error) {
        setMsg(bugErrorMsg, error.message || 'Unable to submit report.');
        return;
      }
      bugDescInput.value = '';
      setMsg(bugStatusMsg, 'Sent! Thank you for the feedback.');
    } catch (err) {
      setMsg(bugErrorMsg, err?.message || 'Unable to submit report.');
    } finally {
      submitInFlight = false;
      btnSubmit.disabled = false;
    }
  });

  rootEl.appendChild(region);
  return { btnOpen, backdrop, btnCancel, btnSubmit };
}
