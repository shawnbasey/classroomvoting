/** Student voting client runtime: room join, Realtime sync, and 2D/MCQ vote submission. */
import { AVATARS, DEFAULT_2D_LABELS } from '../shared/constants.mjs';
import { gridXYToPercent, pointerToGridXY } from '../shared/clustering.mjs';
import { loadClassroomConfig } from '../shared/config-loader.mjs';
import { mountBugReporter } from '../shared/bug-reporter.mjs';
import { isValidRoomCode, normalizeRoomCode } from '../shared/crypto.mjs';
import {
  applyAvatarSelection, buildStudentDom, getClientToken,
  renderMcqOptions, renderPadMarker, setError, showOnly
} from './student-dom.mjs';

export async function initStudentApp({ createSupabaseClient, rootEl } = {}) {
  const mount = rootEl || document.getElementById('studentApp') || document.body;
  const dom = buildStudentDom(mount);
  const cfg = await loadClassroomConfig();
  const sb = createSupabaseClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  if (globalThis.document?.body) mountBugReporter({ sb, getEmail: () => '' });
  const clientToken = getClientToken();

  const state = {
    roomCode: '', session: null, participant: null, question: null,
    myVote: null, selectedAvatar: AVATARS[0], pending2d: null, channel: null
  };

  applyAvatarSelection(dom.avatarButtons, state.selectedAvatar);
  for (const btn of dom.avatarButtons) {
    btn.addEventListener('click', () => {
      state.selectedAvatar = btn.getAttribute('data-avatar');
      applyAvatarSelection(dom.avatarButtons, state.selectedAvatar);
    });
  }

  function showMarker(x, y) {
    const { leftPct, topPct } = gridXYToPercent(x, y);
    renderPadMarker(dom, x, y, leftPct, topPct);
  }

  async function renderClassState() {
    if (!state.session || !state.participant) return;
    showOnly([dom.viewRoom, dom.viewProfile, dom.viewClass], dom.viewClass);
    dom.classHeaderBadge.textContent = `ROOM: ${state.session.room_code}`;
    dom.classParticipantLabel.textContent = `${state.participant.avatar} ${state.participant.name}`;

    const panels = [dom.stateLobby, dom.stateVoting, dom.stateReveal, dom.stateKicked];
    if (state.participant.kicked) { showOnly(panels, dom.stateKicked); return; }
    if (state.session.status === 'LOBBY' || !state.session.current_question_id) {
      state.question = null;
      state.myVote = null;
      state.pending2d = null;
      showOnly(panels, dom.stateLobby);
      return;
    }

    const qId = state.session.current_question_id;
    if (!state.question || state.question.id !== qId) {
      const { data: qData } = await sb.from('questions').select('*').eq('id', qId).maybeSingle();
      state.question = qData || null;
      state.pending2d = null;
    }
    const { data: voteData } = await sb.from('votes').select('*')
      .eq('question_id', qId).eq('participant_id', state.participant.id).maybeSingle();
    if (!voteData && state.myVote) state.pending2d = null;
    state.myVote = voteData || null;
    if (!state.question) { showOnly(panels, dom.stateLobby); return; }

    if (state.session.status === 'REVEAL') {
      showOnly(panels, dom.stateReveal);
      dom.revealPrompt.textContent = state.question.prompt;
      if (state.question.mode === 'mcq' && state.question.config?.isGraded) {
        const { data: revealedIdx } = await sb.rpc('get_revealed_correct_index', { p_question_id: state.question.id });
        const correctIdx = typeof revealedIdx === 'number' ? revealedIdx : null;
        if (typeof correctIdx === 'number') {
          const options = Array.isArray(state.question.config?.options) ? state.question.config.options : [];
          const correctLabel = options[correctIdx];
          if (state.myVote?.payload?.choiceIndex === correctIdx) {
            dom.revealSummary.textContent = `✓ Correct! You voted: ${state.myVote.payload.choiceLabel}`;
          } else if (state.myVote?.payload) {
            const fallbackLabel = `Option ${String.fromCharCode(65 + correctIdx)}`;
            dom.revealSummary.textContent = `✗ Incorrect — Correct answer: ${correctLabel || fallbackLabel} (You voted: ${state.myVote.payload.choiceLabel})`;
          } else {
            dom.revealSummary.textContent = `You did not submit an answer. Correct answer: ${correctLabel || ''}`;
          }
          return;
        }
      }
      if (!state.myVote?.payload) dom.revealSummary.textContent = 'You did not submit an answer for this question.';
      else if (state.question.mode === '2d') dom.revealSummary.textContent = `Your position: (X: ${state.myVote.payload.x}, Y: ${state.myVote.payload.y})`;
      else dom.revealSummary.textContent = `Your choice: ${state.myVote.payload.choiceLabel}`;
      return;
    }

    showOnly(panels, dom.stateVoting);
    setError(dom.voteError, '');
    dom.votingPrompt.textContent = state.question.prompt;

    if (state.question.mode === '2d') {
      dom.padContainer.classList.remove('hidden');
      dom.mcqContainer.classList.add('hidden');
      const cfg2d = state.question.config || {};
      dom.xMinLabel.textContent = cfg2d.xMin || DEFAULT_2D_LABELS.xMin;
      dom.xMaxLabel.textContent = cfg2d.xMax || DEFAULT_2D_LABELS.xMax;
      dom.yMinLabel.textContent = cfg2d.yMin || DEFAULT_2D_LABELS.yMin;
      dom.yMaxLabel.textContent = cfg2d.yMax || DEFAULT_2D_LABELS.yMax;
      const saved = state.myVote?.payload;
      if (state.pending2d) showMarker(state.pending2d.x, state.pending2d.y);
      else if (saved && typeof saved.x === 'number') {
        state.pending2d = { x: saved.x, y: saved.y };
        showMarker(saved.x, saved.y);
      } else {
        dom.padMarker.classList.add('hidden');
        dom.coordReadout.textContent = 'Tap or drag inside the grid';
      }
      dom.submit2dBtn.textContent = saved ? 'Update Position' : 'Submit Position';
      dom.voteStatusMsg.textContent = saved ? 'Vote saved. You may adjust until voting closes.' : '';
    } else {
      dom.padContainer.classList.add('hidden');
      dom.mcqContainer.classList.remove('hidden');
      const options = Array.isArray(state.question.config?.options) ? state.question.config.options : [];
      const selectedIdx = typeof state.myVote?.payload?.choiceIndex === 'number' ? state.myVote.payload.choiceIndex : -1;
      renderMcqOptions(dom.mcqList, options, selectedIdx, (idx) => submitVote({ choiceIndex: idx }));
      dom.voteStatusMsg.textContent = selectedIdx >= 0 ? `Selected: ${state.myVote.payload.choiceLabel}` : 'Tap an option to vote.';
    }
  }

  async function syncFromServer() {
    if (!state.session) return;
    const { data: sess } = await sb.from('sessions').select('*').eq('id', state.session.id).maybeSingle();
    if (sess) state.session = sess;
    if (state.participant) {
      const { data: part } = await sb.from('participants').select('*').eq('id', state.participant.id).maybeSingle();
      if (part) state.participant = part;
    }
    await renderClassState();
  }

  function subscribeRealtime() {
    if (state.channel) sb.removeChannel(state.channel);
    state.channel = sb.channel(`student-${state.session.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter: `id=eq.${state.session.id}` }, (p) => {
        if (p.new) { state.session = p.new; renderClassState(); }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'participants', filter: `id=eq.${state.participant.id}` }, (p) => {
        if (p.new) { state.participant = p.new; renderClassState(); }
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'votes', filter: `participant_id=eq.${state.participant.id}` }, (p) => {
        if (p?.old?.participant_id && p.old.participant_id !== state.participant.id) return;
        renderClassState();
      })
      .subscribe();
  }

  async function submitVote(payload) {
    setError(dom.voteError, '');
    const { data, error } = await sb.rpc('cast_vote', {
      p_question_id: state.question.id, p_participant_id: state.participant.id,
      p_client_token: clientToken, p_payload: payload
    });
    if (error) { setError(dom.voteError, error.message); return; }
    state.myVote = data;
    await renderClassState();
  }

  dom.submit2dBtn.addEventListener('click', () => {
    if (!state.pending2d) { setError(dom.voteError, 'Please tap a position on the grid first.'); return; }
    return submitVote(state.pending2d);
  });

  function handlePadPointer(e) {
    const rect = dom.padBox.getBoundingClientRect();
    const coords = pointerToGridXY(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    state.pending2d = coords;
    showMarker(coords.x, coords.y);
  }

  let dragging = false;
  dom.padBox.addEventListener('pointerdown', (e) => { dragging = true; dom.padBox.setPointerCapture?.(e.pointerId); handlePadPointer(e); });
  dom.padBox.addEventListener('pointermove', (e) => { if (dragging) handlePadPointer(e); });
  dom.padBox.addEventListener('pointerup', () => { dragging = false; });
  dom.padBox.addEventListener('pointercancel', () => { dragging = false; });

  async function openRoom(code) {
    setError(dom.roomError, '');
    const normalized = normalizeRoomCode(code);
    if (!isValidRoomCode(normalized)) { setError(dom.roomError, 'Room code must be 4-8 letters/numbers (A-Z, 2-9).'); return; }
    const { data: sess, error } = await sb.from('sessions').select('*').eq('room_code', normalized).maybeSingle();
    if (error || !sess) { setError(dom.roomError, error?.message || 'Class room not found.'); return; }
    state.roomCode = normalized;
    state.session = sess;
    dom.profileRoomBadge.textContent = `ROOM: ${normalized}`;
    const { data: myRows } = await sb.rpc('get_my_participant', {
      p_room_code: normalized, p_client_token: clientToken
    });
    const existing = Array.isArray(myRows) ? myRows[0] : myRows;
    if (existing?.id) {
      state.participant = existing;
      subscribeRealtime();
      await renderClassState();
      return;
    }
    showOnly([dom.viewRoom, dom.viewProfile, dom.viewClass], dom.viewProfile);
  }

  dom.roomContinueBtn.addEventListener('click', () => openRoom(dom.roomCodeInput.value));
  dom.changeRoomBtn.addEventListener('click', () => showOnly([dom.viewRoom, dom.viewProfile, dom.viewClass], dom.viewRoom));
  dom.joinClassBtn.addEventListener('click', async () => {
    setError(dom.profileError, '');
    const name = dom.studentNameInput.value.trim().slice(0, 18);
    if (!name) { setError(dom.profileError, 'Please enter your name.'); return; }
    const { data, error } = await sb.rpc('join_session', {
      p_room_code: state.roomCode, p_client_token: clientToken, p_name: name, p_avatar: state.selectedAvatar
    });
    if (error || !data) { setError(dom.profileError, error?.message || 'Unable to join class.'); return; }
    state.participant = data;
    subscribeRealtime();
    await renderClassState();
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncFromServer(); });
  const queryRoom = new URLSearchParams(window.location.search).get('room');
  if (queryRoom && isValidRoomCode(queryRoom)) {
    dom.roomCodeInput.value = normalizeRoomCode(queryRoom);
    await openRoom(queryRoom);
  }
}
