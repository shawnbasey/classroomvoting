import test from 'node:test';
import assert from 'node:assert/strict';
import { initSignupApp } from '../src/host/signup-app.mjs';
import { initRegisterApp } from '../src/host/register-app.mjs';

function createOauthDomEnv(search = '') {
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
      this.disabled = false; this.readOnly = false; this.classList = new FakeClassList(this);
    }
    focus() { if (globalThis.document) globalThis.document.activeElement = this; }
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
  const lsStore = new Map();
  const ssStore = new Map();
  const prev = {
    document: globalThis.document, window: globalThis.window,
    localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage,
    APP_CONFIG: globalThis.APP_CONFIG, fetch: globalThis.fetch
  };
  globalThis.document = {
    body, documentElement: { dataset: {} }, activeElement: null,
    createElement: (t) => new FakeEl(t), createElementNS: (_ns, t) => new FakeEl(t),
    getElementById: (id) => body.querySelector(`#${id}`)
  };
  globalThis.window = {
    location: { origin: 'https://www.saintfacetious.com', pathname: '/classroom/voting/signup', search, href: '', assign: (u) => { assignedUrls.push(u); } },
    reload: () => {}
  };
  globalThis.localStorage = { getItem: (k) => lsStore.get(k) ?? null, setItem: (k, v) => lsStore.set(k, String(v)) };
  globalThis.sessionStorage = {
    getItem: (k) => ssStore.get(k) ?? null,
    setItem: (k, v) => ssStore.set(k, String(v)),
    removeItem: (k) => ssStore.delete(k)
  };
  globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' };
  return {
    root: body, assignedUrls, ssStore,
    restore: () => Object.entries(prev).forEach(([k, v]) => { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; })
  };
}

test('Google OAuth signup saves interests, redirects to ?oauth=1, auto-subscribes unconfirmed users, and unlocks READY users', async () => {
  const env = createOauthDomEnv('');
  try {
    const oauthCalls = [];
    const fetchCalls = [];
    let accessStatus = 'NEEDS_NEWSLETTER_SUBSCRIPTION';
    let currentSession = null;

    globalThis.fetch = async (url, init) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      fetchCalls.push({ url, headers: init?.headers, body });
      if (url === '/api/classroom/teacher-access') {
        return { ok: true, status: 200, json: async () => ({ ok: true, status: accessStatus }) };
      }
      if (url === '/api/subscribe') {
        return { ok: true, status: 200, json: async () => ({ ok: true, message: "Check your email to confirm your Show of Hands access and receive your login link. If you can't find it, then check your spam." }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const sb = {
      rpc: async () => ({ data: { seats_taken: 5, seats_max: 100, is_full: false }, error: null }),
      auth: {
        getSession: async () => ({ data: { session: currentSession } }),
        signInWithOAuth: async (opts) => { oauthCalls.push(opts); return { data: {}, error: null }; }
      }
    };

    // 1. Clicking Sign up with Google stores interest selections and triggers OAuth redirect (form visible immediately on load)
    const m1 = document.createElement('div');
    env.root.appendChild(m1);
    await initSignupApp({ createSupabaseClient: () => sb, rootEl: m1 });
    assert.equal(m1.querySelector('#signupFormWrap').classList.contains('hidden'), false);
    m1.querySelector('#interestAiCheckbox').checked = true;
    m1.querySelector('#interestTravelCheckbox').checked = false;
    await m1.querySelector('#btnGoogleSignup').click();

    assert.equal(oauthCalls.length, 1);
    assert.equal(oauthCalls[0].provider, 'google');
    assert.equal(oauthCalls[0].options.redirectTo, 'https://www.saintfacetious.com/classroom/voting/signup?oauth=1');
    assert.deepEqual(JSON.parse(env.ssStore.get('soh_oauth_signup')), { AI: true, Travel: false });

    // 2. Returning on ?oauth=1 with active session + NEEDS_NEWSLETTER_SUBSCRIPTION auto-subscribes with saved interests
    globalThis.window.location.search = '?oauth=1';
    currentSession = {
      access_token: 'jwt-google-123',
      user: { email: 'prof.ada@gmail.com', user_metadata: { full_name: 'Prof. Ada' } }
    };
    const m2 = document.createElement('div');
    env.root.appendChild(m2);
    await initSignupApp({ createSupabaseClient: () => sb, rootEl: m2 });

    assert.equal(m2.querySelector('#signupFormWrap').classList.contains('hidden'), false);
    assert.equal(env.ssStore.has('soh_oauth_signup'), false);
    const accessCall = fetchCalls.find((c) => c.url === '/api/classroom/teacher-access');
    assert.equal(accessCall.headers.Authorization, 'Bearer jwt-google-123');
    assert.equal(accessCall.headers['X-Requested-With'], 'classroom-auth');
    const subCall = fetchCalls.find((c) => c.url === '/api/subscribe');
    assert.deepEqual(subCall.body, {
      name: 'Prof. Ada', email: 'prof.ada@gmail.com', hp: '', type: 'show-of-hands',
      Releases: true, AI: true, Travel: false
    });
    assert.match(m2.querySelector('#signupStatusMsg').textContent, /check your spam/);
    assert.equal(m2.querySelector('#linkOauthOpenConsole').classList.contains('hidden'), false);
    assert.equal(m2.querySelector('#linkOauthOpenConsole').getAttribute('href'), '/classroom/voting/host');
    assert.equal(env.assignedUrls.length, 0);

    // 3. Returning on ?oauth=1 when already READY redirects immediately to /classroom/voting/host
    fetchCalls.length = 0;
    accessStatus = 'READY';
    const m3 = document.createElement('div');
    env.root.appendChild(m3);
    await initSignupApp({ createSupabaseClient: () => sb, rootEl: m3 });
    assert.equal(env.assignedUrls[0], '/classroom/voting/host');
    assert.equal(fetchCalls.some((c) => c.url === '/api/subscribe'), false);
  } finally { env.restore(); }
});

test('initRegisterApp ?confirmed=1 auto-redirects READY OAuth session, unlocks password form via {confirmed:true} cookie, or shows notice on NEEDS_CODE', async () => {
  const env = createOauthDomEnv('?confirmed=1');
  try {
    let accessStatus = 'READY';
    let verifyStatus = { ok: true, status: 'NEEDS_CODE' };
    const accessCalls = [];
    const verifyCalls = [];
    globalThis.fetch = async (url, init) => {
      if (url === '/api/classroom/teacher-access') {
        accessCalls.push(init.headers);
        return { ok: true, status: 200, json: async () => ({ ok: true, status: accessStatus }) };
      }
      if (url === '/api/classroom/verify-invite') {
        verifyCalls.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => verifyStatus };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const sb = {
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok-confirmed-1' } } }) }
    };

    const mReady = document.createElement('div');
    env.root.appendChild(mReady);
    await initRegisterApp({ createSupabaseClient: () => sb, rootEl: mReady });
    assert.equal(accessCalls.length, 1);
    assert.equal(accessCalls[0].Authorization, 'Bearer tok-confirmed-1');
    assert.equal(accessCalls[0]['X-Requested-With'], 'classroom-auth');
    assert.equal(env.assignedUrls[0], '/classroom/voting/host');

    // Cookie-verified email user skips Access Code gate and lands directly on Create Password form
    accessStatus = 'NEEDS_NEWSLETTER_SUBSCRIPTION';
    verifyStatus = { ok: true, status: 'VERIFIED', email: 'cookie@school.edu' };
    const mCookie = document.createElement('div');
    env.root.appendChild(mCookie);
    await initRegisterApp({ createSupabaseClient: () => sb, rootEl: mCookie });
    assert.deepEqual(verifyCalls[0], { confirmed: true });
    assert.equal(mCookie.querySelector('#registerInviteGate').classList.contains('hidden'), true);
    assert.equal(mCookie.querySelector('#registerAccountFormWrap').classList.contains('hidden'), false);
    assert.equal(mCookie.querySelector('#regEmailInput').value, 'cookie@school.edu');
    assert.equal(mCookie.querySelector('#regEmailInput').readOnly, true);

    // Cross-device NEEDS_CODE falls back to showing #regConfirmedNotice
    verifyStatus = { ok: true, status: 'NEEDS_CODE' };
    const mFallback = document.createElement('div');
    env.root.appendChild(mFallback);
    await initRegisterApp({ createSupabaseClient: () => sb, rootEl: mFallback });
    assert.equal(env.assignedUrls.length, 1);
    assert.equal(mFallback.querySelector('#registerInviteGate').classList.contains('hidden'), false);
    assert.equal(mFallback.querySelector('#regConfirmedNotice').classList.contains('hidden'), false);
  } finally { env.restore(); }
});
