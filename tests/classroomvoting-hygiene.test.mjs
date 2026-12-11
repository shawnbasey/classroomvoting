import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test('all .mjs, .js, .css, and .sql files stay strictly under 300 lines', () => {
  const codeFiles = walkFiles(ROOT).filter((f) => /\.(mjs|js|css|sql)$/.test(f));
  assert.ok(codeFiles.length >= 10);
  for (const file of codeFiles) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).length;
    const rel = path.relative(ROOT, file);
    assert.ok(lines < 300, `${rel} has ${lines} lines (limit < 300)`);
  }
});

test('src modules never use innerHTML and student code never links to host route', () => {
  const srcFiles = walkFiles(path.join(ROOT, 'src'));
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.ok(!/innerHTML/i.test(text), `${rel} must not contain innerHTML`);
  }

  const studentFiles = [
    ...walkFiles(path.join(ROOT, 'src', 'student')),
    path.join(ROOT, 'standalone', 'index.html')
  ];
  for (const file of studentFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.ok(!/Host a class/i.test(text), `${rel} must not contain "Host a class"`);
    if (rel === path.join('standalone', 'index.html')) {
      assert.ok(!text.includes('/classroom/voting/host'), `${rel} must not contain /classroom/voting/host`);
    }
  }
});

test('supabase_setup.sql defines hardened tables, RLS policies, Realtime, and SECURITY DEFINER RPCs', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'supabase_setup.sql'), 'utf8');
  assert.match(sql, /create extension if not exists pgcrypto;/i);
  for (const tbl of ['sessions', 'participants', 'participant_secrets', 'questions', 'votes', 'session_secrets']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${tbl}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security;`, 'i'));
  }
  assert.ok(!/create policy[\s\S]*on public\.session_secrets/i.test(sql), 'session_secrets must have no client RLS policies');
  assert.ok(!/create policy[\s\S]*on public\.participant_secrets/i.test(sql), 'participant_secrets must have no client RLS policies');
  assert.ok(!/alter publication supabase_realtime add table public\.(session_secrets|participant_secrets)/i.test(sql));
  assert.ok(!/for (insert|update|delete) to (anon|authenticated)/i.test(sql), 'no direct write policies for anon/authenticated');

  for (const fn of [
    'create_class_session',
    'verify_host_session',
    'set_session_state',
    'save_question',
    'import_questions_bulk',
    'kick_participant',
    'get_my_participant',
    'join_session',
    'cast_vote'
  ]) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`, 'i'));
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\(.*\\) to anon, authenticated;`, 'i'));
  }
  assert.match(sql, /if v_participant\.kicked then return v_participant; end if;/i);
});

test('supabase_quiz_and_sets.sql isolates private tables and exposes hardened grading/set RPCs', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'supabase_quiz_and_sets.sql'), 'utf8');
  for (const tbl of ['question_answers', 'question_sets']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${tbl}\\b`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security;`, 'i'));
    assert.ok(!new RegExp(`create policy[\\s\\S]*on public\\.${tbl}\\b`, 'i').test(sql), `${tbl} must have zero RLS policies`);
    assert.ok(!new RegExp(`supabase_realtime add table public\\.${tbl}\\b`, 'i').test(sql), `${tbl} must not be in Realtime`);
  }
  assert.ok(!/create policy\b/i.test(sql), 'supabase_quiz_and_sets.sql must define zero client RLS policies');
  assert.ok(!/supabase_realtime/i.test(sql), 'supabase_quiz_and_sets.sql must not publish private tables to Realtime');

  for (const fn of [
    'save_graded_question',
    'import_graded_questions_bulk',
    'get_revealed_correct_index',
    'get_host_correct_answers',
    'attach_session_owner',
    'list_owner_sessions',
    'save_session_question_set',
    'list_question_sets',
    'load_question_set_into_session',
    'delete_question_set'
  ]) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`, 'i'));
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\(.*\\) to anon, authenticated;`, 'i'));
  }

  const revealMatch = sql.match(/create or replace function public\.get_revealed_correct_index\([\s\S]*?\$\$;/i);
  assert.ok(revealMatch, 'get_revealed_correct_index must exist');
  assert.match(revealMatch[0], /s\.status\s*=\s*'REVEAL'/i);

  const saveGradedMatch = sql.match(/create or replace function public\.save_graded_question\([\s\S]*?\$\$;/i);
  assert.ok(saveGradedMatch, 'save_graded_question must exist');
  assert.match(saveGradedMatch[0], /p_config\s*-\s*'correctIndex'\s*-\s*'correct_index'/i);
});
