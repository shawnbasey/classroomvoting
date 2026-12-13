/** Host console runtime: workspace auth, saved sets, CSV queue import, and live stage orchestration. */
import { CSV_TEMPLATE, DEFAULT_2D_LABELS } from '../shared/constants.mjs';
import { formatAttendanceCsv, formatQuestionsCsv, parseQuestionsCsv } from '../shared/csv.mjs';
import { loadClassroomConfig } from '../shared/config-loader.mjs';
import { mountBugReporter } from '../shared/bug-reporter.mjs';
import { deriveHostToken, generateRoomCode, isValidRoomCode, normalizeRoomCode } from '../shared/crypto.mjs';
import { performHostSignOut, resolveHostSession } from './host-auth.mjs';
import { buildHostDom } from './host-dom.mjs';
import {
  buildQuestionConfig, createConfirmModalController, downloadTextFile, renderMcqResults, renderQueueList,
  renderRosterModal, setHostMsg, stepQuestion, syncCorrectSelectOptions, wireResetQuizModal
} from './host-mcq-roster.mjs';
import { attachQrDrag } from './host-qr-drag.mjs';
import { createSetsController } from './host-sets.mjs';
import { createStageRenderer } from './host-stage-d3.mjs';

export async function initHostApp(opts = {}) {
  const mount = opts.rootEl || document.getElementById('hostApp') || document.body;
  const cfg = await loadClassroomConfig();
  const sb = opts.createSupabaseClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  let teacherEmail = '';
  if (globalThis.document?.body) mountBugReporter({ sb, getEmail: () => teacherEmail });
  await resolveHostSession({
    sb,
    rootEl: mount,
    onReady: async (authCtx) => {
      teacherEmail = authCtx.email || '';
      await bootHostWorkspace({ ...opts, mount, sb, authCtx });
    }
  });
}

async function bootHostWorkspace({ mount, sb, authCtx, forceSimulation, forceX, forceY, forceCollide, forceLink, renderQrToCanvas, joinBaseUrl }) {
  const { hostAccessKey, email, isAdmin, authMode } = authCtx;
  const dom = buildHostDom(mount);
  if (email && dom.teacherEmailBadge) { dom.teacherEmailBadge.textContent = email; dom.teacherEmailBadge.classList.remove('hidden'); }
  if (isAdmin && dom.linkAdminConsole) dom.linkAdminConsole.classList.remove('hidden');

  attachQrDrag(dom.qrFloating, dom.stageCanvasWrap);

  const state = {
    session: null, hostToken: '', participants: [], questions: [], votes: [],
    correctAnswersMap: new Map(), clusterMode: 'current', qrVisible: true, channel: null
  };

  async function kickParticipant(p) {
    if (!state.session || !state.hostToken) return;
    const { error } = await sb.rpc('kick_participant', {
      p_session_id: state.session.id, p_host_token: state.hostToken, p_participant_id: p.id
    });
    if (error) setHostMsg(dom.sessionError, error.message);
    else await refreshAll();
  }

  const stageRenderer = createStageRenderer({
    svgEl: dom.clusterSvg, tooltipEl: dom.stageTooltip,
    forceSimulation, forceX, forceY, forceCollide, forceLink, onKickParticipant: kickParticipant
  });

  function renderRoster() {
    renderRosterModal({
      tbodyEl: dom.rosterTableBody, participants: state.participants,
      questions: state.questions, votes: state.votes,
      correctAnswersMap: state.correctAnswersMap, onKick: kickParticipant
    });
  }

  function renderStage() {
    if (!state.session) return;
    const curIdx = state.questions.findIndex((q) => q.id === state.session.current_question_id);
    const curQ = curIdx >= 0 ? state.questions[curIdx] : null;
    const qVotes = curQ ? state.votes.filter((v) => v.question_id === curQ.id) : [];
    const activeCount = state.participants.filter((p) => !p.kicked).length;
    dom.hostRoomBadge.textContent = state.session.title
      ? `ROOM: ${state.session.room_code} · ${state.session.title}`
      : `ROOM: ${state.session.room_code}`;
    dom.hostStatusBadge.textContent = state.session.status;
    dom.hostCountBadge.textContent = `${activeCount} joined`;
    const showPrompt = curQ && state.session.status !== 'LOBBY';
    dom.stageQuestionPrompt.textContent = showPrompt
      ? `Q ${curIdx + 1}/${state.questions.length}: ${curQ.prompt}`
      : 'Lobby — share the room code or QR to join';

    const status = state.session.status;
    const isGraded = Boolean(curQ?.config?.isGraded) || (curQ ? state.correctAnswersMap.has(curQ.id) : false);
    const showMcq = curQ?.mode === 'mcq' && (status === 'VOTING' || status === 'REVEAL');
    const showStageSvg = !(curQ?.mode === 'mcq' && (status === 'VOTING' || (status === 'REVEAL' && isGraded)));
    dom.clusterModeToggle.classList.toggle('hidden', !(curQ?.mode === '2d' && status === 'REVEAL'));
    dom.btnModeCurrent.className = `btn${state.clusterMode === 'current' ? ' btn-primary' : ''}`;
    dom.btnModeEvolving.className = `btn${state.clusterMode === 'evolving' ? ' btn-primary' : ''}`;
    dom.clusterSvg.classList.toggle('hidden', !showStageSvg);
    dom.mcqResultsContainer.classList.toggle('hidden', !showMcq);

    if (showMcq) {
      const correctIndex = curQ ? (state.correctAnswersMap.get(curQ.id) ?? null) : null;
      renderMcqResults(dom.mcqResultsContainer, curQ, state.participants, qVotes, status === 'REVEAL', correctIndex);
    }
    if (showStageSvg) {
      const maxOrder = curQ?.order_index ?? Infinity;
      const opinionQuestions = state.questions.filter((q) => (q.order_index ?? 0) <= maxOrder
        && (q.mode === '2d' || (q.mode === 'mcq' && !q.config?.isGraded && !state.correctAnswersMap.has(q.id))));
      stageRenderer.render({
        status, question: curQ, questions2d: state.questions.filter((q) => q.mode === '2d'),
        opinionQuestions, participants: state.participants, qVotes, allVotes: state.votes, clusterMode: state.clusterMode
      });
    } else {
      stageRenderer.stop();
    }

    const joinUrl = `${joinBaseUrl || `${window.location.origin}/classroom/voting`}?room=${state.session.room_code}`;
    dom.qrRoomLabel.textContent = `Join: ${state.session.room_code}`;
    dom.qrUrlLabel.textContent = joinUrl;
    dom.qrFloating.classList.toggle('hidden', !state.qrVisible);
    if (state.qrVisible && renderQrToCanvas) renderQrToCanvas(dom.qrCanvas, joinUrl, { width: 150, margin: 1 });
    if (!dom.rosterModalBackdrop.classList.contains('hidden')) renderRoster();
    renderQueueList(dom.queueList, state.questions, state.session.current_question_id, state.correctAnswersMap, (qId) => updateSessionState('VOTING', qId), dom.queueCountBadge);
  }

  async function refreshAll() {
    if (!state.session) return;
    const [pRes, qRes, ansRes] = await Promise.all([
      sb.from('participants').select('*').eq('session_id', state.session.id).order('created_at', { ascending: true }),
      sb.from('questions').select('*').eq('session_id', state.session.id).order('order_index', { ascending: true }),
      state.hostToken ? sb.rpc('get_host_correct_answers', { p_session_id: state.session.id, p_host_token: state.hostToken }) : Promise.resolve({ data: [] })
    ]);
    state.participants = pRes.data || [];
    state.questions = qRes.data || [];
    state.correctAnswersMap.clear();
    for (const row of ansRes?.data || []) {
      if (row?.question_id !== undefined && row.correct_index !== null && row.correct_index !== undefined) state.correctAnswersMap.set(row.question_id, Number(row.correct_index));
    }
    const qIds = state.questions.map((q) => q.id);
    state.votes = qIds.length > 0 ? ((await sb.from('votes').select('*').in('question_id', qIds)).data || []) : [];
    renderStage();
  }

  function subscribeRealtime() {
    if (state.channel) sb.removeChannel(state.channel);
    state.channel = sb.channel(`host-${state.session.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter: `id=eq.${state.session.id}` }, (p) => {
        if (p.new) { state.session = p.new; renderStage(); }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'participants', filter: `session_id=eq.${state.session.id}` }, refreshAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'questions', filter: `session_id=eq.${state.session.id}` }, refreshAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'votes' }, refreshAll)
      .subscribe();
  }

  const openConfirm = createConfirmModalController(dom);
  const sets = createSetsController({ sb, dom, state, hostAccessKey, refreshAll, openConfirm });

  async function enterSession(sessionData, hostToken) {
    state.session = sessionData;
    state.hostToken = hostToken;
    subscribeRealtime();
    await refreshAll();
    await sets.attachOwnerToSession();
  }

  async function updateSessionState(status, questionId = state.session?.current_question_id ?? null) {
    if (!state.session) return;
    const { data, error } = await sb.rpc('set_session_state', {
      p_session_id: state.session.id, p_host_token: state.hostToken, p_status: status, p_current_question_id: questionId
    });
    if (error) setHostMsg(dom.sessionError, error.message);
    else if (data) { state.session = data; renderStage(); }
  }

  async function openRoomByCode(rawCode) {
    setHostMsg(dom.sessionError, '');
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) { setHostMsg(dom.sessionError, 'Valid 4-letter room code required.'); return; }
    const hostToken = await deriveHostToken(code, hostAccessKey);
    const { data, error } = await sb.rpc('verify_host_session', { p_room_code: code, p_host_token: hostToken });
    if (error || !data) { setHostMsg(dom.sessionError, error?.message || 'Invalid room code'); return; }
    await enterSession(data, hostToken);
  }

  dom.btnSaveSet.addEventListener('click', () => sets.saveCurrentSet());
  dom.btnLoadSet.addEventListener('click', () => sets.loadSelectedSet());
  dom.btnDeleteSet.addEventListener('click', () => sets.deleteSelectedSet());
  dom.recentRoomsSelect.addEventListener('change', async () => {
    if (!dom.recentRoomsSelect.value) return;
    dom.resumeCodeInput.value = dom.recentRoomsSelect.value;
    await openRoomByCode(dom.recentRoomsSelect.value);
  });

  dom.btnNewSession.addEventListener('click', async () => {
    setHostMsg(dom.sessionError, '');
    const title = (dom.classTitleInput?.value || '').trim();
    const roomCode = generateRoomCode(4);
    const hostToken = await deriveHostToken(roomCode, hostAccessKey);
    const { data, error } = await sb.rpc('create_class_session', { p_room_code: roomCode, p_host_token: hostToken, p_title: title });
    if (error || !data) { setHostMsg(dom.sessionError, error?.message || 'Failed to create session'); return; }
    if (dom.classTitleInput) dom.classTitleInput.value = '';
    await enterSession(data, hostToken);
  });

  dom.btnLoadSession.addEventListener('click', () => openRoomByCode(dom.resumeCodeInput.value));

  dom.btnClearQueue.addEventListener('click', () => {
    if (!state.session || state.questions.length === 0) return;
    openConfirm({
      title: 'Clear Question Queue?',
      body: 'Remove all current questions from this room so you can build a new set? Joined students and saved sets in your library stay intact.',
      confirmText: 'Clear Queue',
      onConfirm: async () => {
        const { data, error } = await sb.rpc('clear_session_questions', { p_session_id: state.session.id, p_host_token: state.hostToken });
        if (error) setHostMsg(dom.sessionError, error.message);
        else { if (data) state.session = data; await refreshAll(); }
      }
    });
  });

  dom.btnSignOut.addEventListener('click', () => performHostSignOut(sb, authMode));

  dom.btnLobby.addEventListener('click', () => updateSessionState('LOBBY', state.session?.current_question_id ?? null));
  dom.btnOpenVoting.addEventListener('click', () => { const qId = state.session?.current_question_id || state.questions[0]?.id || null; if (qId) updateSessionState('VOTING', qId); });
  dom.btnReveal.addEventListener('click', () => updateSessionState('REVEAL', state.session?.current_question_id ?? null));
  dom.btnPrevQ.addEventListener('click', () => { const p = stepQuestion(state.questions, state.session?.current_question_id, -1); if (p) updateSessionState('VOTING', p.id); });
  dom.btnNextQ.addEventListener('click', () => { const n = stepQuestion(state.questions, state.session?.current_question_id, 1); if (n) updateSessionState('VOTING', n.id); });
  wireResetQuizModal({ sb, dom, state, refreshAll, openConfirm });
  dom.btnToggleQr.addEventListener('click', () => { state.qrVisible = !state.qrVisible; renderStage(); });
  dom.btnModeCurrent.addEventListener('click', () => { state.clusterMode = 'current'; renderStage(); });
  dom.btnModeEvolving.addEventListener('click', () => { state.clusterMode = 'evolving'; renderStage(); });
  dom.btnRoster.addEventListener('click', () => { dom.rosterModalBackdrop.classList.remove('hidden'); renderRoster(); });
  dom.btnCloseRoster.addEventListener('click', () => dom.rosterModalBackdrop.classList.add('hidden'));
  dom.btnDownloadAttendance.addEventListener('click', () => {
    if (!state.session) return;
    downloadTextFile(`classpulse_attendance_${state.session.room_code}.csv`, formatAttendanceCsv({
      roomCode: state.session.room_code, participants: state.participants, questions: state.questions, votes: state.votes, correctAnswersMap: state.correctAnswersMap
    }));
  });
  dom.btnDownloadTemplate.addEventListener('click', () => downloadTextFile('classpulse_questions_template.csv', CSV_TEMPLATE));
  dom.btnExportQuizCsv.addEventListener('click', () => {
    if (!state.session || state.questions.length === 0) { dom.csvStatus.textContent = 'Add or load questions before exporting.'; return; }
    downloadTextFile(`classpulse_quiz_${state.session.room_code}.csv`, formatQuestionsCsv(state.questions, state.correctAnswersMap));
    dom.csvStatus.textContent = `Exported ${state.questions.length} question(s) to CSV backup.`;
  });

  async function importSelectedCsvFile() {
    if (!state.session) { dom.csvStatus.textContent = 'Create or load a session first.'; return; }
    const file = dom.csvFileInput.files?.[0];
    if (!file) return;
    const parsed = parseQuestionsCsv(await file.text());
    if (!parsed.ok) { dom.csvStatus.textContent = parsed.errors[0]; return; }
    const { error } = await sb.rpc('import_graded_questions_bulk', { p_session_id: state.session.id, p_host_token: state.hostToken, p_items: parsed.questions });
    dom.csvStatus.textContent = error ? error.message : `Imported ${parsed.questions.length} questions.`;
    try { dom.csvFileInput.value = ''; } catch {}
    if (!error) await refreshAll();
  }

  dom.btnImportCsv.addEventListener('click', async () => {
    if (!state.session) { dom.csvStatus.textContent = 'Create or load a session first.'; return; }
    if (dom.csvFileInput.files?.[0]) { await importSelectedCsvFile(); return; }
    dom.csvFileInput.click?.();
  });
  dom.csvFileInput.addEventListener('change', () => importSelectedCsvFile());

  dom.qModeSelect.addEventListener('change', () => {
    const isMcq = dom.qModeSelect.value === 'mcq';
    dom.q2dFields.classList.toggle('hidden', isMcq);
    dom.qMcqFields.classList.toggle('hidden', !isMcq);
  });
  dom.qMcqOptions.addEventListener('input', () => syncCorrectSelectOptions(dom.qMcqOptions, dom.qCorrectSelect));

  async function submitQuestion(launchNow) {
    setHostMsg(dom.qFormError, '');
    if (!state.session) { setHostMsg(dom.qFormError, 'Create or load a session first.'); return; }
    const built = buildQuestionConfig(dom, DEFAULT_2D_LABELS);
    if (built.error) { setHostMsg(dom.qFormError, built.error); return; }
    const { data, error } = await sb.rpc('save_graded_question', {
      p_session_id: state.session.id, p_host_token: state.hostToken, p_mode: built.mode,
      p_prompt: built.prompt, p_config: built.config, p_correct_index: built.correctIndex ?? null, p_launch_now: launchNow
    });
    if (error) { setHostMsg(dom.qFormError, error.message); return; }
    dom.qPromptInput.value = '';
    dom.qMcqOptions.value = '';
    dom.qCorrectSelect.value = '';
    syncCorrectSelectOptions(dom.qMcqOptions, dom.qCorrectSelect);
    if (launchNow && data) state.session = { ...state.session, status: 'VOTING', current_question_id: data.id };
    await refreshAll();
  }

  dom.btnSaveQueue.addEventListener('click', () => submitQuestion(false));
  dom.btnAddLaunch.addEventListener('click', () => submitQuestion(true));

  await sets.refreshLists();
}
