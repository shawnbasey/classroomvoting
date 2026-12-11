import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initHostApp } from '../src/host/host-app.mjs';
import { initStudentApp } from '../src/student/student-app.mjs';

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
      this.disabled = false; this.rect = { left: 0, top: 0, width: 800, height: 520 }; this.classList = new FakeClassList(this);
    }
    focus() { if (globalThis.document) globalThis.document.activeElement = this; }
    get className() { return this._cls; }
    set className(v) { this._cls = String(v ?? ''); }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { const s = String(v); this.attrs.set(k, s); if (k === 'id') this.id = s; if (k === 'class') this._cls = s; }
    getAttribute(k) { return k === 'id' ? this.id : (k === 'class' ? this._cls : (this.attrs.get(k) ?? null)); }
    appendChild(c) { this.children.push(c); return c; }
    append(...nodes) { for (const n of nodes) if (n) this.children.push(n); }
    prepend(...nodes) { this.children.unshift(...nodes.filter(Boolean)); }
    replaceChildren(...nodes) { this.children = nodes.filter(Boolean); }
    addEventListener(t, fn) { this.listeners.set(t, [...(this.listeners.get(t) || []), fn]); }
    async dispatch(t, evt = {}) { for (const fn of this.listeners.get(t) || []) await fn({ target: this, ...evt }); }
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
  const body = new FakeEl('body');
  const mkStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const prev = { document: globalThis.document, window: globalThis.window, sessionStorage: globalThis.sessionStorage, localStorage: globalThis.localStorage, APP_CONFIG: globalThis.APP_CONFIG };
  globalThis.document = { body, hidden: false, activeElement: null, createElement: (t) => new FakeEl(t), createElementNS: (_ns, t) => new FakeEl(t), getElementById: (id) => body.querySelector(`#${id}`), addEventListener: () => {} };
  globalThis.window = { location: { origin: 'https://classpulse.test', search: '' }, addEventListener: () => {}, reload: () => {} };
  globalThis.sessionStorage = mkStore();
  globalThis.localStorage = mkStore();
  globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' };
  return { root: body, restore: () => Object.entries(prev).forEach(([k, v]) => { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }) };
}

function makeD3() {
  const mk = () => { const f = () => f; f.strength = f.id = f.distance = () => f; return f; };
  return { forceSimulation: () => ({ force() { return this; }, on() { return this; }, stop() {} }), forceX: mk, forceY: mk, forceCollide: mk, forceLink: mk };
}

function makeSb({ tables, onRpc }) {
  const makeQuery = (table) => {
    const filters = [];
    const q = {
      select: () => q, eq: (col, val) => { filters.push((r) => r[col] === val); return q; },
      in: (col, vals) => { filters.push((r) => vals.includes(r[col])); return q; }, order: () => q,
      maybeSingle: async () => ({ data: (tables[table] || []).find((r) => filters.every((f) => f(r))) || null, error: null }),
      then: (res) => res({ data: (tables[table] || []).filter((r) => filters.every((f) => f(r))), error: null })
    };
    return q;
  };
  return { from: (t) => makeQuery(t), rpc: (n, a) => onRpc(n, a), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {} };
}

test('supabase_persistent_rooms.sql defines named rooms, replace-on-load sets, and clear queue RPCs', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'supabase_persistent_rooms.sql'), 'utf8');
  assert.match(sql, /alter table public\.sessions\s+add column if not exists title text not null default '' check \(char_length\(title\) <= 80\);/i);
  assert.match(sql, /drop function if exists public\.create_class_session\(text,\s*text\);/i);
  assert.match(sql, /create or replace function public\.create_class_session\(\s*p_room_code text,\s*p_host_token text,\s*p_title text default ''/i);
  assert.match(sql, /drop function if exists public\.list_owner_sessions\(text\);/i);
  assert.match(sql, /returns table\(room_code text,\s*title text,\s*status text,/i);

  const loadFn = sql.match(/create or replace function public\.load_question_set_into_session\([\s\S]*?\$\$;/i);
  assert.ok(loadFn, 'load_question_set_into_session must exist');
  assert.match(loadFn[0], /p_replace boolean default true/i);
  assert.match(loadFn[0], /perform public\._assert_host_token\(p_session_id,\s*p_host_token\);/i);
  assert.match(loadFn[0], /public\._assert_owner_hash\(p_owner_hash\);/i);
  const selectIdx = loadFn[0].search(/select qs\.items into v_items/i);
  const deleteIdx = loadFn[0].search(/delete from public\.questions where session_id = p_session_id/i);
  assert.ok(selectIdx !== -1 && deleteIdx !== -1 && selectIdx < deleteIdx, 'must verify set existence before deleting questions');
  assert.ok(!/delete from public\.participants/i.test(loadFn[0]), 'must preserve participants');

  const clearFn = sql.match(/create or replace function public\.clear_session_questions\([\s\S]*?\$\$;/i);
  assert.ok(clearFn, 'clear_session_questions must exist');
  assert.match(clearFn[0], /perform public\._assert_host_token\(p_session_id,\s*p_host_token\);/i);
  assert.match(clearFn[0], /delete from public\.questions where session_id = p_session_id/i);

  for (const sig of [
    'create_class_session(text, text, text)',
    'list_owner_sessions(text)',
    'load_question_set_into_session(uuid, text, text, uuid, boolean)',
    'clear_session_questions(uuid, text)'
  ]) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${sig.replace(/[()]/g, '\\$&')} from public;`, 'i'));
    assert.match(sql, new RegExp(`grant execute on function public\\.${sig.replace(/[()]/g, '\\$&')} to anon,\\s*authenticated;`, 'i'));
  }
});

test('named class rooms open in 1 click, replace-on-load confirms only when votes exist, and clear queue confirms safely', async () => {
  const env = createDomEnv();
  try {
    const mount = document.createElement('div');
    env.root.appendChild(mount);
    const sessionsByCode = {
      WXYZ: { id: 's-wxyz', room_code: 'WXYZ', title: 'Finance 201', status: 'VOTING', current_question_id: 'q1' }
    };
    const tables = {
      participants: [{ id: 'p1', session_id: 's-wxyz', name: 'Ada', avatar: '🦊', kicked: false }],
      questions: [{ id: 'q1', session_id: 's-wxyz', mode: '2d', prompt: 'Old Q', config: {}, order_index: 0 }],
      votes: [{ question_id: 'q1', participant_id: 'p1', payload: { x: 10, y: 10 } }]
    };
    let loadCalls = 0, releaseLoad = null, clearCalls = 0;
    const rpcCalls = [];
    const sb = makeSb({
      tables,
      onRpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (fn === 'list_owner_sessions') {
          return { data: Object.values(sessionsByCode).map((s) => ({ room_code: s.room_code, title: s.title, participant_count: 1 })), error: null };
        }
        if (fn === 'list_question_sets') return { data: [{ id: 'set-1', title: 'Week 4', question_count: 2 }], error: null };
        if (fn === 'create_class_session') {
          const s = { id: 's-new', room_code: args.p_room_code, title: args.p_title, status: 'LOBBY', current_question_id: null };
          sessionsByCode[s.room_code] = s;
          return { data: s, error: null };
        }
        if (fn === 'verify_host_session') return { data: sessionsByCode[args.p_room_code], error: null };
        if (fn === 'load_question_set_into_session') {
          loadCalls += 1;
          if (releaseLoad === 'wait') await new Promise((res) => { releaseLoad = res; });
          tables.questions = [{ id: 'q2', session_id: args.p_session_id, mode: '2d', prompt: 'New Q', config: {}, order_index: 0 }];
          tables.votes = [];
          return { data: tables.questions, error: null };
        }
        if (fn === 'clear_session_questions') {
          clearCalls += 1;
          tables.questions = [];
          tables.votes = [];
          return { data: { ...sessionsByCode.WXYZ, status: 'LOBBY', current_question_id: null }, error: null };
        }
        return { data: [], error: null };
      }
    });

    await initHostApp({ createSupabaseClient: () => sb, ...makeD3(), rootEl: mount });
    mount.querySelector('#classTitleInput').value = 'Intro to Marketing';
    await mount.querySelector('#btnNewSession').click();
    const createCall = rpcCalls.find((c) => c.fn === 'create_class_session');
    assert.equal(createCall.args.p_title, 'Intro to Marketing');
    assert.equal(mount.querySelector('#hostRoomBadge').textContent, `ROOM: ${createCall.args.p_room_code} · Intro to Marketing`);
    assert.equal(mount.querySelector('#classTitleInput').value, '');

    // With 0 votes, btnLoadSet replaces directly in 1 click without opening the modal
    await mount.querySelector('#btnLoadSet').click();
    assert.equal(loadCalls, 1);
    assert.equal(rpcCalls.find((c) => c.fn === 'load_question_set_into_session').args.p_replace, true);
    assert.equal(mount.querySelector('#resetModalBackdrop').classList.contains('hidden'), true);

    // Picking existing named class room in recentRoomsSelect opens it immediately
    tables.questions = [{ id: 'q1', session_id: 's-wxyz', mode: '2d', prompt: 'Old Q', config: {}, order_index: 0 }];
    tables.votes = [{ question_id: 'q1', participant_id: 'p1', payload: { x: 10, y: 10 } }];
    const recentSel = mount.querySelector('#recentRoomsSelect');
    recentSel.value = 'WXYZ';
    await recentSel.dispatch('change');
    assert.equal(mount.querySelector('#hostRoomBadge').textContent, 'ROOM: WXYZ · Finance 201');

    // With votes > 0, btnLoadSet opens Cancel-focused confirmation modal with in-flight guard
    releaseLoad = 'wait';
    await mount.querySelector('#btnLoadSet').click();
    const modal = mount.querySelector('#resetModalBackdrop');
    const btnCancel = mount.querySelector('#btnCancelReset');
    const btnConfirm = mount.querySelector('#btnConfirmReset');
    assert.equal(modal.classList.contains('hidden'), false);
    assert.equal(document.activeElement, btnCancel);
    assert.equal(mount.querySelector('#resetModalTitle').textContent, 'Switch Question Set?');
    const p1 = btnConfirm.click();
    const p2 = btnConfirm.click();
    assert.equal(btnConfirm.disabled, true);
    while (typeof releaseLoad !== 'function') await Promise.resolve();
    assert.equal(loadCalls, 2);
    releaseLoad();
    await Promise.all([p1, p2]);
    assert.equal(loadCalls, 2);
    assert.equal(modal.classList.contains('hidden'), true);

    // Clear Queue opens Cancel-focused modal and invokes clear_session_questions
    await mount.querySelector('#btnClearQueue').click();
    assert.equal(modal.classList.contains('hidden'), false);
    assert.equal(document.activeElement, btnCancel);
    assert.equal(mount.querySelector('#resetModalTitle').textContent, 'Clear Question Queue?');
    await btnConfirm.click();
    assert.equal(clearCalls, 1);
    assert.equal(modal.classList.contains('hidden'), true);
    assert.equal(mount.querySelectorAll('.queue-item').length, 0);

    // Student LOBBY reset clears cached question
    const stMount = document.createElement('div');
    env.root.appendChild(stMount);
    window.location.search = '?room=WXYZ';
    const stSession = { id: 's-wxyz', room_code: 'WXYZ', status: 'LOBBY', current_question_id: null };
    const stSb = makeSb({
      tables: { sessions: [stSession], questions: [], votes: [] },
      onRpc: async (fn) => (fn === 'get_my_participant' ? { data: [{ id: 'p1', name: 'Ada', avatar: '🦊', kicked: false }], error: null } : { data: null, error: null })
    });
    await initStudentApp({ createSupabaseClient: () => stSb, rootEl: stMount });
    assert.equal(stMount.querySelector('#stateLobby').classList.contains('hidden'), false);
  } finally { env.restore(); }
});
