/** Bounded RFC 4180 question CSV parser and formula-safe attendance CSV exporter. */
import { CSV_HEADERS, DEFAULT_2D_LABELS } from './constants.mjs';

export const MAX_CSV_BYTES = 65536;
export const MAX_CSV_ROWS = 200;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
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

function validateQuestionRow(cells, rowNum) {
  if (cells.length !== 7) {
    return { error: `Row ${rowNum}: expected 7 columns, got ${cells.length}` };
  }
  const mode = cells[0].toLowerCase();
  const prompt = cells[1];
  if (mode !== '2d' && mode !== 'mcq') {
    return { error: `Row ${rowNum}: invalid mode "${cells[0]}" (expected 2d or mcq)` };
  }
  if (!prompt) {
    return { error: `Row ${rowNum}: prompt cannot be empty` };
  }

  if (mode === '2d') {
    return {
      question: {
        mode: '2d',
        prompt,
        config: {
          xMin: cells[2] || DEFAULT_2D_LABELS.xMin,
          xMax: cells[3] || DEFAULT_2D_LABELS.xMax,
          yMin: cells[4] || DEFAULT_2D_LABELS.yMin,
          yMax: cells[5] || DEFAULT_2D_LABELS.yMax
        }
      }
    };
  }

  const rawOptions = cells[6];
  const sep = rawOptions.includes('|') ? '|' : ';';
  const options = rawOptions.split(sep).map((s) => s.trim()).filter(Boolean);
  if (options.length < 2) {
    return { error: `Row ${rowNum}: MCQ requires at least 2 options` };
  }
  return { question: { mode: 'mcq', prompt, config: { options } } };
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
  const headerMatches = header.length === CSV_HEADERS.length
    && CSV_HEADERS.every((expected, idx) => header[idx] === expected);
  if (!headerMatches) {
    return { ok: false, errors: [`Invalid CSV header; expected ${CSV_HEADERS.join(',')}`] };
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
    const cells = dataRows[i].map((c) => c.trim());
    const result = validateQuestionRow(cells, i + 2);
    if (result.error) {
      errors.push(result.error);
    } else {
      questions.push(result.question);
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, questions };
}

export function formatAttendanceCsv({ participants = [], questions = [], votes = [] }) {
  const sortedQuestions = [...questions].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const voteLookup = new Map();
  for (const v of votes) {
    voteLookup.set(`${v.participant_id}:${v.question_id}`, v);
  }

  const headers = [
    'Name',
    'Avatar',
    'Joined At',
    'Questions Answered',
    'Total Questions',
    ...sortedQuestions.map((q, idx) => `Q${idx + 1}: ${q.prompt}`)
  ];

  const lines = [headers.map(encodeCsvField).join(',')];
  for (const p of participants) {
    let answered = 0;
    const qCells = sortedQuestions.map((q) => {
      const vote = voteLookup.get(`${p.id}:${q.id}`);
      if (!vote || !vote.payload) return '';
      answered += 1;
      if (q.mode === '2d') {
        const x = Number(vote.payload.x ?? 0);
        const y = Number(vote.payload.y ?? 0);
        return `(X: ${x}, Y: ${y})`;
      }
      return vote.payload.choiceLabel ?? '';
    });

    const row = [
      p.name ?? '',
      p.avatar ?? '',
      p.created_at ?? '',
      String(answered),
      String(sortedQuestions.length),
      ...qCells
    ];
    lines.push(row.map(encodeCsvField).join(','));
  }

  return lines.join('\r\n');
}
