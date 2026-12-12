import test from 'node:test';
import assert from 'node:assert/strict';
import { initSignupApp } from '../src/host/signup-app.mjs';
import { initRegisterApp } from '../src/host/register-app.mjs';

function createDomEnv(search = '') {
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
      this.disabled = false; this.readOnly = false;
      this.classList = new FakeClassList(this);
    }
    focus() { if (globalThis.document) globalThis.document.activeElement = this; }
    reset() { this.findAll((n) => n.tagName === 'INPUT').forEach((i) => { i.value = ''; i.checked = false; }); }
    get className() { return this._cls; }
    set className(v) { this._cls = String(v ?? ''); }
    setAttribute(k, v) { const s = String(v); this.attrs.set(k, s); if (k === 'id') this.id = s; if (k === 'class') this._cls = s; }
    getAttribute(k) { return k === 'id' ? this.id : (k === 'class' ? this._cls : (this.attrs.get(k) ?? null)); }
    appendChild(c) { this.children.push(c); return c; }
    replaceChildren(...nodes) { this.children = nodes.filter(Boolean); }
    addEventListener(t, fn) { this.listeners.set(t, [...(this.listeners.get(t) || []), fn]); }
    async dispatch(t, evt = {}) { for (const fn of this.listeners.get(t) || []) await fn({ target: this, preventDefault() {}, ...evt }); }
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
  const assignedUrls = [];
  const prev = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage, APP_CONFIG: globalThis.APP_CONFIG, fetch: globalThis.fetch };
  const store = new Map();
  globalThis.document = {
    body, documentElement: { dataset: {} }, activeElement: null,
    createElement: (t) => new FakeEl(t), createElementNS: (_ns, t) => new FakeEl(t),
    getElementById: (id) => body.querySelector(`#${id}`)
  };
  globalThis.window = {
    location: { origin: 'https://www.saintfacetious.com', pathname: '/classroom/voting/signup', search, href: '', assign: (u) => { assignedUrls.push(u); } },
    reload: () => {}
  };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' };
  return {
    root: body, assignedUrls,
    restore: () => Object.entries(prev).forEach(([k, v]) => { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; })
  };
}

test('initSignupApp renders form + interests visible on load, enforces beta-full disable, validates, and POSTs /api/subscribe', async () => {
  const env = createDomEnv();
  try {
    const subscribeCalls = [];
    let releaseFetch = null;
    let nextOk = true;
    globalThis.fetch = async (url, init) => {
      if (url === '/api/subscribe') {
        subscribeCalls.push({ headers: init.headers, body: JSON.parse(init.body) });
        if (nextOk) {
          await new Promise((r) => { releaseFetch = r; });
          return { ok: true, status: 200, json: async () => ({ ok: true, message: 'Confirmation link sent!' }) };
        }
        return { ok: false, status: 400, json: async () => ({ ok: false, error: 'Already subscribed or invalid email.' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const openMount = document.createElement('div');
    env.root.appendChild(openMount);
    const openSb = { rpc: async (fn) => (fn === 'get_classroom_seat_status' ? { data: { seats_taken: 14, seats_max: 100, is_full: false }, error: null } : { data: null, error: null }) };
    await initSignupApp({ createSupabaseClient: () => openSb, rootEl: openMount });

    assert.equal(openMount.querySelectorAll('main').length, 1);
    assert.equal(openMount.querySelectorAll('aside').length, 0);
    assert.equal(openMount.querySelector('#seatStatusBadge').textContent, 'BETA SEATS: 14 / 100 CLAIMED');
    assert.equal(openMount.querySelector('#linkGoToHost').getAttribute('href'), '/classroom/voting/host');
    assert.equal(openMount.querySelector('#signupSectionHeading').textContent, 'Sign up for our newsletter to use Show of Hands for free.');
    assert.equal(openMount.querySelector('#signupFormWrap').classList.contains('hidden'), false);
    assert.equal(openMount.querySelector('#btnRevealSignupForm'), null);

    // Interest fieldset & Google button render inside #signupFormWrap above #signupForm
    const wrapChildren = openMount.querySelector('#signupFormWrap').children;
    const fieldsetIdx = wrapChildren.findIndex((n) => n.id === 'signupInterestsFieldset');
    const googleIdx = wrapChildren.findIndex((n) => n.id === 'btnGoogleSignup');
    const formIdx = wrapChildren.findIndex((n) => n.id === 'signupForm');
    assert.ok(fieldsetIdx >= 0 && fieldsetIdx < googleIdx && googleIdx < formIdx);
    assert.equal(openMount.querySelector('.signup-interests-legend').textContent, 'What are you interested in?');
    assert.match(openMount.querySelector('.signup-interests-note').textContent, /Product updates/);
    const aiBox = openMount.querySelector('#interestAiCheckbox');
    const travelBox = openMount.querySelector('#interestTravelCheckbox');
    assert.equal(aiBox.getAttribute('type'), 'checkbox');
    assert.equal(aiBox.getAttribute('name'), 'AI');
    assert.equal(travelBox.getAttribute('type'), 'checkbox');
    assert.equal(travelBox.getAttribute('name'), 'Travel');

    // Validation blocks bad input
    openMount.querySelector('#signupNameInput').value = '  ';
    openMount.querySelector('#signupEmailInput').value = 'bad-email';
    await openMount.querySelector('#signupForm').dispatch('submit');
    assert.equal(subscribeCalls.length, 0);
    assert.match(openMount.querySelector('#signupErrorMsg').textContent, /name/i);

    // Valid submit + double-submit guard + topic flags
    openMount.querySelector('#signupNameInput').value = 'Prof. Ada';
    openMount.querySelector('#signupEmailInput').value = 'ada@school.edu';
    aiBox.checked = true;
    const p1 = openMount.querySelector('#signupForm').dispatch('submit');
    const p2 = openMount.querySelector('#signupForm').dispatch('submit');
    assert.equal(subscribeCalls.length, 1);
    assert.equal(openMount.querySelector('#btnSignupSubmit').disabled, true);
    releaseFetch();
    await Promise.all([p1, p2]);
    assert.equal(subscribeCalls.length, 1);
    assert.equal(subscribeCalls[0].headers['Content-Type'], 'application/json');
    assert.deepEqual(subscribeCalls[0].body, {
      name: 'Prof. Ada', email: 'ada@school.edu', hp: '', type: 'show-of-hands',
      Releases: true, AI: true, Travel: false
    });
    assert.equal(openMount.querySelector('#signupStatusMsg').textContent, 'Confirmation link sent!');

    // Error response
    nextOk = false;
    openMount.querySelector('#signupNameInput').value = 'Prof. Ada';
    openMount.querySelector('#signupEmailInput').value = 'ada@school.edu';
    travelBox.checked = true;
    await openMount.querySelector('#signupForm').dispatch('submit');
    assert.deepEqual(subscribeCalls[1].body, {
      name: 'Prof. Ada', email: 'ada@school.edu', hp: '', type: 'show-of-hands',
      Releases: true, AI: false, Travel: true
    });
    assert.match(openMount.querySelector('#signupErrorMsg').textContent, /Already subscribed/);

    // Beta Full disables submit + interest checkboxes and shows notice
    const fullMount = document.createElement('div');
    env.root.appendChild(fullMount);
    const fullSb = { rpc: async () => ({ data: { seats_taken: 100, seats_max: 100, is_full: true }, error: null }) };
    await initSignupApp({ createSupabaseClient: () => fullSb, rootEl: fullMount });
    assert.equal(fullMount.querySelector('#btnSignupSubmit').disabled, true);
    assert.equal(fullMount.querySelector('#btnGoogleSignup').disabled, true);
    assert.equal(fullMount.querySelector('#interestAiCheckbox').disabled, true);
    assert.equal(fullMount.querySelector('#interestTravelCheckbox').disabled, true);
    assert.equal(fullMount.querySelector('#signupFullNotice').classList.contains('hidden'), false);
    assert.match(fullMount.querySelector('#signupFullNotice').textContent, /Beta Full \(100\/100 members\)/);
  } finally { env.restore(); }
});

test('initRegisterApp gates form until VERIFIED, handles PENDING_CONFIRMATION, 403/NOT_SUBSCRIBED, code gate, signUp fallback, and OAuth', async () => {
  const env = createDomEnv('');
  try {
    const verifyCalls = [];
    const authCalls = [];
    let verifyHandler = async () => ({ ok: true, status: 200, json: async () => ({ status: 'VERIFIED', email: 'prof@school.edu' }) });
    globalThis.fetch = async (url, init) => {
      if (url === '/api/classroom/verify-invite') {
        verifyCalls.push({ headers: init.headers, body: JSON.parse(init.body) });
        return verifyHandler();
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const mkSb = (signUpImpl) => ({
      auth: {
        signUp: signUpImpl,
        signInWithPassword: async (creds) => { authCalls.push({ fn: 'signInWithPassword', ...creds }); return { data: { session: { access_token: 'tok-login' } }, error: null }; },
        signInWithOAuth: async (opts) => { authCalls.push({ fn: 'signInWithOAuth', ...opts }); return { data: {}, error: null }; }
      }
    });

    // Case 1: No ?invite= blocks account form and verifies manual email + accessCode
    const gateMount = document.createElement('div');
    env.root.appendChild(gateMount);
    await initRegisterApp({ createSupabaseClient: () => mkSb(async () => ({})), rootEl: gateMount });
    assert.equal(gateMount.querySelectorAll('main').length, 1);
    assert.equal(gateMount.querySelectorAll('aside').length, 0);
    assert.equal(gateMount.querySelector('#registerInviteGate').classList.contains('hidden'), false);
    assert.equal(gateMount.querySelector('#registerAccountFormWrap').classList.contains('hidden'), true);
    assert.equal(gateMount.querySelector('#regConfirmedNotice').classList.contains('hidden'), true);
    assert.equal(gateMount.querySelector('#regConfirmedNotice').getAttribute('role'), 'status');

    // Case 1b: ?confirmed=1 without ?invite= and NEEDS_CODE unhides #regConfirmedNotice
    globalThis.window.location.search = '?confirmed=1';
    const prevVerifyHandler = verifyHandler;
    verifyHandler = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, status: 'NEEDS_CODE' }) });
    const confMount = document.createElement('div');
    env.root.appendChild(confMount);
    await initRegisterApp({ createSupabaseClient: () => mkSb(async () => ({})), rootEl: confMount });
    assert.equal(confMount.querySelector('#regConfirmedNotice').classList.contains('hidden'), false);
    assert.equal(
      confMount.querySelector('#regConfirmedNotice').textContent,
      "Check your inbox for your 'Welcome to Show of Hands' email and click your personal registration link — or enter your email and 8-character Access Code below. If you can't find it, then check your spam."
    );
    verifyHandler = prevVerifyHandler;
    verifyCalls.length = 0;
    globalThis.window.location.search = '';

    gateMount.querySelector('#gateEmailInput').value = 'prof@school.edu';
    gateMount.querySelector('#gateCodeInput').value = 'ABCD-1234';
    await gateMount.querySelector('#btnVerifyCode').click();
    assert.equal(verifyCalls[0].headers['X-Requested-With'], 'classroom-auth');
    assert.deepEqual(verifyCalls[0].body, { email: 'prof@school.edu', accessCode: 'ABCD-1234' });
    assert.equal(gateMount.querySelector('#registerAccountFormWrap').classList.contains('hidden'), false);
    assert.equal(gateMount.querySelector('#regEmailInput').value, 'prof@school.edu');
    assert.equal(gateMount.querySelector('#regEmailInput').readOnly, true);

    // Case 2: ?invite=tok123 -> PENDING_CONFIRMATION -> btnVerifyAgain -> VERIFIED -> signUp already registered fallback + redirect + OAuth
    globalThis.window.location.search = '?invite=tok123';
    let step = 0;
    verifyHandler = async () => {
      step += 1;
      if (step === 1) return { ok: true, status: 200, json: async () => ({ status: 'PENDING_CONFIRMATION' }) };
      return { ok: true, status: 200, json: async () => ({ status: 'VERIFIED', email: 'verified@school.edu' }) };
    };
    const invMount = document.createElement('div');
    env.root.appendChild(invMount);
    const invSb = mkSb(async (creds) => {
      authCalls.push({ fn: 'signUp', ...creds });
      return { data: { session: null }, error: { message: 'User already registered' } };
    });
    await initRegisterApp({ createSupabaseClient: () => invSb, rootEl: invMount });
    assert.equal(invMount.querySelector('#registerPendingWrap').classList.contains('hidden'), false);
    assert.equal(invMount.querySelector('#registerAccountFormWrap').classList.contains('hidden'), true);

    await invMount.querySelector('#btnVerifyAgain').click();
    assert.deepEqual(verifyCalls.at(-1).body, { invite: 'tok123' });
    assert.equal(invMount.querySelector('#registerAccountFormWrap').classList.contains('hidden'), false);
    assert.equal(invMount.querySelector('#regEmailInput').value, 'verified@school.edu');

    invMount.querySelector('#regPasswordInput').value = 'short';
    await invMount.querySelector('#btnRegisterSubmit').click();
    assert.match(invMount.querySelector('#registerFormErrorMsg').textContent, /8 characters/);

    invMount.querySelector('#regPasswordInput').value = 'validpass123';
    await invMount.querySelector('#btnRegisterSubmit').click();
    assert.ok(authCalls.some((c) => c.fn === 'signUp' && c.email === 'verified@school.edu'));
    assert.ok(authCalls.some((c) => c.fn === 'signInWithPassword' && c.email === 'verified@school.edu'));
    assert.equal(env.assignedUrls[0], '/classroom/voting/host');

    await invMount.querySelector('#btnRegisterGoogle').click();
    const oauth = authCalls.find((c) => c.fn === 'signInWithOAuth');
    assert.equal(oauth.provider, 'google');
    assert.equal(oauth.options.redirectTo, 'https://www.saintfacetious.com/classroom/voting/host');

    // Case 3: NOT_SUBSCRIBED / 403 blocks form and keeps gate accessible
    verifyHandler = async () => ({ ok: false, status: 403, json: async () => ({ status: 'NOT_SUBSCRIBED', error: 'Newsletter required' }) });
    const errMount = document.createElement('div');
    env.root.appendChild(errMount);
    await initRegisterApp({ createSupabaseClient: () => invSb, rootEl: errMount });
    assert.equal(errMount.querySelector('#registerAccountFormWrap').classList.contains('hidden'), true);
    assert.equal(errMount.querySelector('#registerInviteGate').classList.contains('hidden'), false);
    assert.equal(errMount.querySelector('#registerErrorWrap').classList.contains('hidden'), false);
    assert.match(errMount.querySelector('#registerErrorMsg').textContent, /Newsletter required/);
    assert.equal(errMount.querySelector('#linkErrorSignup').getAttribute('href'), '/classroom/voting/signup');
  } finally { env.restore(); }
});
