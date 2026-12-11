import test from 'node:test';
import assert from 'node:assert/strict';
import { attachQrDrag, clampQrPosition } from '../src/host/host-qr-drag.mjs';
import { renderRosterModal, syncCorrectSelectOptions } from '../src/host/host-mcq-roster.mjs';
import { initHostApp } from '../src/host/host-app.mjs';
import { initStudentApp } from '../src/student/student-app.mjs';
import { loadHostAccessKey } from '../src/shared/config-loader.mjs';

function createFakeDomEnv() {
  class FakeClassList {
    constructor(el) { this.el = el; }
    _list() { return (this.el._cls || '').split(/\s+/).filter(Boolean); }
    _save(arr) { this.el._cls = [...new Set(arr)].join(' '); }
    add(...names) { this._save([...this._list(), ...names]); }
    remove(...names) { this._save(this._list().filter((c) => !names.includes(c))); }
    contains(name) { return this._list().includes(name); }
    toggle(name, f) { const next = f === undefined ? !this.contains(name) : Boolean(f); if (next) this.add(name); else this.remove(name); return next; }
  }
  class FakeElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.style = {}; this.attrs = new Map();
      this.listeners = new Map(); this._cls = ''; this.id = ''; this.value = ''; this.textContent = '';
      this.rect = { left: 0, top: 0, width: 800, height: 520 }; this.classList = new FakeClassList(this);
    }
    get className() { return this._cls; }
    set className(v) { this._cls = String(v ?? ''); }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { const val = String(v); this.attrs.set(k, val); if (k === 'id') this.id = val; if (k === 'class') this._cls = val; }
    getAttribute(k) { return k === 'id' ? this.id : (k === 'class' ? this._cls : (this.attrs.get(k) ?? null)); }
    appendChild(c) { this.children.push(c); return c; }
    append(...nodes) { for (const n of nodes) if (n) this.children.push(n); }
    prepend(...nodes) { this.children.unshift(...nodes.filter(Boolean)); }
    insertBefore(n, ref) { const i = this.children.indexOf(ref); if (i === -1) this.children.push(n); else this.children.splice(i, 0, n); }
    replaceChildren(...nodes) { this.children = nodes.filter(Boolean); }
    addEventListener(type, fn) { this.listeners.set(type, [...(this.listeners.get(type) || []), fn]); }
    async dispatch(type, evt = {}) { for (const fn of this.listeners.get(type) || []) await fn({ target: this, ...evt }); }
    click() { return this.dispatch('click'); }
    getBoundingClientRect() { return this.rect; }
    setPointerCapture() {}
    releasePointerCapture() {}
    findAll(pred, out = []) { for (const c of this.children) { if (pred(c)) out.push(c); c.findAll?.(pred, out); } return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      if (sel.startsWith('#')) return this.findAll((n) => n.id === sel.slice(1));
      if (sel.startsWith('.')) return this.findAll((n) => n.classList.contains(sel.slice(1)));
      return this.findAll((n) => n.tagName === sel.toUpperCase());
    }
  }

  const body = new FakeElement('body');
  const winListeners = new Map();
  const makeStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const prev = { document: globalThis.document, window: globalThis.window, sessionStorage: globalThis.sessionStorage, localStorage: globalThis.localStorage, APP_CONFIG: globalThis.APP_CONFIG };
  globalThis.document = { body, hidden: false, createElement: (t) => new FakeElement(t), createElementNS: (_ns, t) => new FakeElement(t), getElementById: (id) => body.querySelector(`#${id}`), addEventListener: () => {} };
  globalThis.window = {
    location: { origin: 'https://classpulse.test', search: '' },
    addEventListener: (t, fn) => winListeners.set(t, [...(winListeners.get(t) || []), fn]),
    dispatchResize: async () => { for (const fn of winListeners.get('resize') || []) await fn(); }, reload: () => {}
  };
  globalThis.sessionStorage = makeStorage();
  globalThis.localStorage = makeStorage();
  globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' };
  return { root: body, restore: () => Object.entries(prev).forEach(([k, v]) => { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }) };
}

function makeFakeD3() {
  const mk = () => { const f = () => f; f.strength = f.id = f.distance = () => f; return f; };
  return { forceSimulation: () => ({ force() { return this; }, on() { return this; }, stop() {} }), forceX: mk, forceY: mk, forceCollide: mk, forceLink: mk };
}

function makeFakeSupabase({ tables, onRpc }) {
  const makeQuery = (table) => {
    const filters = [];
    const q = {
      select: () => q,
      eq: (col, val) => { filters.push((r) => r[col] === val); return q; },
      in: (col, vals) => { filters.push((r) => vals.includes(r[col])); return q; },
      order: () => q,
      maybeSingle: async () => ({ data: (tables[table] || []).find((r) => filters.every((f) => f(r))) || null, error: null }),
      then: (res) => res({ data: (tables[table] || []).filter((r) => filters.every((f) => f(r))), error: null })
    };
    return q;
  };
  return {
    from: (table) => makeQuery(table),
    rpc: (name, args) => onRpc(name, args),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {}
  };
}

test('clampQrPosition & attachQrDrag drag, clamp inside stage, and re-clamp on resize', async () => {
  const env = createFakeDomEnv();
  try {
    assert.deepEqual(clampQrPosition(-50, 999, 170, 200, 800, 500), { x: 8, y: 292 });
    const stage = document.createElement('div');
    stage.rect = { left: 100, top: 50, width: 600, height: 400 };
    const qr = document.createElement('div');
    qr.rect = { left: 500, top: 200, width: 150, height: 180 };

    attachQrDrag(qr, stage);
    assert.equal(qr.children[0].className, 'qr-drag-handle');
    await qr.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 520, clientY: 220 });
    assert.equal(qr.classList.contains('dragging'), true);
    await qr.dispatch('pointermove', { clientX: 1200, clientY: -200 });
    assert.equal(qr.style.left, '442px');
    assert.equal(qr.style.top, '8px');
    assert.equal(qr.style.right, 'auto');
    await qr.dispatch('pointerup', { pointerId: 1 });
    assert.equal(qr.classList.contains('dragging'), false);

    stage.rect = { left: 100, top: 50, width: 320, height: 260 };
    await window.dispatchResize();
    assert.equal(qr.style.left, '162px');
  } finally { env.restore(); }
});

test('initHostApp clears MCQ inputs on save success and preserves them on RPC error', async () => {
  const env = createFakeDomEnv();
  try {
    const mount = document.createElement('div');
    env.root.appendChild(mount);
    const tables = { participants: [{ id: 'p1', session_id: 's1', name: 'Ada', avatar: '🦊', kicked: false }], questions: [], votes: [] };
    let shouldFailSave = true;
    const sb = makeFakeSupabase({
      tables,
      onRpc: async (fn, args) => {
        if (fn === 'create_class_session') return { data: { id: 's1', room_code: 'ABCD', status: 'LOBBY', current_question_id: null }, error: null };
        if (fn === 'save_graded_question') {
          if (shouldFailSave) return { data: null, error: { message: 'Invalid question payload' } };
          const q = { id: 'q1', session_id: 's1', mode: args.p_mode, prompt: args.p_prompt, config: args.p_config, order_index: 0 };
          tables.questions.push(q);
          return { data: q, error: null };
        }
        return { data: [], error: null };
      }
    });

    await initHostApp({ createSupabaseClient: () => sb, ...makeFakeD3(), rootEl: mount });
    await mount.querySelector('#btnNewSession').click();

    const promptEl = mount.querySelector('#qPromptInput');
    const optsEl = mount.querySelector('#qMcqOptions');
    const correctEl = mount.querySelector('#qCorrectSelect');
    mount.querySelector('#qModeSelect').value = 'mcq';
    promptEl.value = 'Capital of France?';
    optsEl.value = 'Berlin\n*Paris';
    syncCorrectSelectOptions(optsEl, correctEl);
    assert.equal(correctEl.value, '1');

    await mount.querySelector('#btnSaveQueue').click();
    assert.equal(mount.querySelector('#qFormError').textContent, 'Invalid question payload');
    assert.equal(promptEl.value, 'Capital of France?');
    assert.equal(optsEl.value, 'Berlin\n*Paris');
    assert.equal(correctEl.value, '1');

    shouldFailSave = false;
    await mount.querySelector('#btnSaveQueue').click();
    assert.equal(promptEl.value, '');
    assert.equal(optsEl.value, '');
    assert.equal(correctEl.value, '');
    assert.equal(correctEl.children.length, 1);
  } finally { env.restore(); }
});

test('initHostApp Opinion MCQ reveal shows columns + SVG; Graded MCQ reveal highlights .is-correct and hides SVG', async () => {
  const env = createFakeDomEnv();
  try {
    const mount = document.createElement('div');
    env.root.appendChild(mount);
    const qOp = { id: 'q-op', session_id: 's1', mode: 'mcq', prompt: 'Tabs or Spaces?', config: { options: ['Tabs', 'Spaces'] }, order_index: 0 };
    const qQuiz = { id: 'q-quiz', session_id: 's1', mode: 'mcq', prompt: '2 + 2?', config: { options: ['3', '4'], isGraded: true }, order_index: 1 };
    const session = { id: 's1', room_code: 'WXYZ', status: 'REVEAL', current_question_id: 'q-op' };
    const sb = makeFakeSupabase({
      tables: {
        participants: [{ id: 'p1', session_id: 's1', name: 'Ada', avatar: '🦊', kicked: false }],
        questions: [qOp, qQuiz],
        votes: [{ question_id: 'q-op', participant_id: 'p1', payload: { choiceIndex: 0, choiceLabel: 'Tabs' } }]
      },
      onRpc: async (fn, args) => {
        if (fn === 'verify_host_session') return { data: session, error: null };
        if (fn === 'get_host_correct_answers') return { data: [{ question_id: 'q-quiz', correct_index: 1 }], error: null };
        if (fn === 'set_session_state') {
          session.status = args.p_status;
          session.current_question_id = args.p_current_question_id;
          return { data: session, error: null };
        }
        return { data: [], error: null };
      }
    });

    await initHostApp({ createSupabaseClient: () => sb, ...makeFakeD3(), rootEl: mount });
    mount.querySelector('#resumeCodeInput').value = 'WXYZ';
    await mount.querySelector('#btnLoadSession').click();

    const mcqBox = mount.querySelector('#mcqResultsContainer');
    const svg = mount.querySelector('#clusterSvg');
    assert.ok(mcqBox.querySelector('.mcq-columns-row'));
    assert.equal(mcqBox.classList.contains('is-opinion'), true);
    assert.equal(svg.classList.contains('hidden'), false);

    await mount.querySelectorAll('.queue-item')[1].click();
    await mount.querySelector('#btnReveal').click();
    assert.equal(mcqBox.querySelectorAll('.is-correct').length, 1);
    assert.equal(svg.classList.contains('hidden'), true);
  } finally { env.restore(); }
});

test('renderRosterModal renders ranked rows sorted by correctCount desc with score column', () => {
  const env = createFakeDomEnv();
  try {
    const tbody = document.createElement('tbody');
    renderRosterModal({
      tbodyEl: tbody,
      participants: [{ id: 'p1', name: 'Bob', avatar: '🐼', kicked: false }, { id: 'p2', name: 'Ada', avatar: '🦊', kicked: false }],
      questions: [{ id: 'q1', mode: 'mcq', prompt: 'Q1', config: { options: ['A', 'B'], isGraded: true }, order_index: 0 }],
      votes: [
        { participant_id: 'p1', question_id: 'q1', payload: { choiceIndex: 0, choiceLabel: 'A' } },
        { participant_id: 'p2', question_id: 'q1', payload: { choiceIndex: 1, choiceLabel: 'B' } }
      ],
      correctAnswersMap: new Map([['q1', 1]]),
      onKick: () => {}
    });
    assert.equal(tbody.children.length, 2);
    assert.equal(tbody.children[0].children[0].textContent, '#1');
    assert.match(tbody.children[0].children[1].textContent, /Ada/);
    assert.equal(tbody.children[0].children[2].textContent, '🏆 1 / 1');
    assert.equal(tbody.children[1].children[0].textContent, '#2');
    assert.equal(tbody.children[1].children[2].textContent, '🏆 0 / 1');
  } finally { env.restore(); }
});

test('initStudentApp calls get_revealed_correct_index on graded MCQ reveal and shows ✓ Correct! / ✗ Incorrect', async () => {
  const env = createFakeDomEnv();
  try {
    const mount = document.createElement('div');
    env.root.appendChild(mount);
    window.location.search = '?room=ABCD';
    const vote = { participant_id: 'p1', question_id: 'q1', payload: { choiceIndex: 1, choiceLabel: 'Paris' } };
    let rpcCalls = 0;
    const sb = makeFakeSupabase({
      tables: {
        sessions: [{ id: 's1', room_code: 'ABCD', status: 'REVEAL', current_question_id: 'q1' }],
        questions: [{ id: 'q1', session_id: 's1', mode: 'mcq', prompt: 'Capital?', config: { options: ['Berlin', 'Paris'], isGraded: true } }],
        votes: [vote]
      },
      onRpc: async (fn) => {
        if (fn === 'get_my_participant') return { data: { id: 'p1', name: 'Ada', avatar: '🦊', kicked: false }, error: null };
        if (fn === 'get_revealed_correct_index') { rpcCalls += 1; return { data: 1, error: null }; }
        return { data: null, error: null };
      }
    });

    await initStudentApp({ createSupabaseClient: () => sb, rootEl: mount });
    assert.equal(rpcCalls, 1);
    assert.match(mount.querySelector('#revealSummary').textContent, /^✓ Correct! You voted: Paris/);

    vote.payload = { choiceIndex: 0, choiceLabel: 'Berlin' };
    await initStudentApp({ createSupabaseClient: () => sb, rootEl: mount });
    assert.match(mount.querySelector('#revealSummary').textContent, /^✗ Incorrect — Correct answer: Paris \(You voted: Berlin\)/);
  } finally { env.restore(); }
});

test('loadHostAccessKey resolves APP_CONFIG, /api/classroom/host-session, and standalone fallback', async () => {
  const prevCfg = globalThis.APP_CONFIG;
  const prevFetch = globalThis.fetch;
  try {
    globalThis.APP_CONFIG = { hostKey: '  cfg-host-key-123  ' };
    assert.equal(await loadHostAccessKey(), 'cfg-host-key-123');
    delete globalThis.APP_CONFIG;
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/classroom/host-session');
      return { ok: true, json: async () => ({ ok: true, hostKey: 'edge-derived-host-key-64' }) };
    };
    assert.equal(await loadHostAccessKey(), 'edge-derived-host-key-64');
    globalThis.fetch = async () => ({ ok: false, status: 401 });
    assert.equal(await loadHostAccessKey(), 'standalone-default-host-key-v1');
  } finally {
    if (prevCfg === undefined) delete globalThis.APP_CONFIG;
    else globalThis.APP_CONFIG = prevCfg;
    globalThis.fetch = prevFetch;
  }
});
