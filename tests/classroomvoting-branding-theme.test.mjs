import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildHostDom } from '../src/host/host-dom.mjs';
import { renderQueueList } from '../src/host/host-mcq-roster.mjs';
import { buildHostAuthDom } from '../src/host/host-auth-dom.mjs';
import { buildStudentDom } from '../src/student/student-dom.mjs';
import { buildAdminDom } from '../src/admin/admin-dom.mjs';
import { DEFAULT_CLASSROOM_THEME, THEME_STORAGE_KEY, initClassroomTheme } from '../src/shared/theme.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function createThemeDomEnv() {
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.style = {}; this.attrs = new Map();
      this.listeners = new Map(); this.className = ''; this.id = ''; this.value = ''; this.textContent = '';
    }
    setAttribute(k, v) { const s = String(v); this.attrs.set(k, s); if (k === 'id') this.id = s; }
    getAttribute(k) { return k === 'id' ? this.id : (this.attrs.get(k) ?? null); }
    appendChild(c) { this.children.push(c); return c; }
    append(...nodes) { for (const n of nodes) if (n) this.children.push(n); }
    replaceChildren(...nodes) { this.children = nodes.filter(Boolean); }
    addEventListener(t, fn) { this.listeners.set(t, [...(this.listeners.get(t) || []), fn]); }
    async dispatch(t, evt = {}) { for (const fn of this.listeners.get(t) || []) await fn({ target: this, ...evt }); }
    findAll(pred, out = []) { for (const c of this.children) { if (pred(c)) out.push(c); c.findAll?.(pred, out); } return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      if (sel.startsWith('#')) return this.findAll((n) => n.id === sel.slice(1));
      return this.findAll((n) => n.tagName === sel.toUpperCase());
    }
  }
  const store = new Map();
  const prev = { document: globalThis.document, localStorage: globalThis.localStorage, APP_CONFIG: globalThis.APP_CONFIG };
  const docEl = { dataset: {} };
  const body = new FakeEl('body');
  globalThis.document = {
    documentElement: docEl, body,
    createElement: (t) => new FakeEl(t), createElementNS: (_ns, t) => new FakeEl(t),
    getElementById: (id) => body.querySelector(`#${id}`)
  };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  delete globalThis.APP_CONFIG;
  return {
    root: body, docEl, store,
    restore: () => Object.entries(prev).forEach(([k, v]) => { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; })
  };
}

test('all DOM builders render Show of Hands branding, logo, and no visible ClassPulse headings', () => {
  const env = createThemeDomEnv();
  try {
    for (const buildFn of [buildHostDom, buildHostAuthDom, buildStudentDom, buildAdminDom]) {
      const mount = document.createElement('div');
      buildFn(mount);
      const imgs = mount.querySelectorAll('img');
      assert.ok(imgs.length >= 1, 'Expected Show of Hands logo <img>');
      assert.equal(imgs[0].getAttribute('src'), '/brand/show-of-hands.webp');
      assert.equal(imgs[0].getAttribute('alt'), 'Show of Hands');
      const allText = mount.findAll(() => true).map((n) => n.textContent || '').join(' ');
      assert.match(allText, /Show of Hands/);
      assert.ok(!/ClassPulse/i.test(allText), `Unexpected ClassPulse text in ${buildFn.name}`);
    }

    globalThis.APP_CONFIG = { logoUrl: './show-of-hands.webp' };
    const standaloneMount = document.createElement('div');
    buildHostDom(standaloneMount);
    assert.equal(standaloneMount.querySelectorAll('img')[0].getAttribute('src'), './show-of-hands.webp');
  } finally { env.restore(); }
});

test('host theme selector defaults to chalkboard, persists soh_theme, and restores across views', async () => {
  const env = createThemeDomEnv();
  try {
    const hostMount = document.createElement('div');
    const hostDom = buildHostDom(hostMount);
    assert.equal(env.docEl.dataset.classroomTheme, DEFAULT_CLASSROOM_THEME);
    assert.equal(hostDom.themeSelect.value, 'chalkboard');

    for (const theme of ['risograph', 'bauhaus', 'chalkboard']) {
      hostDom.themeSelect.value = theme;
      await hostDom.themeSelect.dispatch('change');
      assert.equal(env.docEl.dataset.classroomTheme, theme);
      assert.equal(env.store.get(THEME_STORAGE_KEY), theme);
    }

    hostDom.themeSelect.value = 'risograph';
    await hostDom.themeSelect.dispatch('change');
    env.docEl.dataset.classroomTheme = '';
    const studentMount = document.createElement('div');
    buildStudentDom(studentMount);
    assert.equal(env.docEl.dataset.classroomTheme, 'risograph');

    assert.equal(initClassroomTheme(), 'risograph');
  } finally { env.restore(); }
});

test('classroom-themes.css defines all 3 themes and classroom.css imports it', () => {
  const mainCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'classroom.css'), 'utf8');
  const themesCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'classroom-themes.css'), 'utf8');
  const hostCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'classroom-host.css'), 'utf8');
  assert.match(mainCss, /@import\s+['"]\.\/classroom-themes\.css['"];/);
  for (const t of ['risograph', 'chalkboard', 'bauhaus']) {
    assert.match(themesCss, new RegExp(`:root\\[data-classroom-theme="${t}"\\]`));
  }
  assert.match(hostCss, /var\(--sidebar-bg/);
  assert.match(hostCss, /var\(--stage-bg/);
  assert.match(hostCss, /\.host-shell\s*\{[^}]*minmax\(0,\s*1fr\)/);
  assert.match(hostCss, /\.host-sidebar\s*\{[^}]*overflow-y:\s*auto[^}]*min-height:\s*0/);
  const sidebarCardBlock = hostCss.match(/\.sidebar-card\s*\{[^}]+\}/)?.[0] || '';
  assert.match(sidebarCardBlock, /flex:\s*0 0 auto/);
  assert.doesNotMatch(sidebarCardBlock, /overflow:\s*hidden/);
  assert.match(mainCss, /@supports not selector\(::-webkit-scrollbar\)/);
  assert.match(mainCss, /::-webkit-scrollbar-thumb/);
  for (const prop of ['--scrollbar-track:', '--scrollbar-thumb:', '--scrollbar-thumb-hover:']) {
    assert.ok(mainCss.includes(prop), `classroom.css missing ${prop}`);
  }
  for (const t of ['risograph', 'chalkboard', 'bauhaus']) {
    const blockMatch = themesCss.match(new RegExp(`:root\\[data-classroom-theme="${t}"\\]\\s*\\{[^}]+\\}`));
    assert.ok(blockMatch, `Missing theme block for ${t}`);
    assert.match(blockMatch[0], /color-scheme:/);
    assert.match(blockMatch[0], /--scrollbar-track:/);
    assert.match(blockMatch[0], /--scrollbar-thumb:/);
    assert.match(blockMatch[0], /--scrollbar-thumb-hover:/);
  }
});

test('host sidebar cards are expandable <details> drawers with Class Rooms open by default and live queue count badge', () => {
  const env = createThemeDomEnv();
  try {
    const mount = document.createElement('div');
    const dom = buildHostDom(mount);
    const sidebar = mount.querySelector('aside');
    assert.equal(sidebar.children.length, 4);
    for (const [card, expectedId, shouldBeOpen] of [
      [dom.sessionCard, 'sessionCard', true],
      [dom.setsCard, 'setsCard', false],
      [dom.addQuestionCard, 'addQuestionCard', false],
      [dom.queueCard, 'queueCard', false]
    ]) {
      assert.equal(card.tagName, 'DETAILS');
      assert.equal(card.id, expectedId);
      assert.ok(card.className.includes('sidebar-card'));
      assert.equal(card.getAttribute('open'), shouldBeOpen ? '' : null);
    }
    assert.equal(dom.queueCountBadge.textContent, '0');
    renderQueueList(
      dom.queueList,
      [{ id: 'q1', mode: '2d', prompt: 'One' }, { id: 'q2', mode: 'mcq', prompt: 'Two' }],
      'q1',
      new Map(),
      () => {},
      dom.queueCountBadge
    );
    assert.equal(dom.queueCountBadge.textContent, '2');
  } finally { env.restore(); }
});
