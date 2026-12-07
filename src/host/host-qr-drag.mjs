/** Pointer-drag controller for repositioning the floating QR card inside the host stage. */

export function clampQrPosition(x, y, boxW, boxH, stageW, stageH, margin = 8) {
  const maxX = Math.max(margin, stageW - boxW - margin);
  const maxY = Math.max(margin, stageH - boxH - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, x))),
    y: Math.round(Math.min(maxY, Math.max(margin, y)))
  };
}

function getBoxMetrics(qrEl, stageWrapEl) {
  const qrRect = qrEl.getBoundingClientRect();
  const stageRect = stageWrapEl.getBoundingClientRect();
  return {
    qrRect,
    stageRect,
    boxW: qrRect.width || qrEl.offsetWidth || 170,
    boxH: qrRect.height || qrEl.offsetHeight || 200,
    stageW: stageRect.width || stageWrapEl.clientWidth || 800,
    stageH: stageRect.height || stageWrapEl.clientHeight || 520
  };
}

function ensureHandle(qrEl) {
  const children = Array.from(qrEl.children || []);
  const existing = children.find((c) => String(c.className || '').includes('qr-drag-handle'));
  if (existing) return existing;

  const handle = document.createElement('div');
  handle.className = 'qr-drag-handle';
  handle.textContent = '⠿ Drag QR';
  if (typeof qrEl.prepend === 'function') qrEl.prepend(handle);
  else if (typeof qrEl.insertBefore === 'function') qrEl.insertBefore(handle, qrEl.firstChild || null);
  else qrEl.appendChild(handle);
  return handle;
}

export function attachQrDrag(qrEl, stageWrapEl) {
  if (!qrEl || !stageWrapEl) return null;
  ensureHandle(qrEl);

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;

  function applyPosition(x, y) {
    qrEl.style.left = `${x}px`;
    qrEl.style.top = `${y}px`;
    qrEl.style.right = 'auto';
    qrEl.style.bottom = 'auto';
  }

  function reclamp() {
    if (!qrEl.style.left || qrEl.style.left === 'auto') return;
    const curX = parseFloat(qrEl.style.left);
    const curY = parseFloat(qrEl.style.top);
    if (!Number.isFinite(curX) || !Number.isFinite(curY)) return;
    const { boxW, boxH, stageW, stageH } = getBoxMetrics(qrEl, stageWrapEl);
    const { x, y } = clampQrPosition(curX, curY, boxW, boxH, stageW, stageH);
    applyPosition(x, y);
  }

  qrEl.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const { qrRect, stageRect } = getBoxMetrics(qrEl, stageWrapEl);
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    origLeft = qrRect.left - stageRect.left;
    origTop = qrRect.top - stageRect.top;
    qrEl.classList.add('dragging');
    qrEl.setPointerCapture?.(e.pointerId);
  });

  qrEl.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const { boxW, boxH, stageW, stageH } = getBoxMetrics(qrEl, stageWrapEl);
    const nextX = origLeft + (e.clientX - startX);
    const nextY = origTop + (e.clientY - startY);
    const { x, y } = clampQrPosition(nextX, nextY, boxW, boxH, stageW, stageH);
    applyPosition(x, y);
  });

  function stopDrag(e) {
    if (!dragging) return;
    dragging = false;
    qrEl.classList.remove('dragging');
    if (e?.pointerId !== undefined) qrEl.releasePointerCapture?.(e.pointerId);
  }

  qrEl.addEventListener('pointerup', stopDrag);
  qrEl.addEventListener('pointercancel', stopDrag);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', reclamp);
  }

  return { reclamp };
}
