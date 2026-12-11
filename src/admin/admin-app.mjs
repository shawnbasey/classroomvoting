/** Owner Admin Console runtime (/classroom/admin): teacher seats, signups toggle, and feedback inbox. */
import { loadClassroomConfig } from '../shared/config-loader.mjs';
import { mountBugReporter } from '../shared/bug-reporter.mjs';
import { buildAdminDom } from './admin-dom.mjs';

function setMsg(node, msg) {
  if (!node) return;
  node.textContent = msg || '';
  node.classList.toggle('hidden', !msg);
}

function makeCell(text, className = '') {
  const td = document.createElement('td');
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function makeBtn(text, className, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = text;
  btn.addEventListener('click', onClick);
  return btn;
}

function formatDate(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 10);
}

export async function initAdminApp({ createSupabaseClient, rootEl } = {}) {
  const mount = rootEl || document.getElementById('adminApp') || document.body;
  const dom = buildAdminDom(mount);
  const cfg = await loadClassroomConfig();
  const sb = createSupabaseClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  const state = {
    email: '',
    seatStatus: { seats_taken: 0, seats_max: 100, signups_open: true, is_full: false },
    teachers: [],
    feedback: []
  };

  if (globalThis.document?.body) {
    mountBugReporter({ sb, getEmail: () => state.email });
  }

  let confirmInFlight = false;
  let pendingConfirm = null;
  function closeConfirm() {
    if (confirmInFlight) return;
    dom.adminConfirmModalBackdrop.classList.add('hidden');
    pendingConfirm = null;
  }
  function openConfirm({ title, body, confirmText, onConfirm }) {
    if (confirmInFlight) return;
    dom.adminConfirmTitle.textContent = title;
    dom.adminConfirmBody.textContent = body;
    dom.btnAdminConfirmOk.textContent = confirmText;
    pendingConfirm = onConfirm;
    dom.adminConfirmModalBackdrop.classList.remove('hidden');
    dom.btnAdminConfirmCancel.focus?.();
  }
  dom.btnAdminConfirmCancel.addEventListener('click', closeConfirm);
  document?.addEventListener?.('keydown', (e) => {
    if (e.key === 'Escape' && !dom.adminConfirmModalBackdrop.classList.contains('hidden')) closeConfirm();
  });
  dom.btnAdminConfirmOk.addEventListener('click', async () => {
    if (confirmInFlight || !pendingConfirm) return;
    confirmInFlight = true;
    dom.btnAdminConfirmOk.disabled = true;
    try {
      await pendingConfirm();
    } finally {
      confirmInFlight = false;
      dom.btnAdminConfirmOk.disabled = false;
      dom.adminConfirmModalBackdrop.classList.add('hidden');
      pendingConfirm = null;
    }
  });

  function renderTeachers() {
    dom.adminTeachersBody.replaceChildren();
    if (state.teachers.length === 0) {
      const tr = document.createElement('tr');
      const td = makeCell('No teacher accounts found.', 'muted-text');
      td.colSpan = 8;
      tr.appendChild(td);
      dom.adminTeachersBody.appendChild(tr);
      return;
    }
    for (const row of state.teachers) {
      const tr = document.createElement('tr');
      const actionTd = document.createElement('td');
      const delBtn = makeBtn('Delete Account', 'btn btn-danger', () => {
        if (row.role === 'admin') return;
        openConfirm({
          title: 'Delete Teacher Account?',
          body: `Delete ${row.email} and all of their rooms and saved question sets? This cannot be undone.`,
          confirmText: 'Delete Account',
          onConfirm: async () => {
            setMsg(dom.adminErrorMsg, '');
            const { error } = await sb.rpc('admin_delete_teacher', { p_target_user_id: row.id });
            if (error) { setMsg(dom.adminErrorMsg, error.message); return; }
            setMsg(dom.adminStatusMsg, `Deleted account ${row.email}.`);
            await loadDashboard();
          }
        });
      });
      if (row.role === 'admin') delBtn.disabled = true;
      actionTd.appendChild(delBtn);

      tr.append(
        makeCell(row.email || ''),
        makeCell(row.role || 'teacher'),
        makeCell(row.newsletter_verified ? 'Verified' : 'Pending'),
        makeCell(row.plan_tier || 'beta_free'),
        makeCell(String(row.room_count ?? 0)),
        makeCell(String(row.set_count ?? 0)),
        makeCell(formatDate(row.created_at)),
        actionTd
      );
      dom.adminTeachersBody.appendChild(tr);
    }
  }

  let statusInFlight = false;
  function renderFeedback() {
    dom.adminFeedbackBody.replaceChildren();
    const filterVal = dom.adminFeedbackFilter.value || 'all';
    const rows = state.feedback.filter((r) => filterVal === 'all' || r.status === filterVal);
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = makeCell('No feedback reports matching this filter.', 'muted-text');
      td.colSpan = 7;
      tr.appendChild(td);
      dom.adminFeedbackBody.appendChild(tr);
      return;
    }
    for (const row of rows) {
      const tr = document.createElement('tr');
      const nextStatus = row.status === 'resolved' ? 'open' : 'resolved';
      const toggleBtn = makeBtn(
        row.status === 'resolved' ? 'Reopen' : 'Resolve',
        'btn',
        async () => {
          if (statusInFlight) return;
          statusInFlight = true;
          toggleBtn.disabled = true;
          try {
            setMsg(dom.adminErrorMsg, '');
            const { error } = await sb.rpc('admin_set_feedback_status', { p_report_id: row.id, p_status: nextStatus });
            if (error) { setMsg(dom.adminErrorMsg, error.message); return; }
            await loadDashboard();
          } finally {
            statusInFlight = false;
            toggleBtn.disabled = false;
          }
        }
      );
      const delBtn = makeBtn('Delete', 'btn btn-danger', () => {
        openConfirm({
          title: 'Delete Feedback Report?',
          body: 'Permanently delete this bug/feature report from the inbox?',
          confirmText: 'Delete Report',
          onConfirm: async () => {
            setMsg(dom.adminErrorMsg, '');
            const { error } = await sb.rpc('admin_delete_feedback', { p_report_id: row.id });
            if (error) { setMsg(dom.adminErrorMsg, error.message); return; }
            setMsg(dom.adminStatusMsg, 'Deleted feedback report.');
            await loadDashboard();
          }
        });
      });
      const actionsTd = document.createElement('td');
      actionsTd.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
      actionsTd.append(toggleBtn, delBtn);

      tr.append(
        makeCell(String(row.kind || 'bug').toUpperCase()),
        makeCell(row.page_path || '/'),
        makeCell(row.contact_email || '—'),
        makeCell(row.description || ''),
        makeCell(formatDate(row.created_at)),
        makeCell(row.status || 'open'),
        actionsTd
      );
      dom.adminFeedbackBody.appendChild(tr);
    }
  }

  function renderDashboard() {
    const taken = state.seatStatus.seats_taken ?? 0;
    const max = state.seatStatus.seats_max ?? 100;
    const open = state.seatStatus.signups_open !== false;
    dom.adminSeatCountBadge.textContent = `Seats Claimed: ${taken} / ${max}`;
    dom.btnToggleSignups.textContent = open ? 'Pause New Signups' : 'Resume Signups';
    dom.btnToggleSignups.className = `btn ${open ? 'btn-warn' : 'btn-success'}`;
    renderTeachers();
    renderFeedback();
  }

  async function loadDashboard() {
    const [teachersRes, seatRes, feedbackRes] = await Promise.all([
      sb.rpc('admin_list_teachers'),
      sb.rpc('get_classroom_seat_status'),
      sb.rpc('admin_list_feedback')
    ]);
    if (teachersRes?.error) {
      dom.adminAuthCard.classList.add('hidden');
      dom.adminShell.classList.add('hidden');
      dom.adminForbiddenCard.classList.remove('hidden');
      dom.adminForbiddenMsg.textContent = '403 — Owner Admin Access Only (facutsciam@gmail.com)';
      return false;
    }
    dom.adminAuthCard.classList.add('hidden');
    dom.adminForbiddenCard.classList.add('hidden');
    dom.adminShell.classList.remove('hidden');
    state.teachers = Array.isArray(teachersRes?.data) ? teachersRes.data : [];
    if (seatRes?.data && typeof seatRes.data === 'object') state.seatStatus = seatRes.data;
    state.feedback = Array.isArray(feedbackRes?.data) ? feedbackRes.data : [];
    renderDashboard();
    return true;
  }

  let toggleInFlight = false;
  dom.btnToggleSignups.addEventListener('click', async () => {
    if (toggleInFlight) return;
    toggleInFlight = true;
    dom.btnToggleSignups.disabled = true;
    try {
      setMsg(dom.adminErrorMsg, '');
      const nextOpen = !(state.seatStatus.signups_open !== false);
      const { data, error } = await sb.rpc('admin_set_signups_open', { p_open: nextOpen });
      if (error) { setMsg(dom.adminErrorMsg, error.message); return; }
      if (data && typeof data === 'object') state.seatStatus = data;
      setMsg(dom.adminStatusMsg, nextOpen ? 'New teacher signups resumed.' : 'New teacher signups paused.');
      renderDashboard();
    } finally {
      toggleInFlight = false;
      dom.btnToggleSignups.disabled = false;
    }
  });

  dom.adminFeedbackFilter.addEventListener('change', renderFeedback);

  async function signOut() {
    await sb.auth?.signOut?.().catch(() => {});
    window.location.reload();
  }
  dom.btnAdminSignOut.addEventListener('click', signOut);
  dom.btnAdminForbiddenSignOut.addEventListener('click', signOut);

  let authInFlight = false;
  dom.btnAdminGoogleAuth.addEventListener('click', async () => {
    if (authInFlight) return;
    authInFlight = true;
    setMsg(dom.adminAuthError, '');
    try {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/classroom/admin` }
      });
      if (error) setMsg(dom.adminAuthError, error.message);
    } finally {
      authInFlight = false;
    }
  });

  dom.btnAdminEmailSignIn.addEventListener('click', async () => {
    if (authInFlight) return;
    setMsg(dom.adminAuthError, '');
    const email = (dom.adminEmailInput.value || '').trim();
    const password = dom.adminPasswordInput.value || '';
    if (!email || !password) { setMsg(dom.adminAuthError, 'Email and password are required.'); return; }
    authInFlight = true;
    dom.btnAdminEmailSignIn.disabled = true;
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { setMsg(dom.adminAuthError, error.message); return; }
      state.email = data?.session?.user?.email || email;
      await loadDashboard();
    } finally {
      authInFlight = false;
      dom.btnAdminEmailSignIn.disabled = false;
    }
  });

  const { data: sessionData } = (await sb.auth?.getSession?.()) || {};
  if (sessionData?.session) {
    state.email = sessionData.session.user?.email || '';
    await loadDashboard();
  }
}
