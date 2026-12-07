/** D3 force-directed SVG cluster stage for Lobby, Voting, and 2D Reveal modes. */
import { DEFAULT_2D_LABELS } from '../shared/constants.mjs';
import { computeCurrentTargets, computeEvolvingSegments } from '../shared/clustering.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = '') {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text) node.textContent = text;
  return node;
}

export function createStageRenderer({
  svgEl: svg,
  tooltipEl,
  forceSimulation,
  forceX,
  forceY,
  forceCollide,
  forceLink,
  onKickParticipant
}) {
  let sim = null;
  const posCache = new Map();

  function stop() {
    if (sim) {
      sim.stop();
      sim = null;
    }
  }

  function showTooltip(event, text) {
    if (!tooltipEl) return;
    tooltipEl.textContent = text;
    tooltipEl.classList.remove('hidden');
    tooltipEl.style.left = `${event.clientX + 12}px`;
    tooltipEl.style.top = `${event.clientY + 12}px`;
  }

  function hideTooltip() {
    tooltipEl?.classList.add('hidden');
  }

  function drawAxes(layer, width, height, cfg, padding) {
    const cx = width / 2;
    const cy = height / 2;
    const labels = {
      xMin: cfg?.xMin || DEFAULT_2D_LABELS.xMin,
      xMax: cfg?.xMax || DEFAULT_2D_LABELS.xMax,
      yMin: cfg?.yMin || DEFAULT_2D_LABELS.yMin,
      yMax: cfg?.yMax || DEFAULT_2D_LABELS.yMax
    };

    layer.append(
      svgEl('line', { x1: padding, y1: cy, x2: width - padding, y2: cy, stroke: '#475569', 'stroke-width': 1.5, 'stroke-dasharray': '6 6' }),
      svgEl('line', { x1: cx, y1: padding, x2: cx, y2: height - padding, stroke: '#475569', 'stroke-width': 1.5, 'stroke-dasharray': '6 6' }),
      svgEl('text', { x: cx, y: 26, fill: '#94a3b8', 'font-size': 13, 'text-anchor': 'middle' }, labels.yMax),
      svgEl('text', { x: cx, y: height - 14, fill: '#94a3b8', 'font-size': 13, 'text-anchor': 'middle' }, labels.yMin),
      svgEl('text', { x: 14, y: cy - 8, fill: '#94a3b8', 'font-size': 13, 'text-anchor': 'start' }, labels.xMin),
      svgEl('text', { x: width - 14, y: cy - 8, fill: '#94a3b8', 'font-size': 13, 'text-anchor': 'end' }, labels.xMax)
    );
  }

  function render({ status, question, questions2d, participants, qVotes, allVotes, clusterMode }) {
    stop();
    const rect = svg.getBoundingClientRect();
    const width = Math.max(480, Math.round(rect.width || 800));
    const height = Math.max(340, Math.round(rect.height || 520));
    const padding = 64;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.replaceChildren();

    const active = (participants || []).filter((p) => !p.kicked);
    const bgLayer = svgEl('g');
    const linkLayer = svgEl('g');
    const nodeLayer = svgEl('g');
    svg.append(bgLayer, linkLayer, nodeLayer);

    let nodes = [];
    let links = [];

    if (status === 'LOBBY') {
      nodes = active.map((p) => ({ id: p.id, participant: p, tx: width / 2, ty: height / 2, color: '#38bdf8' }));
    } else if (status === 'VOTING') {
      const votedIds = new Set((qVotes || []).map((v) => v.participant_id));
      bgLayer.append(
        svgEl('text', { x: width * 0.32, y: 34, fill: '#94a3b8', 'font-size': 14, 'text-anchor': 'middle' }, 'Thinking...'),
        svgEl('text', { x: width * 0.68, y: 34, fill: '#34d399', 'font-size': 14, 'text-anchor': 'middle' }, 'Voted')
      );
      nodes = active.map((p) => {
        const voted = votedIds.has(p.id);
        return {
          id: p.id,
          participant: p,
          voted,
          tx: voted ? width * 0.68 : width * 0.32,
          ty: height / 2,
          color: voted ? '#34d399' : '#64748b'
        };
      });
    } else if (status === 'REVEAL' && question?.mode === '2d') {
      drawAxes(bgLayer, width, height, question.config, padding);
      if (clusterMode === 'evolving') {
        const seg = computeEvolvingSegments(active, questions2d, allVotes, width, height, padding);
        nodes = seg.nodes;
        links = seg.links;
      } else {
        nodes = computeCurrentTargets(active, qVotes, width, height, padding);
      }
    }

    for (const n of nodes) {
      const prev = posCache.get(n.id);
      n.x = prev ? prev.x : n.tx;
      n.y = prev ? prev.y : n.ty;
    }

    const linkEls = links.map((lnk) => {
      const line = svgEl('line', { stroke: '#38bdf8', 'stroke-opacity': 0.35, 'stroke-width': 2 });
      linkLayer.appendChild(line);
      return { lnk, line };
    });

    const nodeEls = nodes.map((n) => {
      const g = svgEl('g', { style: 'cursor:pointer;' });
      const circle = svgEl('circle', { r: 22, fill: '#1e293b', stroke: n.color, 'stroke-width': 3 });
      const emoji = svgEl('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 20 }, n.participant.avatar);
      const label = svgEl('text', { y: 34, fill: '#cbd5e1', 'font-size': 11, 'text-anchor': 'middle' }, n.participant.name.slice(0, 14));
      g.append(circle, emoji, label);

      g.addEventListener('mouseenter', (e) => {
        let tip = `${n.participant.avatar} ${n.participant.name}`;
        if (typeof n.gridX === 'number') tip += ` — (X: ${n.gridX}, Y: ${n.gridY})`;
        else if (typeof n.avgX === 'number') tip += ` — Avg (${n.avgX}, ${n.avgY}) across ${n.answeredCount} Qs`;
        showTooltip(e, tip);
      });
      g.addEventListener('mousemove', (e) => showTooltip(e, tooltipEl.textContent));
      g.addEventListener('mouseleave', hideTooltip);
      g.addEventListener('click', () => onKickParticipant?.(n.participant));

      nodeLayer.appendChild(g);
      return { n, g };
    });

    const xStrength = status === 'LOBBY' ? 0.06 : 0.25;
    const yStrength = status === 'LOBBY' ? 0.06 : 0.25;
    sim = forceSimulation(nodes)
      .force('x', forceX((d) => d.tx).strength(xStrength))
      .force('y', forceY((d) => d.ty).strength(yStrength))
      .force('collide', forceCollide(28));

    if (links.length > 0 && forceLink) {
      sim.force('link', forceLink(links).id((d) => d.id).distance((l) => l.distance).strength((l) => l.strength));
    }

    sim.on('tick', () => {
      for (const { n, g } of nodeEls) {
        posCache.set(n.id, { x: n.x, y: n.y });
        g.setAttribute('transform', `translate(${n.x.toFixed(1)}, ${n.y.toFixed(1)})`);
      }
      for (const { lnk, line } of linkEls) {
        if (typeof lnk.source === 'object' && typeof lnk.target === 'object') {
          line.setAttribute('x1', lnk.source.x.toFixed(1));
          line.setAttribute('y1', lnk.source.y.toFixed(1));
          line.setAttribute('x2', lnk.target.x.toFixed(1));
          line.setAttribute('y2', lnk.target.y.toFixed(1));
        }
      }
    });
  }

  return { render, stop };
}
