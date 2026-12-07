/** Host MCQ results renderer, participant roster modal, and CSV download helpers. */
function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function renderMcqResults(containerEl, question, participants, qVotes, isReveal) {
  containerEl.replaceChildren();
  const options = Array.isArray(question?.config?.options) ? question.config.options : [];
  const activeById = new Map();
  for (const p of participants || []) {
    if (!p.kicked) activeById.set(p.id, p);
  }

  const buckets = options.map((label, idx) => ({ idx, label, voters: [] }));
  let totalVotes = 0;
  for (const v of qVotes || []) {
    const idx = Number(v.payload?.choiceIndex);
    const voter = activeById.get(v.participant_id);
    if (voter && idx >= 0 && idx < buckets.length) {
      buckets[idx].voters.push(voter);
      totalVotes += 1;
    }
  }

  if (!isReveal) {
    const summary = makeEl('div', 'mcq-result-card');
    summary.append(
      makeEl('strong', '', 'Voting in progress'),
      makeEl('p', 'muted-text', `${totalVotes} of ${activeById.size} students have voted. Click "Reveal & Cluster" to show breakdown.`)
    );
    containerEl.appendChild(summary);
    return;
  }

  for (const b of buckets) {
    const pct = totalVotes > 0 ? Math.round((b.voters.length / totalVotes) * 100) : 0;
    const card = makeEl('div', 'mcq-result-card');
    const head = makeEl('div', '', '');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.append(
      makeEl('strong', '', `${String.fromCharCode(65 + b.idx)}. ${b.label}`),
      makeEl('span', 'badge', `${b.voters.length} (${pct}%)`)
    );

    const track = makeEl('div', 'mcq-bar-track');
    const fill = makeEl('div', 'mcq-bar-fill');
    fill.style.width = `${pct}%`;
    track.appendChild(fill);

    const pills = makeEl('div', 'voter-pills');
    for (const voter of b.voters) {
      pills.appendChild(makeEl('span', 'voter-pill', `${voter.avatar} ${voter.name}`));
    }

    card.append(head, track, pills);
    containerEl.appendChild(card);
  }
}

export function renderRosterModal({ tbodyEl, participants, onKick }) {
  tbodyEl.replaceChildren();
  for (const p of participants || []) {
    const tr = document.createElement('tr');
    const tdName = makeEl('td', '', `${p.avatar} ${p.name}`);
    const tdJoined = makeEl('td', 'muted-text', p.created_at ? new Date(p.created_at).toLocaleTimeString() : '');
    const tdStatus = makeEl('td', '', p.kicked ? 'Removed' : 'Active');
    const tdAction = document.createElement('td');

    if (!p.kicked) {
      const btn = makeEl('button', 'btn btn-danger', 'Remove');
      btn.type = 'button';
      btn.addEventListener('click', () => onKick(p));
      tdAction.appendChild(btn);
    }
    tr.append(tdName, tdJoined, tdStatus, tdAction);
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
      mode,
      prompt,
      config: {
        xMin: dom.qXMin.value.trim() || defaults.xMin,
        xMax: dom.qXMax.value.trim() || defaults.xMax,
        yMin: dom.qYMin.value.trim() || defaults.yMin,
        yMax: dom.qYMax.value.trim() || defaults.yMax
      }
    };
  }
  const options = dom.qMcqOptions.value.split(/\r?\n|\|/).map((s) => s.trim()).filter(Boolean);
  if (options.length < 2) return { error: 'Provide at least 2 MCQ options.' };
  return { mode, prompt, config: { options } };
}
