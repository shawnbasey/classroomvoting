import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AVATARS,
  CSV_TEMPLATE,
  DEFAULT_2D_LABELS,
  ROOM_ALPHABET,
  ROOM_CODE_RE
} from '../src/shared/constants.mjs';
import {
  MAX_CSV_BYTES,
  MAX_CSV_ROWS,
  formatAttendanceCsv,
  parseQuestionsCsv,
  sanitizeCsvCell
} from '../src/shared/csv.mjs';
import {
  computeCurrentTargets,
  computeEvolvingSegments,
  gridXYToPercent,
  pointerToGridXY,
  quadrantColor
} from '../src/shared/clustering.mjs';
import {
  deriveHostToken,
  generateRoomCode,
  isValidRoomCode
} from '../src/shared/crypto.mjs';
import { loadClassroomConfig } from '../src/shared/config-loader.mjs';

test('constants define 24 unique avatars and unambiguous 32-char room alphabet', () => {
  assert.equal(AVATARS.length, 24);
  assert.equal(new Set(AVATARS).size, 24);
  assert.equal(ROOM_ALPHABET.length, 32);
  assert.match(ROOM_ALPHABET, /^[A-Z2-9]+$/);
  assert.ok(!/[01OI]/.test(ROOM_ALPHABET));
});

test('parseQuestionsCsv parses shipped CSV_TEMPLATE and BOM-prefixed semicolon MCQ', () => {
  const res = parseQuestionsCsv(CSV_TEMPLATE);
  assert.equal(res.ok, true);
  assert.equal(res.questions.length, 2);
  assert.equal(res.questions[0].mode, '2d');
  assert.equal(res.questions[0].config.xMin, 'Skeptical');
  assert.equal(res.questions[1].mode, 'mcq');
  assert.deepEqual(res.questions[1].config.options, [
    'Maintainability', 'Performance', 'Time to Market', 'Team Familiarity'
  ]);

  const bomCsv = '\uFEFFmode,prompt,x_min,x_max,y_min,y_max,options\r\n'
    + '2d,"Prompt A",,,,,\r\n'
    + 'mcq,"Prompt B",,,,,Alpha;Beta;Gamma\r\n';
  const res2 = parseQuestionsCsv(bomCsv);
  assert.equal(res2.ok, true);
  assert.equal(res2.questions[0].config.xMin, DEFAULT_2D_LABELS.xMin);
  assert.deepEqual(res2.questions[1].config.options, ['Alpha', 'Beta', 'Gamma']);
});

test('parseQuestionsCsv rejects malformed headers, wrong column counts, bad modes, <2 MCQ options, >200 rows, >64KB', () => {
  assert.equal(parseQuestionsCsv('').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt\n2d,hi').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt,x_min,x_max,y_min,y_max,options\n2d,hi,a,b,c,d').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt,x_min,x_max,y_min,y_max,options\n2d,hi,a,b,c,d,e,extra').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt,x_min,x_max,y_min,y_max,options\nopen,hi,,,,,\n').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt,x_min,x_max,y_min,y_max,options\n2d,   ,,,,,\n').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt,x_min,x_max,y_min,y_max,options\nmcq,Pick,,,,,OnlyOne\n').ok, false);
  assert.equal(parseQuestionsCsv('mode,prompt,x_min,x_max,y_min,y_max,options\n2d,"Unclosed quote,,,,,\n').ok, false);

  const header = 'mode,prompt,x_min,x_max,y_min,y_max,options';
  const tooManyRows = [header, ...Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) => `2d,Q${i},,,,,`)].join('\n');
  const rowLimitRes = parseQuestionsCsv(tooManyRows);
  assert.equal(rowLimitRes.ok, false);
  assert.match(rowLimitRes.errors[0], /200/);

  const oversized = `${header}\n2d,"${'a'.repeat(MAX_CSV_BYTES)}",,,,,"`;
  const sizeRes = parseQuestionsCsv(oversized);
  assert.equal(sizeRes.ok, false);
  assert.match(sizeRes.errors[0], /65536/);
});

test('sanitizeCsvCell and formatAttendanceCsv neutralize formula injection and format 2D coordinates', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(sanitizeCsvCell('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvCell('-cmd'), "'-cmd");
  assert.equal(sanitizeCsvCell('@host'), "'@host");
  assert.equal(sanitizeCsvCell('\tval'), "'\tval");
  assert.equal(sanitizeCsvCell('\rval'), "'\rval");
  assert.equal(sanitizeCsvCell('(X: -40, Y: 20)'), '(X: -40, Y: 20)');

  const csv = formatAttendanceCsv({
    roomCode: 'ABCD',
    participants: [
      { id: 'p1', name: '=CMD()', avatar: '🦊', created_at: '2026-01-01T00:00:00Z' }
    ],
    questions: [
      { id: 'q1', mode: '2d', prompt: 'Axis Q', order_index: 0 },
      { id: 'q2', mode: 'mcq', prompt: 'Pick Q', order_index: 1 }
    ],
    votes: [
      { participant_id: 'p1', question_id: 'q1', payload: { x: -40, y: 20 } },
      { participant_id: 'p1', question_id: 'q2', payload: { choiceIndex: 0, choiceLabel: '+OptionA' } }
    ]
  });

  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^Name,Avatar,Joined At,Questions Answered,Total Questions,Q1: Axis Q,Q2: Pick Q$/);
  assert.ok(lines[1].startsWith("'=CMD(),🦊,2026-01-01T00:00:00Z,2,2,\"(X: -40, Y: 20)\",'+OptionA"));
});

test('clustering helpers map coordinates, colors, current targets, and evolving segments', () => {
  assert.deepEqual(pointerToGridXY(0, 0, 200, 200), { x: -100, y: 100 });
  assert.deepEqual(pointerToGridXY(100, 100, 200, 200), { x: 0, y: 0 });
  assert.deepEqual(pointerToGridXY(300, 300, 200, 200), { x: 100, y: -100 });
  assert.deepEqual(gridXYToPercent(-100, 100), { leftPct: 0, topPct: 0 });
  assert.deepEqual(gridXYToPercent(100, -100), { leftPct: 100, topPct: 100 });

  assert.equal(quadrantColor(10, 10), '#34d399');
  assert.equal(quadrantColor(-10, 10), '#38bdf8');
  assert.equal(quadrantColor(-10, -10), '#f87171');
  assert.equal(quadrantColor(10, -10), '#fbbf24');

  const participants = [
    { id: 'p1', name: 'Alice', avatar: '🦊', kicked: false },
    { id: 'p2', name: 'Bob', avatar: '🐼', kicked: false },
    { id: 'p3', name: 'Kicked', avatar: '🐝', kicked: true }
  ];
  const targets = computeCurrentTargets(
    participants,
    [{ participant_id: 'p1', payload: { x: 50, y: 50 } }],
    800,
    600
  );
  assert.equal(targets.length, 2);
  assert.equal(targets[0].voted, true);
  assert.equal(targets[1].voted, false);

  const q2d = [{ id: 'q1', mode: '2d' }];
  const segClose = computeEvolvingSegments(participants, q2d, [
    { question_id: 'q1', participant_id: 'p1', payload: { x: 40, y: 40 } },
    { question_id: 'q1', participant_id: 'p2', payload: { x: 45, y: 42 } }
  ], 800, 600);
  assert.equal(segClose.links.length, 1);
  assert.equal(segClose.links[0].distance, 48);
  assert.ok(segClose.links[0].strength > 0);

  const segFar = computeEvolvingSegments(participants, q2d, [
    { question_id: 'q1', participant_id: 'p1', payload: { x: -90, y: -90 } },
    { question_id: 'q1', participant_id: 'p2', payload: { x: 90, y: 90 } }
  ], 800, 600);
  assert.equal(segFar.links.length, 0);
});

test('crypto helpers generate valid room codes and deterministic SHA-256 host tokens', async () => {
  for (let i = 0; i < 20; i += 1) {
    const code = generateRoomCode(4);
    assert.match(code, ROOM_CODE_RE);
    assert.equal(isValidRoomCode(code), true);
  }
  assert.equal(isValidRoomCode('O01I'), false);
  assert.equal(isValidRoomCode('ABC'), false);

  const t1 = await deriveHostToken(' abcd ', ' 1234 ');
  const t2 = await deriveHostToken('ABCD', '1234');
  const t3 = await deriveHostToken('ABCD', '9999');
  assert.match(t1, /^[0-9a-f]{64}$/);
  assert.equal(t1, t2);
  assert.notEqual(t1, t3);
});

test('loadClassroomConfig prefers APP_CONFIG and falls back to same-origin API', async () => {
  const prevAppCfg = globalThis.APP_CONFIG;
  const prevFetch = globalThis.fetch;
  try {
    globalThis.APP_CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-1' };
    const cfg1 = await loadClassroomConfig();
    assert.deepEqual(cfg1, { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-1' });

    delete globalThis.APP_CONFIG;
    let fetchOpts = null;
    globalThis.fetch = async (url, opts) => {
      fetchOpts = { url, opts };
      return {
        ok: true,
        json: async () => ({ supabaseUrl: 'https://y.supabase.co', supabaseAnonKey: 'anon-2' })
      };
    };
    const cfg2 = await loadClassroomConfig();
    assert.deepEqual(cfg2, { supabaseUrl: 'https://y.supabase.co', supabaseAnonKey: 'anon-2' });
    assert.equal(fetchOpts.url, '/api/classroom/config');
    assert.equal(fetchOpts.opts.credentials, 'same-origin');
  } finally {
    if (prevAppCfg === undefined) delete globalThis.APP_CONFIG;
    else globalThis.APP_CONFIG = prevAppCfg;
    globalThis.fetch = prevFetch;
  }
});

test('SQL isolates participant_secrets, validates question config/bounds, and derives MCQ choiceLabel server-side', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const sql = fs.readFileSync(path.join(root, 'supabase', 'supabase_setup.sql'), 'utf8');
  const partTableMatch = sql.match(/create table if not exists public\.participants\s*\(([\s\S]*?)\);/i);
  assert.ok(partTableMatch, 'participants table definition must exist');
  assert.ok(!/client_token/i.test(partTableMatch[1]), 'participants table must not expose client_token');
  assert.match(partTableMatch[1], /char_length\(btrim\(avatar\)\) between 1 and 16/i);

  assert.match(sql, /create table if not exists public\.participant_secrets\s*\(/i);
  assert.match(sql, /alter table public\.participant_secrets enable row level security;/i);
  assert.ok(!/create policy[\s\S]*on public\.participant_secrets/i.test(sql));
  assert.ok(!/supabase_realtime add table public\.participant_secrets/i.test(sql));

  assert.match(sql, /order_index integer not null default 0 check \(order_index >= 0 and order_index <= 1000\)/i);
  assert.match(sql, /jsonb_typeof\(p_config->'options'\) <> 'array' or jsonb_array_length\(p_config->'options'\) not between 2 and 26/i);
  assert.match(sql, /save_question[\s\S]*_validate_question_config\(p_mode, p_config\)/i);
  assert.match(sql, /import_questions_bulk[\s\S]*_validate_question_config\(v_mode, v_cfg\)/i);

  const castVoteMatch = sql.match(/create or replace function public\.cast_vote\([\s\S]*?\$\$;/i);
  assert.ok(castVoteMatch, 'cast_vote function must exist');
  assert.match(castVoteMatch[0], /jsonb_typeof\(v_q\.config->'options'\) <> 'array'/i);
  assert.match(castVoteMatch[0], /v_label := v_q\.config->'options'->>v_idx;/i);
  assert.ok(!/p_payload->>'choiceLabel'/i.test(castVoteMatch[0]), 'cast_vote must never read client choiceLabel');

  const studentApp = fs.readFileSync(path.join(root, 'src', 'student', 'student-app.mjs'), 'utf8');
  assert.match(studentApp, /get_my_participant/);
  assert.ok(!/\.eq\(['"]client_token['"]/.test(studentApp));
});
