import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initHostApp } from '../src/host/host-app.mjs';
import { initAdminApp } from '../src/admin/admin-app.mjs';
import { mountBugReporter } from '../src/shared/bug-reporter.mjs';
import { buildStudentDom } from '../src/student/student-dom.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function createDomEnv() {
  class FakeClassList {
    constructor(el) { this.el = el; }
    _list() { return (this.el._cls || '').split(/\s+/).filter(Boolean); }
    _save(arr) { this.el._cls = [...new Set(arr)].join(' '); }
    add(...names) { this._save([...this._list(), ...names]); }
    remove(...names) { this._save(this._list().filter((c) => !names.includes(c))); }
    contains(name) { return this._list().includes(name); }
    toggle(name, f) { const n = f === undefined ? !this.contains(name) : Boolean(f); if (n) this.add(name); else this.remove(name); return n; }
  }
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.style = {}; this.attrs = new Map();
      this.listeners = new Map(); this._cls = ''; this.id = ''; this.value = ''; this.textContent = '';
      this.disabled = false; this.checked = false;
      this.classList = new FakeClassList(this);
    }
    focus() { if (globalThis.document) globalThis.document.activeElement = this; }
    get className() { return this._cls; }
    set className(v) { this._cls = String(v ?? ''); }
    setAttribute(k, v) { const s = String(v); this.attrs.set(k, s); if (k === 'id') this.id = s; if (k === 'class') this._cls = s; }
    getAttribute(k) { return k === 'id' ? this.id : (k === 'class' ? this._cls : (this.attrs.get(k) ?? null)); }
    appendChild(c) { this.children.push(c); return c; }
    append(...nodes) { for (const n of nodes) if (n) this.children.push(n); }
    replaceChildren(...nodes) { this.children = nodes.filter(Boolean); }
    addEventListener(t, fn) { this.listeners.set(t, [...(this.listeners.get(t) || []), fn]); }
    async dispatch(t, evt = {}) { for (const fn of this.listeners.get(t) || []) await fn({ target: this, ...evt }); }
    click() { return this.dispatch('click'); }
    findAll(pred, out = []) { for (const c of this.children) { if (pred(c)) out.push(c); c.findAll?.(pred, out); } return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      if (sel.startsWith('#')) return this.findAll((n) => n.id === sel.slice(1));
      if (sel.startsWith('.')) return this.findAll((n) => n.classList.contains(sel.slice(1)));
      return this.findAll((n) => n.tagName === sel.toUpperCase());
    }
  }
  const body = new FakeEl('body');
  const mkStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const prev = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage, APP_CONFIG: globalThis.APP_CONFIG, fetch: globalThis.fetch };
  const docListeners = new Map();
  globalThis.document = {
    body, activeElement: null,
    createElement: (t) => new FakeEl(t), createElementNS: (_ns, t) => new FakeEl(t),
    getElementById: (id) => body.querySelector(`#${id}`),
    addEventListener: (t, fn) => docListeners.set(t, [...(docListeners.get(t) || []), fn]),
    dispatchKeydown: async (key) => { for (const fn of docListeners.get('keydown') || []) await fn({ key }); }
  };
  globalThis.window = { location: { origin: 'https://www.saintfacetious.com', pathname: '/classroom/voting', search: '' }, reload: () => {} };
  globalThis.localStorage = mkStore();
  globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' };
  return {
    root: body,
    restore: () => Object.entries(prev).forEach(([k, v]) => { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; })
  };
}

function makeD3() {
  const mk = () => { const f = () => f; f.strength = f.id = f.distance = () => f; return f; };
  return { forceSimulation: () => ({ force() { return this; }, on() { return this; }, stop() {} }), forceX: mk, forceY: mk, forceCollide: mk, forceLink: mk };
}

test('supabase_teacher_auth.sql defines 100-seat cap trigger, RLS, subscription columns, feedback rate limit, and admin guards', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'supabase_teacher_auth.sql'), 'utf8');
  for (const tbl of ['teacher_settings', 'teacher_profiles', 'feedback_reports']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${tbl}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security;`, 'i'));
  }
  assert.ok(!/create policy[\s\S]*on public\.teacher_settings\b/i.test(sql));
  assert.ok(!/create policy[\s\S]*on public\.feedback_reports\b/i.test(sql));
  assert.ok(!/supabase_realtime/i.test(sql));
  for (const col of ['plan_tier', 'subscription_status', 'billing_customer_id', 'current_period_end']) {
    assert.match(sql, new RegExp(`\\b${col}\\b`, 'i'));
  }
  assert.match(sql, /pg_advisory_xact_lock\(948201\)/);
  assert.match(sql, /before insert on auth\.users/i);
  assert.match(sql, /after insert on auth\.users/i);
  assert.match(sql, /facutsciam@gmail\.com/i);
  assert.match(sql, /interval '15 minutes'/i);
  assert.match(sql, /v_recent >= 5/);
  assert.match(sql, /delete from auth\.users where id = p_target_user_id/i);
  assert.match(sql, /p_target_user_id = auth\.uid\(\)/i);
});

test('Host Auth UI is Sign-In only, links to signup, and handles NEEDS_NEWSLETTER_SUBSCRIPTION -> btnCheckAgain -> READY', async () => {
  const env = createDomEnv();
  try {
    const oauthCalls = [];
    const accessCalls = [];
    const rpcs = [];
    let nextStatus = 'NEEDS_NEWSLETTER_SUBSCRIPTION';
    globalThis.fetch = async (url, init) => {
      if (url === '/api/classroom/teacher-access') {
        const body = JSON.parse(init.body);
        accessCalls.push({ auth: init.headers.Authorization, body });
        if (nextStatus === 'NEEDS_NEWSLETTER_SUBSCRIPTION') {
          return { ok: true, status: 200, json: async () => ({ ok: true, status: 'NEEDS_NEWSLETTER_SUBSCRIPTION', email: 'new@school.edu', isAdmin: false }) };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, status: 'READY', email: 'new@school.edu', isAdmin: true, hostKey: 'a'.repeat(64) }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    // Case 1: Beta Full (100/100) Sign-In only, no tabSignUp, linkGoToSignup -> /classroom/voting/signup
    const fullMount = document.createElement('div');
    env.root.appendChild(fullMount);
    const fullSb = {
      auth: {
        getSession: async () => ({ data: { session: null } }),
        signInWithOAuth: async (opts) => { oauthCalls.push(opts); return { data: {}, error: null }; },
        signInWithPassword: async () => ({ data: { session: null }, error: { message: 'Invalid login' } }),
        signUp: async () => { throw new Error('signUp must not run on host sign-in page'); }
      },
      rpc: async (fn) => {
        if (fn === 'get_classroom_seat_status') return { data: { seats_taken: 100, seats_max: 100, signups_open: true, is_full: true }, error: null };
        return { data: [], error: null };
      }
    };
    await initHostApp({ createSupabaseClient: () => fullSb, ...makeD3(), rootEl: fullMount });
    assert.equal(fullMount.querySelector('#seatStatusBadge').textContent, 'BETA SEATS: 100 / 100 CLAIMED');
    assert.equal(fullMount.querySelector('#tabSignUp'), null);
    assert.equal(fullMount.querySelector('#tabSignIn'), null);
    assert.equal(fullMount.querySelector('#newsletterConsentWrap'), null);
    assert.equal(fullMount.querySelector('#newsletterConsentCheckbox'), null);
    assert.equal(fullMount.querySelector('#linkGoToSignup').getAttribute('href'), '/classroom/voting/signup');
    assert.equal(fullMount.querySelector('#authFullNotice').classList.contains('hidden'), false);

    fullMount.querySelector('#authEmailInput').value = 'prof@school.edu';
    fullMount.querySelector('#authPasswordInput').value = 'supersecret123';
    await fullMount.querySelector('#btnEmailAuthSubmit').click();
    assert.match(fullMount.querySelector('#authErrorMsg').textContent, /Invalid login/);

    await fullMount.querySelector('#btnGoogleAuth').click();
    assert.equal(oauthCalls[0].provider, 'google');
    assert.equal(oauthCalls[0].options.redirectTo, 'https://www.saintfacetious.com/classroom/voting/host');

    // Case 2: OAuth session hits NEEDS_NEWSLETTER_SUBSCRIPTION -> btnCheckAgain -> READY
    const openSb = {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'oauth-jwt-token-123456' } } }),
        signInWithPassword: async () => ({ data: { session: { access_token: 'jwt-token-1234567890' } }, error: null }),
        signOut: async () => ({ error: null })
      },
      rpc: async (fn, args) => {
        rpcs.push({ fn, args });
        if (fn === 'get_classroom_seat_status') return { data: { seats_taken: 12, seats_max: 100, signups_open: true, is_full: false }, error: null };
        return { data: [], error: null };
      }
    };
    const oauthMount = document.createElement('div');
    env.root.appendChild(oauthMount);
    await initHostApp({ createSupabaseClient: () => openSb, ...makeD3(), rootEl: oauthMount });
    assert.equal(oauthMount.querySelector('#authStepSignin').classList.contains('hidden'), true);
    assert.equal(oauthMount.querySelector('#authStepNewsletter').classList.contains('hidden'), false);
    assert.equal(oauthMount.querySelector('#linkNewsletterSignup').getAttribute('href'), '/classroom/voting/signup');
    assert.deepEqual(accessCalls[0].body, {});
    assert.equal('subscribeNewsletter' in accessCalls[0].body, false);

    nextStatus = 'READY';
    await oauthMount.querySelector('#btnCheckAgain').click();
    assert.deepEqual(accessCalls.at(-1).body, {});
    assert.ok(rpcs.some((r) => r.fn === 'register_my_teacher_workspace'));
    assert.equal(oauthMount.querySelector('#linkAdminConsole').classList.contains('hidden'), false);
    assert.equal(oauthMount.querySelector('#teacherEmailBadge').textContent, 'new@school.edu');
  } finally { env.restore(); }
});

test('Student footer link + Floating Bug Reporter modal focus, validation, and double-click guard', async () => {
  const env = createDomEnv();
  try {
    const stMount = document.createElement('div');
    const stDom = buildStudentDom(stMount);
    const link = stDom.viewRoom.querySelector('a');
    assert.equal(link?.getAttribute('href'), '/classroom/voting/host');

    const reports = [];
    let releaseRpc = null;
    const sb = {
      rpc: async (fn, args) => {
        if (fn === 'submit_feedback_report') {
          reports.push(args);
          await new Promise((r) => { releaseRpc = r; });
          return { data: 'rep-1', error: null };
        }
        return { data: null, error: null };
      }
    };
    const bugMount = document.createElement('div');
    env.root.appendChild(bugMount);
    mountBugReporter({ sb, getEmail: () => 't@school.edu', rootEl: bugMount });
    const btnOpen = bugMount.querySelector('#btnOpenBugReport');
    const btnCancel = bugMount.querySelector('#btnCancelBugReport');
    const btnSubmit = bugMount.querySelector('#btnSubmitBugReport');

    await btnOpen.click();
    assert.equal(document.activeElement, btnCancel);
    assert.equal(bugMount.querySelector('#bugEmailInput').value, 't@school.edu');

    bugMount.querySelector('#bugDescInput').value = 'short';
    await btnSubmit.click();
    assert.equal(reports.length, 0);
    assert.match(bugMount.querySelector('#bugErrorMsg').textContent, /10 and 2000/);

    bugMount.querySelector('#bugDescInput').value = 'Cluster labels overlap on mobile portrait view.';
    const p1 = btnSubmit.click();
    const p2 = btnSubmit.click();
    assert.equal(reports.length, 1);
    assert.equal(btnSubmit.disabled, true);
    releaseRpc();
    await Promise.all([p1, p2]);
    assert.equal(reports.length, 1);
    assert.equal(reports[0].p_page_path, '/classroom/voting');
    assert.match(bugMount.querySelector('#bugStatusMsg').textContent, /Sent!/);
  } finally { env.restore(); }
});

test('Admin Console rejects non-admin, enforces Lesson 25 modal focus + inFlight guards, toggles signups & feedback', async () => {
  const env = createDomEnv();
  try {
    const nonAdminMount = document.createElement('div');
    env.root.appendChild(nonAdminMount);
    const nonAdminSb = {
      auth: { getSession: async () => ({ data: { session: { user: { email: 'teacher@school.edu' } } } }) },
      rpc: async (fn) => (fn === 'admin_list_teachers' ? { data: null, error: { message: 'Admin access required' } } : { data: [], error: null })
    };
    await initAdminApp({ createSupabaseClient: () => nonAdminSb, rootEl: nonAdminMount });
    assert.equal(nonAdminMount.querySelector('#adminForbiddenCard').classList.contains('hidden'), false);
    assert.match(nonAdminMount.querySelector('#adminForbiddenMsg').textContent, /403 — Owner Admin Access Only/);

    const adminMount = document.createElement('div');
    env.root.appendChild(adminMount);
    let deleteCalls = 0, releaseDelete = null;
    const rpcLog = [];
    const adminSb = {
      auth: { getSession: async () => ({ data: { session: { user: { email: 'facutsciam@gmail.com' } } } }) },
      rpc: async (fn, args) => {
        rpcLog.push({ fn, args });
        if (fn === 'admin_list_teachers') {
          return {
            data: [
              { id: 'u-admin', email: 'facutsciam@gmail.com', role: 'admin', newsletter_verified: true, plan_tier: 'beta_free', room_count: 2, set_count: 3, created_at: '2026-12-01' },
              { id: 'u-t1', email: 'prof@school.edu', role: 'teacher', newsletter_verified: true, plan_tier: 'beta_free', room_count: 1, set_count: 1, created_at: '2026-12-02' }
            ],
            error: null
          };
        }
        if (fn === 'get_classroom_seat_status') return { data: { seats_taken: 2, seats_max: 100, signups_open: true, is_full: false }, error: null };
        if (fn === 'admin_list_feedback') return { data: [{ id: 'f-1', kind: 'bug', page_path: '/classroom', contact_email: 'a@b.com', description: 'Needs dark border', status: 'open', created_at: '2026-12-03' }], error: null };
        if (fn === 'admin_set_signups_open') return { data: { seats_taken: 2, seats_max: 100, signups_open: args.p_open, is_full: !args.p_open }, error: null };
        if (fn === 'admin_delete_teacher' || fn === 'admin_delete_feedback') {
          deleteCalls += 1;
          await new Promise((r) => { releaseDelete = r; });
          return { data: null, error: null };
        }
        return { data: null, error: null };
      }
    };
    await initAdminApp({ createSupabaseClient: () => adminSb, rootEl: adminMount });
    assert.equal(adminMount.querySelector('#adminSeatCountBadge').textContent, 'Seats Claimed: 2 / 100');

    const teacherRows = adminMount.querySelector('#adminTeachersBody').children;
    assert.equal(teacherRows[0].querySelector('button').disabled, true);
    const delTeacherBtn = teacherRows[1].querySelector('button');
    await delTeacherBtn.click();
    assert.equal(document.activeElement, adminMount.querySelector('#btnAdminConfirmCancel'));
    const d1 = adminMount.querySelector('#btnAdminConfirmOk').click();
    const d2 = adminMount.querySelector('#btnAdminConfirmOk').click();
    assert.equal(deleteCalls, 1);
    releaseDelete();
    await Promise.all([d1, d2]);
    assert.equal(deleteCalls, 1);

    await adminMount.querySelector('#btnToggleSignups').click();
    assert.equal(adminMount.querySelector('#btnToggleSignups').textContent, 'Resume Signups');
    const fbBtns = adminMount.querySelector('#adminFeedbackBody').children[0].querySelectorAll('button');
    await fbBtns[0].click();
    assert.ok(rpcLog.some((r) => r.fn === 'admin_set_feedback_status' && r.args.p_status === 'resolved'));
    await fbBtns[1].click();
    assert.equal(document.activeElement, adminMount.querySelector('#btnAdminConfirmCancel'));
    const f1 = adminMount.querySelector('#btnAdminConfirmOk').click();
    const f2 = adminMount.querySelector('#btnAdminConfirmOk').click();
    assert.equal(deleteCalls, 2);
    releaseDelete();
    await Promise.all([f1, f2]);
    assert.equal(deleteCalls, 2);
  } finally { env.restore(); }
});
