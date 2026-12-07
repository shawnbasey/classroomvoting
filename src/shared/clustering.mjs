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
        return {
          id: p.id,
          participant: p,
          voted: false,
          gridX: null,
          gridY: null,
          tx: width / 2,
          ty: height / 2,
          color: '#64748b'
        };
      }
      const gx = clamp(Math.round(vote.payload.x), -100, 100);
      const gy = clamp(Math.round(vote.payload.y), -100, 100);
      const { tx, ty } = gridToStageCoords(gx, gy, width, height, padding);
      return {
        id: p.id,
        participant: p,
        voted: true,
        gridX: gx,
        gridY: gy,
        tx,
        ty,
        color: quadrantColor(gx, gy)
      };
    });
}

export function computeEvolvingSegments(participants, questions2d, allVotes, width, height, padding = 64) {
  const qIds = new Set((questions2d || []).map((q) => q.id));
  const byPid = new Map();

  for (const v of allVotes || []) {
    if (!qIds.has(v.question_id) || !v.payload) continue;
    if (typeof v.payload.x !== 'number' || typeof v.payload.y !== 'number') continue;
    if (!byPid.has(v.participant_id)) byPid.set(v.participant_id, new Map());
    byPid.get(v.participant_id).set(v.question_id, {
      x: clamp(Math.round(v.payload.x), -100, 100),
      y: clamp(Math.round(v.payload.y), -100, 100)
    });
  }

  const active = (participants || []).filter((p) => !p.kicked);
  const nodes = active.map((p) => {
    const qMap = byPid.get(p.id) || new Map();
    if (qMap.size === 0) {
      return {
        id: p.id,
        participant: p,
        answeredCount: 0,
        avgX: null,
        avgY: null,
        tx: width / 2,
        ty: height / 2,
        color: '#64748b'
      };
    }
    let sx = 0;
    let sy = 0;
    for (const pt of qMap.values()) {
      sx += pt.x;
      sy += pt.y;
    }
    const avgX = Math.round(sx / qMap.size);
    const avgY = Math.round(sy / qMap.size);
    const { tx, ty } = gridToStageCoords(avgX, avgY, width, height, padding);
    return {
      id: p.id,
      participant: p,
      answeredCount: qMap.size,
      avgX,
      avgY,
      tx,
      ty,
      color: quadrantColor(avgX, avgY)
    };
  });

  const maxDist = Math.hypot(200, 200);
  const links = [];
  for (let i = 0; i < active.length; i += 1) {
    const mapA = byPid.get(active[i].id);
    if (!mapA || mapA.size === 0) continue;
    for (let j = i + 1; j < active.length; j += 1) {
      const mapB = byPid.get(active[j].id);
      if (!mapB || mapB.size === 0) continue;
      let shared = 0;
      let sumDist = 0;
      for (const [qid, ptA] of mapA.entries()) {
        const ptB = mapB.get(qid);
        if (!ptB) continue;
        shared += 1;
        sumDist += Math.hypot(ptA.x - ptB.x, ptA.y - ptB.y);
      }
      if (shared > 0) {
        const similarity = 1 - (sumDist / shared) / maxDist;
        if (similarity > 0.72) {
          links.push({
            source: active[i].id,
            target: active[j].id,
            distance: 48,
            strength: (similarity - 0.72) * 1.4,
            similarity,
            shared
          });
        }
      }
    }
  }

  return { nodes, links };
}
