/** 2D coordinate mapping, quadrant coloring, and evolving similarity graph targets. */
function clamp(num, min, max) {
  return Math.max(min, Math.min(max, num));
}

export function pointerToGridXY(px, py, width, height) {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  const cx = clamp(px, 0, safeW);
  const cy = clamp(py, 0, safeH);
  const rawX = Math.round(((cx / safeW) * 2 - 1) * 100);
  const rawY = Math.round((1 - (cy / safeH) * 2) * 100);
  return {
    x: rawX === 0 ? 0 : rawX,
    y: rawY === 0 ? 0 : rawY
  };
}

export function gridXYToPercent(x, y) {
  const cx = clamp(Number(x) || 0, -100, 100);
  const cy = clamp(Number(y) || 0, -100, 100);
  return {
    leftPct: ((cx + 100) / 200) * 100,
    topPct: ((100 - cy) / 200) * 100
  };
}

export function quadrantColor(x, y) {
  if (x >= 0 && y >= 0) return '#34d399';
  if (x < 0 && y >= 0) return '#38bdf8';
  if (x < 0 && y < 0) return '#f87171';
  return '#fbbf24';
}

function gridToStageCoords(gx, gy, width, height, padding) {
  const innerW = Math.max(40, width - padding * 2);
  const innerH = Math.max(40, height - padding * 2);
  return {
    tx: padding + ((clamp(gx, -100, 100) + 100) / 200) * innerW,
    ty: padding + ((100 - clamp(gy, -100, 100)) / 200) * innerH
  };
}

export function computeCurrentTargets(participants, qVotes, width, height, padding = 64) {
  const voteByPid = new Map();
  for (const v of qVotes || []) {
    voteByPid.set(v.participant_id, v);
  }

  return (participants || [])
    .filter((p) => !p.kicked)
    .map((p) => {
      const vote = voteByPid.get(p.id);
      if (!vote || !vote.payload || typeof vote.payload.x !== 'number') {
        return { id: p.id, participant: p, voted: false, gridX: null, gridY: null, tx: width / 2, ty: height / 2, color: '#64748b' };
      }
      const gx = clamp(Math.round(vote.payload.x), -100, 100);
      const gy = clamp(Math.round(vote.payload.y), -100, 100);
      const { tx, ty } = gridToStageCoords(gx, gy, width, height, padding);
      return { id: p.id, participant: p, voted: true, gridX: gx, gridY: gy, tx, ty, color: quadrantColor(gx, gy) };
    });
}

const OPINION_PALETTE = ['#38bdf8', '#34d399', '#fbbf24', '#c084fc', '#f472b6', '#fb7185'];

function isOpinionQuestion(q) {
  return Boolean(q) && (q.mode === '2d' || (q.mode === 'mcq' && !q.config?.isGraded));
}

function collectOpinionVotesByParticipant(opinionQuestions, allVotes) {
  const qById = new Map();
  for (const q of opinionQuestions || []) {
    if (isOpinionQuestion(q)) qById.set(q.id, q);
  }
  const byPid = new Map();
  for (const v of allVotes || []) {
    const q = qById.get(v.question_id);
    if (!q || !v.payload) continue;
    let parsed = null;
    if (q.mode === '2d' && typeof v.payload.x === 'number' && typeof v.payload.y === 'number') {
      parsed = {
        mode: '2d',
        x: clamp(Math.round(v.payload.x), -100, 100),
        y: clamp(Math.round(v.payload.y), -100, 100)
      };
    } else if (q.mode === 'mcq' && typeof v.payload.choiceIndex === 'number') {
      parsed = { mode: 'mcq', choiceIndex: v.payload.choiceIndex };
    }
    if (!parsed) continue;
    if (!byPid.has(v.participant_id)) byPid.set(v.participant_id, new Map());
    byPid.get(v.participant_id).set(v.question_id, parsed);
  }
  return byPid;
}

export function computeCumulativeSimilarityLinks(activeParticipants, opinionQuestions, allVotes, { distance = 40 } = {}) {
  const active = activeParticipants || [];
  const byPid = collectOpinionVotesByParticipant(opinionQuestions, allVotes);
  const maxDist = Math.hypot(200, 200);
  const links = [];

  for (let i = 0; i < active.length; i += 1) {
    const mapA = byPid.get(active[i].id);
    if (!mapA || mapA.size === 0) continue;
    for (let j = i + 1; j < active.length; j += 1) {
      const mapB = byPid.get(active[j].id);
      if (!mapB || mapB.size === 0) continue;
      let shared = 0;
      let simSum = 0;
      for (const [qid, vA] of mapA.entries()) {
        const vB = mapB.get(qid);
        if (!vB) continue;
        shared += 1;
        simSum += vA.mode === '2d'
          ? 1 - Math.hypot(vA.x - vB.x, vA.y - vB.y) / maxDist
          : (vA.choiceIndex === vB.choiceIndex ? 1 : 0);
      }
      if (shared > 0) {
        const similarity = simSum / shared;
        if (similarity >= 0.65) {
          links.push({ source: active[i].id, target: active[j].id, distance, strength: (similarity - 0.6) * 1.35, similarity, shared });
        }
      }
    }
  }
  return links;
}

export function computeEvolvingSegments(participants, opinionQuestions, allVotes, width, height, padding = 64) {
  const byPid = collectOpinionVotesByParticipant(opinionQuestions, allVotes);
  const active = (participants || []).filter((p) => !p.kicked);
  const nodes = active.map((p) => {
    const qMap = byPid.get(p.id) || new Map();
    const pts2d = Array.from(qMap.values()).filter((v) => v.mode === '2d');
    if (pts2d.length === 0) {
      return { id: p.id, participant: p, answeredCount: qMap.size, avgX: null, avgY: null, tx: width / 2, ty: height / 2, color: '#64748b' };
    }
    let sx = 0;
    let sy = 0;
    for (const pt of pts2d) { sx += pt.x; sy += pt.y; }
    const avgX = Math.round(sx / pts2d.length);
    const avgY = Math.round(sy / pts2d.length);
    const { tx, ty } = gridToStageCoords(avgX, avgY, width, height, padding);
    return { id: p.id, participant: p, answeredCount: qMap.size, avgX, avgY, tx, ty, color: quadrantColor(avgX, avgY) };
  });

  const links = computeCumulativeSimilarityLinks(active, opinionQuestions, allVotes, { distance: 48 });
  return { nodes, links };
}

export function computeOpinionMcqCluster(participants, currentQuestion, allOpinionQuestionsSoFar, allVotes, width, height, padding = 48) {
  const options = Array.isArray(currentQuestion?.config?.options) ? currentQuestion.config.options : [];
  const nCols = Math.max(2, options.length);
  const colW = (width - 2 * padding) / nCols;
  const colCenterX = (idx) => padding + colW * (idx + 0.5);
  const active = (participants || []).filter((p) => !p.kicked);
  const activeIds = new Set(active.map((p) => p.id));

  const voteByPid = new Map();
  const counts = new Array(options.length).fill(0);
  let totalVotes = 0;
  for (const v of allVotes || []) {
    if (v.question_id !== currentQuestion?.id || !activeIds.has(v.participant_id)) continue;
    const idx = v.payload?.choiceIndex;
    if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < options.length) {
      voteByPid.set(v.participant_id, idx);
    }
  }
  for (const idx of voteByPid.values()) {
    counts[idx] += 1;
    totalVotes += 1;
  }

  const columns = options.map((label, idx) => ({
    idx,
    letter: String.fromCharCode(65 + idx),
    label,
    centerX: colCenterX(idx),
    count: counts[idx],
    pct: totalVotes > 0 ? Math.round((counts[idx] / totalVotes) * 100) : 0
  }));

  const unvotedTotal = Math.max(1, active.length - voteByPid.size);
  let unvotedIdx = 0;
  const nodes = active.map((p) => {
    const idx = voteByPid.get(p.id);
    if (idx !== undefined) {
      return { id: p.id, participant: p, voted: true, choiceIndex: idx, choiceLabel: options[idx], tx: colCenterX(idx), ty: height * 0.46, color: OPINION_PALETTE[idx % OPINION_PALETTE.length] };
    }
    const tx = padding + ((unvotedIdx + 0.5) / unvotedTotal) * (width - 2 * padding);
    unvotedIdx += 1;
    return { id: p.id, participant: p, voted: false, choiceIndex: null, choiceLabel: null, tx, ty: height - 26, color: '#64748b' };
  });

  const links = computeCumulativeSimilarityLinks(active, allOpinionQuestionsSoFar, allVotes, { distance: 40 });
  return { columns, nodes, links, totalVotes };
}
