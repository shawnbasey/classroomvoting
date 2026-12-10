/** Bounded RFC 4180 question CSV parser and formula-safe attendance CSV exporter. */
import { CSV_HEADERS, DEFAULT_2D_LABELS } from './constants.mjs';
import { computeRosterScores } from './scoring.mjs';

export const MAX_CSV_BYTES = 65536;
export const MAX_CSV_ROWS = 200;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
}

function unescapeFormulaCell(val) {
  const trimmed = String(val ?? '').trim();
  return /^'(?=[=+\-@\t\r])/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

function encodeCsvField(val) {
  const safe = sanitizeCsvCell(val);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function parseRfc4180Rows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  let fieldStarted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (fieldStarted) {
        return { error: 'Unexpected quote inside unquoted CSV field' };
      }
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
      fieldStarted = false;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      fieldStarted = false;
    } else {
      cell += ch;
      fieldStarted = true;
    }
  }

  if (inQuotes) {
    return { error: 'Unclosed quoted field in CSV' };
  }
  if (fieldStarted || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return { rows };
}

function resolveCorrectOption(rawVal, options, rowNum) {
  if (!rawVal) return { index: null };
  if (/^[A-Za-z]$/.test(rawVal)) {
    const idx = rawVal.toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return { index: idx };
    return { error: `Row ${rowNum}: correct_option "${rawVal}" is out of range for ${options.length} options` };
  }
  if (/^\d+$/.test(rawVal)) {
    const num = Number(rawVal);
    if (num >= 1 && num <= options.length) return { index: num - 1 };
    return { error: `Row ${rowNum}: correct_option "${rawVal}" is out of range (expected 1..${options.length})` };
  }
  const exactIdx = options.indexOf(rawVal);
  if (exactIdx !== -1) return { index: exactIdx };
  return { error: `Row ${rowNum}: correct_option "${rawVal}" did not match any MCQ option` };
}

function splitMcqOptions(raw) {
  const parts = [];
  let cur = '';
  let hasPipeToken = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && (raw[i + 1] === '\\' || raw[i + 1] === '|')) {
      if (raw[i + 1] === '|') hasPipeToken = true;
      cur += raw[i + 1];
      i += 1;
    } else if (ch === '|') {
      hasPipeToken = true;
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  if (hasPipeToken) return parts;
  return raw.includes(';') ? raw.split(';') : parts;
}

function validateQuestionRow(cells, rowNum, expectedCols) {
  if (cells.length !== expectedCols) {
    return { error: `Row ${rowNum}: expected ${expectedCols} columns, got ${cells.length}` };
  }
  const mode = cells[0].toLowerCase();
  const prompt = cells[1];
  if (mode !== '2d' && mode !== 'mcq') {
    return { error: `Row ${rowNum}: invalid mode "${cells[0]}" (expected 2d or mcq)` };
  }
  if (!prompt) {
    return { error: `Row ${rowNum}: prompt cannot be empty` };
  }

  const correctCell = expectedCols === 8 ? cells[7] : '';
  if (mode === '2d') {
    if (correctCell) return { error: `Row ${rowNum}: 2D questions cannot have a correct_option` };
    return {
      question: {
        mode: '2d',
        prompt,
        config: {
          xMin: cells[2] || DEFAULT_2D_LABELS.xMin, xMax: cells[3] || DEFAULT_2D_LABELS.xMax,
          yMin: cells[4] || DEFAULT_2D_LABELS.yMin, yMax: cells[5] || DEFAULT_2D_LABELS.yMax
        }
      }
    };
  }

  const rawParts = splitMcqOptions(cells[6]).map((s) => s.trim()).filter(Boolean);
  let starIndex = null;
  const options = [];
  for (const part of rawParts) {
    if (!part.startsWith('*')) { options.push(part); continue; }
    if (starIndex !== null) return { error: `Row ${rowNum}: multiple MCQ options marked with *` };
    const cleanOpt = part.slice(1).trim();
    if (!cleanOpt) return { error: `Row ${rowNum}: empty MCQ option after *` };
    starIndex = options.length;
    options.push(cleanOpt);
  }
  if (options.length < 2) return { error: `Row ${rowNum}: MCQ requires at least 2 options` };

  const colRes = resolveCorrectOption(correctCell, options, rowNum);
  if (colRes.error) return { error: colRes.error };
  if (starIndex !== null && colRes.index !== null && starIndex !== colRes.index) {
    return { error: `Row ${rowNum}: * option conflicts with correct_option column` };
  }
  const correctIndex = colRes.index !== null ? colRes.index : starIndex;
  return correctIndex !== null
    ? { question: { mode: 'mcq', prompt, config: { options, isGraded: true }, correctIndex } }
    : { question: { mode: 'mcq', prompt, config: { options } } };
}

export function parseQuestionsCsv(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, errors: ['CSV input must be a string'] };
  }
  const clean = rawText.replace(/^\uFEFF/, '');
  const byteLen = new TextEncoder().encode(clean).length;
  if (byteLen > MAX_CSV_BYTES) {
    return { ok: false, errors: [`CSV exceeds maximum size of ${MAX_CSV_BYTES} bytes`] };
  }

  const parsed = parseRfc4180Rows(clean);
  if (parsed.error) {
    return { ok: false, errors: [parsed.error] };
  }

  const nonEmptyRows = parsed.rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
  if (nonEmptyRows.length === 0) {
    return { ok: false, errors: ['CSV file is empty'] };
  }

  const header = nonEmptyRows[0].map((h) => h.trim().toLowerCase());
  const expected8 = [...CSV_HEADERS, 'correct_option'];
  const matches7 = header.length === CSV_HEADERS.length
    && CSV_HEADERS.every((expected, idx) => header[idx] === expected);
  const matches8 = header.length === expected8.length
    && expected8.every((expected, idx) => header[idx] === expected);
  if (!matches7 && !matches8) {
    return { ok: false, errors: [`Invalid CSV header; expected ${CSV_HEADERS.join(',')} (or with correct_option)`] };
  }

  const dataRows = nonEmptyRows.slice(1);
  if (dataRows.length === 0) {
    return { ok: false, errors: ['CSV contains no question rows'] };
  }
  if (dataRows.length > MAX_CSV_ROWS) {
    return { ok: false, errors: [`CSV exceeds maximum of ${MAX_CSV_ROWS} rows`] };
  }

  const questions = [];
  const errors = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const cells = dataRows[i].map(unescapeFormulaCell);
    const result = validateQuestionRow(cells, i + 2, header.length);
    if (result.error) {
      errors.push(result.error);
    } else {
      questions.push(result.question);
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, questions };
}

export function formatAttendanceCsv({ participants = [], questions = [], votes = [], correctAnswersMap = new Map() }) {
  const sortedQuestions = [...questions].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const scored = computeRosterScores({ participants, questions: sortedQuestions, votes, correctAnswersMap });
  const headers = [
    'Rank', 'Name', 'Avatar', 'Correct Answers', 'Graded Questions',
    'Questions Answered', 'Total Questions', 'Joined At',
    ...sortedQuestions.map((q, idx) => `Q${idx + 1}: ${q.prompt}`)
  ];
  const lines = [headers.map(encodeCsvField).join(',')];
  for (const entry of scored) {
    const row = [
      String(entry.rank), entry.participant.name ?? '', entry.participant.avatar ?? '',
      String(entry.correctCount), String(entry.gradedQuestionsCount),
      String(entry.answeredCount), String(entry.totalQuestions),
      entry.participant.created_at ?? '', ...entry.perQuestion
    ];
    lines.push(row.map(encodeCsvField).join(','));
  }
  return lines.join('\r\n');
}

function formatMcqOptionsCell(rawOptions) {
  const opts = Array.isArray(rawOptions) ? rawOptions.map((o) => String(o ?? '')) : [];
  return opts.map((o) => o.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')).join(' | ');
}

export function formatQuestionsCsv(questions = [], correctAnswersMap = new Map()) {
  const sorted = [...questions].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const lines = [[...CSV_HEADERS, 'correct_option'].map(encodeCsvField).join(',')];
  for (const q of sorted) {
    const cfg = q?.config || {};
    if (q?.mode === '2d') {
      lines.push([
        '2d', q.prompt ?? '', cfg.xMin ?? DEFAULT_2D_LABELS.xMin, cfg.xMax ?? DEFAULT_2D_LABELS.xMax,
        cfg.yMin ?? DEFAULT_2D_LABELS.yMin, cfg.yMax ?? DEFAULT_2D_LABELS.yMax, '', ''
      ].map(encodeCsvField).join(','));
      continue;
    }
    const opts = Array.isArray(cfg.options) ? cfg.options : [];
    const mapVal = typeof correctAnswersMap?.get === 'function' ? correctAnswersMap.get(q.id) : correctAnswersMap?.[q.id];
    const correctIdx = typeof mapVal === 'number' ? mapVal : (typeof q.correctIndex === 'number' ? q.correctIndex : null);
    const correctCol = (typeof correctIdx === 'number' && correctIdx >= 0 && correctIdx < opts.length) ? String(correctIdx + 1) : '';
    lines.push(['mcq', q.prompt ?? '', '', '', '', '', formatMcqOptionsCell(opts), correctCol].map(encodeCsvField).join(','));
  }
  return lines.join('\r\n');
}
