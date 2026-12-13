/** Host MCQ results renderer, quiz grading controls, participant roster modal, and CSV download helpers. */
import { computeRosterScores } from '../shared/scoring.mjs';

const OPINION_DEFAULT_LABEL = 'Opinion Poll — No correct answer (Clusters)';

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function parseMcqOptionsInput(rawText) {
  const lines = String(rawText ?? '').split(/\r?\n|\|/).map((s) => s.trim()).filter(Boolean);
  const options = [];
  let starIndex = null;
  let hasMultipleStars = false;
  for (const line of lines) {
    if (!line.startsWith('*')) { options.push(line); continue; }
    const clean = line.slice(1).trim();
    if (!clean) continue;
    if (starIndex !== null) hasMultipleStars = true;
    else starIndex = options.length;
    options.push(clean);
  }
  return { options, starIndex, hasMultipleStars };
}

export function syncCorrectSelectOptions(qMcqOptionsEl, qCorrectSelectEl) {
  if (!qMcqOptionsEl || !qCorrectSelectEl) return;
  const raw = String(qMcqOptionsEl.value ?? '');
  const prevValue = String(qCorrectSelectEl.value ?? '');
  const defaultOpt = makeEl('option', '', OPINION_DEFAULT_LABEL);
  defaultOpt.value = '';

  if (raw.trim() === '') {
    qCorrectSelectEl.replaceChildren(defaultOpt);
    qCorrectSelectEl.value = '';
    return;
  }

  const { options, starIndex, hasMultipleStars } = parseMcqOptionsInput(raw);
  const optionEls = [defaultOpt, ...options.map((optText, idx) => {
    const opt = makeEl('option', '', `Quiz — Correct: ${String.fromCharCode(65 + idx)}) ${optText}`);
    opt.value = String(idx);
    return opt;
  })];
  qCorrectSelectEl.replaceChildren(...optionEls);

  const parsedPrev = Number(prevValue);
  if (prevValue !== '' && Number.isInteger(parsedPrev) && parsedPrev >= 0 && parsedPrev < options.length) qCorrectSelectEl.value = String(parsedPrev);
  else if (prevValue === '' && starIndex !== null && !hasMultipleStars) qCorrectSelectEl.value = String(starIndex);
  else qCorrectSelectEl.value = '';
}

function buildOptionCard(bucket, totalVotes, { isCorrect = false, includePills = true } = {}) {
  const pct = totalVotes > 0 ? Math.round((bucket.voters.length / totalVotes) * 100) : 0;
  const card = makeEl('div', `mcq-result-card${isCorrect ? ' is-correct' : ''}`);
  const head = makeEl('div', '');
  head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';

  const badges = makeEl('div', '');
  badges.style.cssText = 'display:flex;gap:6px;';
  if (isCorrect) badges.appendChild(makeEl('span', 'badge correct-badge', '✓ Correct Answer'));
  badges.appendChild(makeEl('span', 'badge', `${bucket.voters.length} (${pct}%)`));
  head.append(makeEl('strong', '', `${String.fromCharCode(65 + bucket.idx)}. ${bucket.label}`), badges);

  const track = makeEl('div', 'mcq-bar-track');
  const fill = makeEl('div', 'mcq-bar-fill');
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  card.append(head, track);

  if (includePills) {
    const pills = makeEl('div', 'voter-pills');
    for (const v of bucket.voters) pills.appendChild(makeEl('span', 'voter-pill', `${v.avatar} ${v.name}`));
    card.appendChild(pills);
  }
  return card;
}

export function renderMcqResults(containerEl, question, participants, qVotes, isReveal, correctIndex = null) {
  containerEl.replaceChildren();
  const options = Array.isArray(question?.config?.options) ? question.config.options : [];
  const activeById = new Map((participants || []).filter((p) => !p.kicked).map((p) => [p.id, p]));
  const buckets = options.map((label, idx) => ({ idx, label, voters: [] }));
  let totalVotes = 0;

  for (const v of qVotes || []) {
    const idx = Number(v.payload?.choiceIndex);
    const voter = activeById.get(v.participant_id);
    if (voter && idx >= 0 && idx < buckets.length) { buckets[idx].voters.push(voter); totalVotes += 1; }
  }

  if (!isReveal) {
    containerEl.classList.remove('is-opinion');
    const summary = makeEl('div', 'mcq-result-card');
    summary.append(
      makeEl('strong', '', 'Voting in progress'),
      makeEl('p', 'muted-text', `Voting in progress — ${totalVotes} of ${activeById.size} students have voted. Click "Reveal & Cluster" to show results.`)
    );
    containerEl.appendChild(summary);
    return;
  }

  const isGraded = Boolean(question?.config?.isGraded) || (correctIndex !== null && correctIndex !== undefined);
  if (!isGraded) {
    containerEl.classList.add('is-opinion');
    const row = makeEl('div', 'mcq-columns-row');
    row.style.gridTemplateColumns = `repeat(${Math.max(2, options.length)}, minmax(0, 1fr))`;
    for (const b of buckets) row.appendChild(buildOptionCard(b, totalVotes, { includePills: false }));
    containerEl.appendChild(row);
    return;
  }

  containerEl.classList.remove('is-opinion');
  for (const b of buckets) {
    containerEl.appendChild(buildOptionCard(b, totalVotes, { isCorrect: b.idx === correctIndex, includePills: true }));
  }
}

export function renderRosterModal({ tbodyEl, participants = [], questions = [], votes = [], correctAnswersMap = new Map(), onKick }) {
  tbodyEl.replaceChildren();
  const scored = computeRosterScores({ participants, questions, votes, correctAnswersMap });
  const rows = Array.isArray(scored) ? scored : (scored?.rows || []);
  for (const [idx, row] of rows.entries()) {
    const p = row.participant || row;
    const gradedCount = row.gradedQuestionsCount ?? scored?.gradedQuestionsCount ?? 0;
    const tr = document.createElement('tr');
    const tdAction = document.createElement('td');
    if (!p.kicked) {
      const btn = makeEl('button', 'btn btn-danger', 'Remove');
      btn.type = 'button';
      btn.addEventListener('click', () => onKick?.(p));
      tdAction.appendChild(btn);
    }
    tr.append(
      makeEl('td', '', `#${row.rank ?? idx + 1}`),
      makeEl('td', '', `${p.avatar} ${p.name}`),
      makeEl('td', '', gradedCount > 0 ? `🏆 ${row.correctCount ?? 0} / ${gradedCount}` : '—'),
      makeEl('td', 'muted-text', `${row.answeredCount ?? 0} / ${row.totalQuestions ?? questions.length}`),
      makeEl('td', '', p.kicked ? 'Removed' : 'Active'),
      tdAction
    );
    tbodyEl.appendChild(tr);
  }
}

export function downloadTextFile(filename, content, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function setHostMsg(el, msg) {
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

export function buildQuestionConfig(dom, defaults) {
  const mode = dom.qModeSelect.value;
  const prompt = dom.qPromptInput.value.trim();
  if (!prompt) return { error: 'Question prompt is required.' };
  if (mode === '2d') {
    return {
      mode, prompt, correctIndex: null,
      config: {
        xMin: dom.qXMin.value.trim() || defaults.xMin, xMax: dom.qXMax.value.trim() || defaults.xMax,
        yMin: dom.qYMin.value.trim() || defaults.yMin, yMax: dom.qYMax.value.trim() || defaults.yMax
      }
    };
  }
  const { options, starIndex, hasMultipleStars } = parseMcqOptionsInput(dom.qMcqOptions.value);
  if (options.length < 2) return { error: 'Provide at least 2 MCQ options.' };
  const selVal = dom.qCorrectSelect?.value ?? '';
  let correctIndex = starIndex;
  if (selVal !== '') {
    const parsed = Number(selVal);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed >= options.length) return { error: 'Selected correct choice is out of range.' };
    correctIndex = parsed;
  } else if (hasMultipleStars) {
    return { error: 'Only one MCQ option may start with * unless a correct choice is selected in the dropdown.' };
  }
  return { mode, prompt, config: correctIndex !== null ? { options, isGraded: true } : { options }, correctIndex };
}

export function stepQuestion(questions, currentQuestionId, delta) {
  if (!Array.isArray(questions) || questions.length === 0) return null;
  const idx = questions.findIndex((q) => q.id === currentQuestionId);
  if (idx === -1) return delta >= 0 ? questions[0] : questions[questions.length - 1];
  return questions[(idx + delta + questions.length) % questions.length];
}

export function renderQueueList(queueListEl, questions, currentQuestionId, correctAnswersMap, onSelect, countBadgeEl = null) {
  if (countBadgeEl) countBadgeEl.textContent = String(questions.length);
  queueListEl.replaceChildren();
  for (const [idx, q] of questions.entries()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `queue-item${currentQuestionId === q.id ? ' active' : ''}`;
    const quizTag = (q.config?.isGraded || correctAnswersMap.has(q.id)) ? ' QUIZ' : '';
    btn.textContent = `${idx + 1}. [${q.mode.toUpperCase()}${quizTag}] ${q.prompt}`;
    btn.addEventListener('click', () => onSelect(q.id));
    queueListEl.appendChild(btn);
  }
}

export function createConfirmModalController(dom) {
  let confirmInFlight = false;
  let pendingConfirm = null;
  const close = () => {
    if (confirmInFlight) return;
    dom.resetModalBackdrop.classList.add('hidden');
    pendingConfirm = null;
  };
  dom.btnCancelReset.addEventListener('click', close);
  document?.addEventListener?.('keydown', (e) => {
    if (e.key === 'Escape' && !dom.resetModalBackdrop.classList.contains('hidden')) close();
  });
  dom.btnConfirmReset.addEventListener('click', async () => {
    if (confirmInFlight || !pendingConfirm) return;
    confirmInFlight = true;
    dom.btnConfirmReset.disabled = true;
    try {
      await pendingConfirm();
    } finally {
      confirmInFlight = false;
      dom.btnConfirmReset.disabled = false;
      dom.resetModalBackdrop.classList.add('hidden');
      pendingConfirm = null;
    }
  });
  return function openConfirm({ title, body, confirmText, onConfirm }) {
    if (confirmInFlight) return;
    if (dom.resetModalTitle) dom.resetModalTitle.textContent = title;
    if (dom.resetModalBody) dom.resetModalBody.textContent = body;
    dom.btnConfirmReset.textContent = confirmText;
    pendingConfirm = onConfirm;
    dom.resetModalBackdrop.classList.remove('hidden');
    dom.btnCancelReset.focus?.();
  };
}

export function wireResetQuizModal({ sb, dom, state, refreshAll, openConfirm: openConfirmArg }) {
  const openConfirm = openConfirmArg || createConfirmModalController(dom);
  dom.btnResetQuiz.addEventListener('click', () => {
    if (!state.session) { setHostMsg(dom.sessionError, 'Create or load a session first.'); return; }
    openConfirm({
      title: 'Reset Quiz Scores?',
      body: 'Clear all student votes and reset everyone back to 0 so this quiz can be taken again? Joined students and questions stay in the room.',
      confirmText: 'Reset Quiz to 0',
      onConfirm: async () => {
        const { data, error } = await sb.rpc('reset_session_quiz', {
          p_session_id: state.session.id, p_host_token: state.hostToken
        });
        if (error) { setHostMsg(dom.sessionError, error.message); return; }
        setHostMsg(dom.sessionError, '');
        if (data) state.session = data;
        state.votes = [];
        await refreshAll();
      }
    });
  });
  return openConfirm;
}
