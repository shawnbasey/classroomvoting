import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatQuestionsCsv, parseQuestionsCsv } from '../src/shared/csv.mjs';
import { stepQuestion } from '../src/host/host-mcq-roster.mjs';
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
      this.disabled = false;
      this.rect = { left: 0, top: 0, width: 800, height: 520 }; this.classList = new FakeClassList(this);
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
  const body = new FakeEl('body'), downloads = [], blobs = [];
  const mkStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const prev = { document: globalThis.document, window: globalThis.window, sessionStorage: globalThis.sessionStorage, localStorage: globalThis.localStorage, APP_CONFIG: globalThis.APP_CONFIG, createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
  const docListeners = new Map();
  globalThis.document = {
    body, hidden: false, activeElement: null,
    createElement: (t) => { const el = new FakeEl(t); if (t === 'a') el.click = () => downloads.push({ download: el.download, href: el.href }); return el; },
    createElementNS: (_ns, t) => new FakeEl(t), getElementById: (id) => body.querySelector(`#${id}`),
    addEventListener: (t, fn) => docListeners.set(t, [...(docListeners.get(t) || []), fn]),
    dispatchKeydown: async (key) => { for (const fn of docListeners.get('keydown') || []) await fn({ key }); }
  };
  globalThis.window = { location: { origin: 'https://classpulse.test', search: '' }, addEventListener: () => {}, reload: () => {}, confirm: () => true };
  globalThis.sessionStorage = mkStore();
  globalThis.localStorage = mkStore();
  globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' };
  URL.createObjectURL = (blob) => { blobs.push(blob); return `blob:${blobs.length}`; };
  URL.revokeObjectURL = () => {};
  return {
    root: body, downloads, blobs,
    restore: () => {
      URL.createObjectURL = prev.createObjectURL; URL.revokeObjectURL = prev.revokeObjectURL;
      for (const k of ['document', 'window', 'sessionStorage', 'localStorage', 'APP_CONFIG']) {
        if (prev[k] === undefined) delete globalThis[k]; else globalThis[k] = prev[k];
      }
    }
  };
}

function makeD3() {
  const mk = () => { const f = () => f; f.strength = f.id = f.distance = () => f; return f; };
  return { forceSimulation: () => ({ force() { return this; }, on() { return this; }, stop() {} }), forceX: mk, forceY: mk, forceCollide: mk, forceLink: mk };
}

function makeSb({ tables, onRpc }) {
  const channels = [];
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
  return {
    channels,
    from: (table) => makeQuery(table), rpc: (name, args) => onRpc(name, args), removeChannel: () => {},
    channel: () => ({ handlers: [], on(t, f, fn) { this.handlers.push({ t, f, fn }); return this; }, subscribe() { channels.push(this); return this; } }),
    emitChange: async (table, event, payload) => {
      for (const ch of channels) for (const h of ch.handlers) if (h.f.table === table && (h.f.event === '*' || h.f.event === event)) await h.fn(payload);
    }
  };
}

test('supabase_quiz_and_sets.sql defines hardened reset_session_quiz RPC', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'supabase_quiz_and_sets.sql'), 'utf8');
  const fnMatch = sql.match(/create or replace function public\.reset_session_quiz\([\s\S]*?\$\$;/i);
  assert.ok(fnMatch, 'reset_session_quiz must exist');
  assert.match(fnMatch[0], /p_session_id uuid,\s*p_host_token text/i);
  assert.match(fnMatch[0], /perform public\._assert_host_token\(p_session_id,\s*p_host_token\);/i);
  assert.match(fnMatch[0], /delete from public\.votes v using public\.questions q where v\.question_id = q\.id and q\.session_id = p_session_id;/i);
  assert.ok(!/delete from public\.(participants|questions|question_answers)/i.test(fnMatch[0]));
  assert.match(fnMatch[0], /update public\.sessions set status = 'LOBBY',\s*current_question_id = null where id = p_session_id/i);
  assert.match(sql, /revoke all on function public\.reset_session_quiz\(uuid,\s*text\) from public;/i);
  assert.match(sql, /grant execute on function public\.reset_session_quiz\(uuid,\s*text\) to anon,\s*authenticated;/i);
});

test('formatQuestionsCsv -> parseQuestionsCsv round-trips 2D, MCQ options with literal | and ;, formulas, and quotes', () => {
  const questions = [
    { id: 'q2', order_index: 1, mode: 'mcq', prompt: 'Opinion: "Tabs" vs, Spaces', config: { options: ['A | B', 'C; D', '|Tabs', '+Both'] } },
    { id: 'q1', order_index: 0, mode: '2d', prompt: '=2D Axis Check', config: { xMin: '-100', xMax: '+100', yMin: 'Low', yMax: 'High' } },
    { id: 'q3', order_index: 2, mode: 'mcq', prompt: '-5 + 10 equals?', config: { options: ['-5', '=5', '15', 'A, "B"'], isGraded: true } }
  ];
  const csv = formatQuestionsCsv(questions, new Map([['q3', 1]]));
  const parsed = parseQuestionsCsv(csv);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
  assert.equal(parsed.questions.length, 3);
  assert.deepEqual(parsed.questions[0], { mode: '2d', prompt: '=2D Axis Check', config: { xMin: '-100', xMax: '+100', yMin: 'Low', yMax: 'High' } });
  assert.deepEqual(parsed.questions[1], { mode: 'mcq', prompt: 'Opinion: "Tabs" vs, Spaces', config: { options: ['A | B', 'C; D', '|Tabs', '+Both'] } });
  assert.deepEqual(parsed.questions[2], { mode: 'mcq', prompt: '-5 + 10 equals?', config: { options: ['-5', '=5', '15', 'A, "B"'], isGraded: true }, correctIndex: 1 });
});

test('initHostApp handles Prev/Next Q wraparound, Reset Quiz scores to 0, and Export Quiz CSV backup', async () => {
  const env = createDomEnv();
  try {
    assert.equal(stepQuestion([], null, 1), null);
    const mount = document.createElement('div');
    env.root.appendChild(mount);
    const session = { id: 's1', room_code: 'ABCD', status: 'VOTING', current_question_id: 'q1' };
    const tables = {
      participants: [{ id: 'p1', session_id: 's1', name: 'Ada', avatar: '🦊', kicked: false }],
      questions: [
        { id: 'q1', session_id: 's1', mode: 'mcq', prompt: 'First?', config: { options: ['A', 'B'], isGraded: true }, order_index: 0 },
        { id: 'q2', session_id: 's1', mode: '2d', prompt: 'Second?', config: {}, order_index: 1 }
      ],
      votes: [{ question_id: 'q1', participant_id: 'p1', payload: { choiceIndex: 1, choiceLabel: 'B' } }]
    };
    let resetCalls = 0, releaseReset = null;
    const rpcLog = [], savedSets = [{ id: 'set-1', title: 'Week 1 Ethics', question_count: 3 }];
    const sb = makeSb({
      tables,
      onRpc: async (fn, args) => {
        rpcLog.push(fn);
        if (fn === 'list_owner_sessions') return { data: [{ room_code: 'ABCD', question_count: 2, participant_count: 1 }], error: null };
        if (fn === 'list_question_sets') return { data: savedSets, error: null };
        if (fn === 'create_class_session') return { data: { id: 's-new', room_code: args.p_room_code, status: 'LOBBY', current_question_id: null }, error: null };
        if (fn === 'save_session_question_set') { savedSets.push({ id: 'set-2', title: args.p_title, question_count: 2 }); return { data: 'set-2', error: null }; }
        if (fn === 'load_question_set_into_session') return { data: null, error: null };
        if (fn === 'import_graded_questions_bulk') return { data: null, error: null };
        if (fn === 'verify_host_session') return { data: session, error: null };
        if (fn === 'get_host_correct_answers') return { data: [{ question_id: 'q1', correct_index: 1 }], error: null };
        if (fn === 'set_session_state') { session.status = args.p_status; session.current_question_id = args.p_current_question_id; return { data: { ...session }, error: null }; }
        if (fn === 'reset_session_quiz') {
          resetCalls += 1; await new Promise((res) => { releaseReset = res; });
          tables.votes = []; session.status = 'LOBBY'; session.current_question_id = null; return { data: { ...session }, error: null };
        }
        return { data: [], error: null };
      }
    });

    await initHostApp({ createSupabaseClient: () => sb, ...makeD3(), rootEl: mount });
    assert.equal(mount.querySelector('#instructorPinInput'), null);
    assert.equal(mount.querySelector('#btnUnlockPin'), null);
    assert.equal(mount.querySelector('.host-sidebar').children.length, 4);
    assert.equal(mount.querySelector('#setsCard').querySelector('.csv-details')?.tagName, 'DETAILS');
    assert.equal(mount.querySelector('#csvFileInput').classList.contains('hidden'), true);
    assert.ok(rpcLog.includes('list_question_sets') && rpcLog.includes('list_owner_sessions'));
    assert.equal(mount.querySelector('#questionSetsSelect').children[0].value, 'set-1');
    await mount.querySelector('#btnExportQuizCsv').click();
    assert.equal(mount.querySelector('#csvStatus').textContent, 'Add or load questions before exporting.');
    await mount.querySelector('#btnNewSession').click();
    mount.querySelector('#setTitleInput').value = 'Week 2 Quiz';
    await mount.querySelector('#btnSaveSet').click();
    assert.equal(mount.querySelector('#questionSetsSelect').value, 'set-2');
    await mount.querySelector('#btnLoadSet').click();
    assert.ok(rpcLog.includes('load_question_set_into_session'));
    mount.querySelector('#resumeCodeInput').value = 'ABCD';
    await mount.querySelector('#btnLoadSession').click();

    assert.equal(mount.querySelector('#stageQuestionPrompt').textContent, 'Q 1/2: First?');
    assert.deepEqual(mount.querySelectorAll('.queue-item').map((el) => el.textContent), ['1. [MCQ QUIZ] First?', '2. [2D] Second?']);
    await mount.querySelector('#btnPrevQ').click();
    assert.equal(mount.querySelector('#stageQuestionPrompt').textContent, 'Q 2/2: Second?');
    await mount.querySelector('#btnNextQ').click();
    assert.equal(mount.querySelector('#stageQuestionPrompt').textContent, 'Q 1/2: First?');

    window.confirm = () => { throw new Error('window.confirm must not be called'); };
    const resetModal = mount.querySelector('#resetModalBackdrop'), btnCancelReset = mount.querySelector('#btnCancelReset'), btnConfirmReset = mount.querySelector('#btnConfirmReset');
    assert.equal(resetModal.classList.contains('hidden'), true);
    await mount.querySelector('#btnResetQuiz').click();
    assert.equal(resetModal.classList.contains('hidden'), false);
    assert.equal(resetCalls, 0);
    assert.equal(document.activeElement, btnCancelReset);
    assert.notEqual(document.activeElement, btnConfirmReset);
    assert.equal(mount.querySelector('#resetModalTitle').textContent, 'Reset Quiz Scores?');
    await btnCancelReset.click();
    assert.equal(resetModal.classList.contains('hidden'), true);
    await mount.querySelector('#btnResetQuiz').click();
    await document.dispatchKeydown('Escape');
    assert.equal(resetModal.classList.contains('hidden'), true);
    assert.equal(resetCalls, 0);

    await mount.querySelector('#btnResetQuiz').click();
    assert.equal(document.activeElement, btnCancelReset);
    const p1 = btnConfirmReset.click();
    const p2 = btnConfirmReset.click();
    assert.equal(resetCalls, 1);
    assert.equal(btnConfirmReset.disabled, true);
    releaseReset();
    await Promise.all([p1, p2]);
    assert.equal(resetCalls, 1);
    assert.equal(btnConfirmReset.disabled, false);
    assert.equal(resetModal.classList.contains('hidden'), true);
    assert.match(mount.querySelector('#stageQuestionPrompt').textContent, /^Lobby/);
    await mount.querySelector('#btnRoster').click();
    const cells = mount.querySelector('#rosterTableBody').children[0].children;
    assert.equal(cells[2].textContent, '🏆 0 / 1');
    assert.equal(cells[3].textContent, '0 / 2');

    await mount.querySelector('#btnExportQuizCsv').click();
    assert.equal(env.downloads[0].download, 'classpulse_quiz_ABCD.csv');
    const csvText = await env.blobs[0].text();
    const reloaded = parseQuestionsCsv(csvText);
    assert.equal(reloaded.ok, true);
    assert.equal(reloaded.questions[0].correctIndex, 1);
    assert.equal(reloaded.questions[1].mode, '2d');
    mount.querySelector('#csvFileInput').files = [{ text: async () => csvText }];
    await mount.querySelector('#btnImportCsv').click();
    assert.equal(mount.querySelector('#csvStatus').textContent, 'Imported 2 questions.');
    assert.ok(rpcLog.includes('import_graded_questions_bulk'));
  } finally { env.restore(); }
});

test('initStudentApp clears myVote and pending2d on LOBBY reset and Realtime vote DELETE', async () => {
  const env = createDomEnv();
  try {
    const mount = document.createElement('div');
    env.root.appendChild(mount);
    window.location.search = '?room=ABCD';
    const session = { id: 's1', room_code: 'ABCD', status: 'VOTING', current_question_id: 'q1' };
    const tables = {
      sessions: [session],
      questions: [{ id: 'q1', session_id: 's1', mode: '2d', prompt: 'Where?', config: {}, order_index: 0 }],
      votes: [{ question_id: 'q1', participant_id: 'p1', payload: { x: 40, y: -20 } }]
    };
    const sb = makeSb({
      tables,
      onRpc: async (fn) => (fn === 'get_my_participant' ? { data: [{ id: 'p1', name: 'Ada', avatar: '🦊', kicked: false }], error: null } : { data: null, error: null })
    });

    await initStudentApp({ createSupabaseClient: () => sb, rootEl: mount });
    assert.equal(mount.querySelector('#submit2dBtn').textContent, 'Update Position');
    assert.equal(mount.querySelector('#padMarker').classList.contains('hidden'), false);
    const voteDeleteHandler = sb.channels.flatMap((c) => c.handlers).find((h) => h.f.table === 'votes' && h.f.event === 'DELETE');
    assert.equal(voteDeleteHandler?.f.filter, 'participant_id=eq.p1');

    tables.votes = [];
    await sb.emitChange('votes', 'DELETE', { old: { participant_id: 'p2' } });
    assert.equal(mount.querySelector('#submit2dBtn').textContent, 'Update Position');
    await sb.emitChange('votes', 'DELETE', { old: { participant_id: 'p1' } });
    assert.equal(mount.querySelector('#submit2dBtn').textContent, 'Submit Position');
    assert.equal(mount.querySelector('#padMarker').classList.contains('hidden'), true);

    tables.votes = [{ question_id: 'q1', participant_id: 'p1', payload: { x: 10, y: 10 } }];
    await sb.emitChange('sessions', 'UPDATE', { new: { ...session, status: 'VOTING', current_question_id: 'q1' } });
    assert.equal(mount.querySelector('#submit2dBtn').textContent, 'Update Position');

    tables.votes = [];
    await sb.emitChange('sessions', 'UPDATE', { new: { ...session, status: 'LOBBY', current_question_id: null } });
    assert.equal(mount.querySelector('#stateLobby').classList.contains('hidden'), false);
    await sb.emitChange('sessions', 'UPDATE', { new: { ...session, status: 'VOTING', current_question_id: 'q1' } });
    assert.equal(mount.querySelector('#submit2dBtn').textContent, 'Submit Position');
    assert.equal(mount.querySelector('#padMarker').classList.contains('hidden'), true);
  } finally { env.restore(); }
});
