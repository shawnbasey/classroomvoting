/** Safe DOM shell builder for the ClassPulse host console using createElement and textContent. */
import { DEFAULT_2D_LABELS } from '../shared/constants.mjs';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (['id', 'type', 'placeholder', 'value', 'accept', 'rows'].includes(k)) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

export function buildHostDom(rootEl) {
  rootEl.replaceChildren();
  const shell = el('div', { className: 'host-shell' });

  const hostRoomBadge = el('span', { id: 'hostRoomBadge', className: 'badge', text: 'ROOM: ----' });
  const hostStatusBadge = el('span', { id: 'hostStatusBadge', className: 'badge', text: 'IDLE' });
  const hostCountBadge = el('span', { id: 'hostCountBadge', className: 'badge', text: '0 joined' });

  const btnLobby = el('button', { id: 'btnLobby', className: 'btn', type: 'button', text: 'Lobby / QR' });
  const btnOpenVoting = el('button', { id: 'btnOpenVoting', className: 'btn btn-primary', type: 'button', text: 'Open Voting' });
  const btnReveal = el('button', { id: 'btnReveal', className: 'btn btn-success', type: 'button', text: 'Reveal & Cluster' });
  const btnPrevQ = el('button', { id: 'btnPrevQ', className: 'btn', type: 'button', text: '← Prev Q' });
  const btnNextQ = el('button', { id: 'btnNextQ', className: 'btn', type: 'button', text: 'Next Q →' });
  const btnToggleQr = el('button', { id: 'btnToggleQr', className: 'btn', type: 'button', text: 'Toggle Corner QR' });
  const btnRoster = el('button', { id: 'btnRoster', className: 'btn', type: 'button', text: '📋 Roster / Attendance' });
  const btnResetQuiz = el('button', { id: 'btnResetQuiz', className: 'btn btn-danger', type: 'button', text: '↺ Reset Quiz' });

  const topbar = el('header', { className: 'host-topbar' }, [
    el('div', { className: 'host-topbar-group' }, [hostRoomBadge, hostStatusBadge, hostCountBadge]),
    el('div', { className: 'host-topbar-group' }, [btnLobby, btnOpenVoting, btnReveal, btnPrevQ, btnNextQ, btnToggleQr, btnRoster, btnResetQuiz])
  ]);

  const instructorPinInput = el('input', { id: 'instructorPinInput', type: 'password', placeholder: 'Instructor PIN (min 4 chars)' });
  const btnUnlockPin = el('button', { id: 'btnUnlockPin', className: 'btn', type: 'button', text: 'Unlock My Rooms & Sets' });
  const btnNewSession = el('button', { id: 'btnNewSession', className: 'btn btn-primary', type: 'button', text: '+ Start Fresh Class Room' });
  const recentRoomsSelect = el('select', { id: 'recentRoomsSelect' }, [
    el('option', { value: '', text: 'Unlock with PIN to see past rooms' })
  ]);
  const resumeCodeInput = el('input', { id: 'resumeCodeInput', type: 'text', placeholder: 'Room code (e.g. ABCD)' });
  const btnLoadSession = el('button', { id: 'btnLoadSession', className: 'btn', type: 'button', text: 'Open Room' });
  const btnSignOut = el('button', { id: 'btnSignOut', className: 'btn btn-ghost', type: 'button', text: 'Sign Out' });
  const sessionError = el('p', { id: 'sessionError', className: 'error-text hidden' });

  const sessionCard = el('section', { className: 'card' }, [
    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;' }, [
      el('strong', { text: 'Class Session' }),
      btnSignOut
    ]),
    el('div', { className: 'session-step' }, [
      instructorPinInput,
      el('div', { style: 'margin-top:6px;' }, [btnUnlockPin]),
      el('p', { className: 'helper-caption', text: 'Enter your 4+ char PIN to access your saved question sets and past rooms on any computer.' })
    ]),
    el('div', { className: 'session-step' }, [
      btnNewSession,
      el('p', { className: 'helper-caption', text: "Creates a new 4-letter QR room with 0 students for today's class." })
    ]),
    el('div', { className: 'session-step' }, [
      recentRoomsSelect,
      el('div', { style: 'margin-top:6px;display:flex;gap:6px;' }, [resumeCodeInput, btnLoadSession])
    ]),
    sessionError
  ]);

  const setTitleInput = el('input', { id: 'setTitleInput', type: 'text', placeholder: 'Set title, e.g. "Week 4 — AI Ethics"' });
  const btnSaveSet = el('button', { id: 'btnSaveSet', className: 'btn', type: 'button', text: '💾 Save Current Queue as Set' });
  const questionSetsSelect = el('select', { id: 'questionSetsSelect' }, [
    el('option', { value: '', text: 'No saved sets unlocked yet' })
  ]);
  const btnLoadSet = el('button', { id: 'btnLoadSet', className: 'btn btn-primary', type: 'button', text: '📥 Load into Room' });
  const btnDeleteSet = el('button', { id: 'btnDeleteSet', className: 'btn btn-danger', type: 'button', text: '🗑 Delete' });
  const setsStatus = el('p', { id: 'setsStatus', className: 'muted-text' });

  const setsCard = el('section', { className: 'card' }, [
    el('strong', { text: 'Question Sets (Library)' }),
    el('div', { style: 'margin-top:8px;display:flex;flex-direction:column;gap:6px;' }, [
      setTitleInput,
      btnSaveSet,
      questionSetsSelect,
      el('div', { style: 'display:flex;gap:6px;' }, [btnLoadSet, btnDeleteSet])
    ]),
    setsStatus
  ]);

  const csvFileInput = el('input', { id: 'csvFileInput', type: 'file', accept: '.csv,text/csv' });
  const btnImportCsv = el('button', { id: 'btnImportCsv', className: 'btn', type: 'button', text: '⬆ Import CSV' });
  const btnExportQuizCsv = el('button', { id: 'btnExportQuizCsv', className: 'btn', type: 'button', text: '⬇ Export Quiz' });
  const btnDownloadTemplate = el('button', { id: 'btnDownloadTemplate', className: 'btn btn-ghost', type: 'button', text: '⬇ Template' });
  const csvStatus = el('p', { id: 'csvStatus', className: 'muted-text' });

  const csvCard = el('section', { className: 'card' }, [
    el('strong', { text: 'Quiz Backup & CSV' }),
    el('div', { style: 'margin-top:8px;' }, [csvFileInput]),
    el('div', { style: 'margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;' }, [btnImportCsv, btnExportQuizCsv, btnDownloadTemplate]),
    csvStatus
  ]);

  const qModeSelect = el('select', { id: 'qModeSelect' }, [
    el('option', { value: '2d', text: '2D Grid (X/Y)' }),
    el('option', { value: 'mcq', text: 'Multiple Choice (MCQ)' })
  ]);
  const qPromptInput = el('textarea', { id: 'qPromptInput', rows: 2, placeholder: 'Question prompt...' });
  const qXMin = el('input', { id: 'qXMin', type: 'text', value: DEFAULT_2D_LABELS.xMin, placeholder: 'X Min' });
  const qXMax = el('input', { id: 'qXMax', type: 'text', value: DEFAULT_2D_LABELS.xMax, placeholder: 'X Max' });
  const qYMin = el('input', { id: 'qYMin', type: 'text', value: DEFAULT_2D_LABELS.yMin, placeholder: 'Y Min' });
  const qYMax = el('input', { id: 'qYMax', type: 'text', value: DEFAULT_2D_LABELS.yMax, placeholder: 'Y Max' });
  const q2dFields = el('div', { id: 'q2dFields', style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px;' }, [qXMin, qXMax, qYMin, qYMax]);

  const qMcqOptions = el('textarea', {
    id: 'qMcqOptions',
    rows: 3,
    placeholder: 'One option per line (prefix * for correct, or use dropdown)'
  });
  const qCorrectSelect = el('select', { id: 'qCorrectSelect' }, [
    el('option', { value: '', text: 'Opinion Poll — No correct answer (Clusters)' })
  ]);
  const qMcqFields = el('div', { id: 'qMcqFields', className: 'hidden', style: 'margin-top:6px;' }, [
    qMcqOptions,
    el('label', { className: 'field-label', for: 'qCorrectSelect', text: 'Answer Mode / Correct Choice' }),
    qCorrectSelect
  ]);

  const btnSaveQueue = el('button', { id: 'btnSaveQueue', className: 'btn', type: 'button', text: 'Save to Queue' });
  const btnAddLaunch = el('button', { id: 'btnAddLaunch', className: 'btn btn-primary', type: 'button', text: 'Add & Launch' });
  const qFormError = el('p', { id: 'qFormError', className: 'error-text hidden' });

  const addQuestionCard = el('section', { className: 'card' }, [
    el('strong', { text: 'Add Question' }),
    el('div', { style: 'margin-top:8px;display:flex;flex-direction:column;gap:6px;' }, [qModeSelect, qPromptInput]),
    q2dFields,
    qMcqFields,
    el('div', { style: 'margin-top:8px;display:flex;gap:8px;' }, [btnSaveQueue, btnAddLaunch]),
    qFormError
  ]);

  const queueList = el('div', { id: 'queueList', className: 'queue-list' });
  const queueCard = el('section', { className: 'card' }, [
    el('strong', { text: 'Question Queue' }),
    el('div', { style: 'margin-top:8px;' }, [queueList])
  ]);

  const sidebar = el('aside', { className: 'host-sidebar' }, [sessionCard, setsCard, csvCard, addQuestionCard, queueCard]);

  const stageQuestionPrompt = el('h2', { id: 'stageQuestionPrompt', style: 'margin:0;font-size:1.15rem;', text: 'Create or load a class session to begin.' });
  const btnModeCurrent = el('button', { id: 'btnModeCurrent', className: 'btn btn-primary', type: 'button', text: 'Current Q (X/Y)' });
  const btnModeEvolving = el('button', { id: 'btnModeEvolving', className: 'btn', type: 'button', text: 'Evolving Segments' });
  const clusterModeToggle = el('div', { id: 'clusterModeToggle', className: 'host-topbar-group hidden' }, [btnModeCurrent, btnModeEvolving]);

  const clusterSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  clusterSvg.setAttribute('id', 'clusterSvg');
  const mcqResultsContainer = el('div', { id: 'mcqResultsContainer', className: 'mcq-results-wrap hidden' });
  const qrCanvas = el('canvas', { id: 'qrCanvas' });
  const qrRoomLabel = el('div', { id: 'qrRoomLabel', style: 'font-weight:700;font-size:0.95rem;' });
  const qrUrlLabel = el('div', { id: 'qrUrlLabel', style: 'font-size:0.7rem;color:#475569;word-break:break-all;max-width:170px;' });
  const qrFloating = el('div', { id: 'qrFloating', className: 'qr-floating hidden' }, [qrCanvas, qrRoomLabel, qrUrlLabel]);
  const stageCanvasWrap = el('div', { className: 'stage-canvas-wrap' }, [mcqResultsContainer, clusterSvg, qrFloating]);

  const stage = el('main', { className: 'host-stage' }, [
    el('div', { className: 'stage-header' }, [stageQuestionPrompt, clusterModeToggle]),
    stageCanvasWrap
  ]);

  const body = el('div', { className: 'host-body' }, [sidebar, stage]);

  const btnCloseRoster = el('button', { id: 'btnCloseRoster', className: 'btn', type: 'button', text: 'Close' });
  const btnDownloadAttendance = el('button', { id: 'btnDownloadAttendance', className: 'btn btn-primary', type: 'button', text: '⬇ Download CSV' });
  const rosterTableBody = el('tbody', { id: 'rosterTableBody' });
  const rosterModalBackdrop = el('div', { id: 'rosterModalBackdrop', className: 'modal-backdrop hidden' }, [
    el('div', { className: 'modal-dialog' }, [
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' }, [
        el('h2', { style: 'margin:0;', text: 'Roster & Attendance' }),
        el('div', { style: 'display:flex;gap:8px;' }, [btnDownloadAttendance, btnCloseRoster])
      ]),
      el('table', { className: 'roster-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'Rank' }),
            el('th', { text: 'Student' }),
            el('th', { text: 'Correct (Quiz)' }),
            el('th', { text: 'Answered' }),
            el('th', { text: 'Status' }),
            el('th', { text: 'Action' })
          ])
        ]),
        rosterTableBody
      ])
    ])
  ]);

  const btnCancelReset = el('button', { id: 'btnCancelReset', className: 'btn', type: 'button', text: 'Cancel' });
  const btnConfirmReset = el('button', { id: 'btnConfirmReset', className: 'btn btn-danger', type: 'button', text: 'Reset Quiz to 0' });
  const resetModalBackdrop = el('div', { id: 'resetModalBackdrop', className: 'modal-backdrop hidden' }, [
    el('div', {
      className: 'modal-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'resetModalTitle',
      style: 'max-width:460px;'
    }, [
      el('h2', { id: 'resetModalTitle', style: 'margin:0 0 8px;', text: 'Reset Quiz Scores?' }),
      el('p', {
        className: 'muted-text',
        style: 'margin:0 0 16px;',
        text: 'Clear all student votes and reset everyone back to 0 so this quiz can be taken again? Joined students and questions stay in the room.'
      }),
      el('div', { style: 'display:flex;justify-content:flex-end;gap:8px;' }, [btnCancelReset, btnConfirmReset])
    ])
  ]);

  const stageTooltip = el('div', { id: 'stageTooltip', className: 'tooltip hidden' });
  shell.append(topbar, body, rosterModalBackdrop, resetModalBackdrop, stageTooltip);
  rootEl.appendChild(shell);

  return {
    hostRoomBadge, hostStatusBadge, hostCountBadge,
    btnLobby, btnOpenVoting, btnReveal, btnPrevQ, btnNextQ, btnToggleQr, btnRoster, btnResetQuiz,
    instructorPinInput, btnUnlockPin, btnNewSession, recentRoomsSelect, resumeCodeInput, btnLoadSession, btnSignOut, sessionError,
    setTitleInput, btnSaveSet, questionSetsSelect, btnLoadSet, btnDeleteSet, setsStatus,
    csvFileInput, btnImportCsv, btnExportQuizCsv, btnDownloadTemplate, csvStatus,
    qModeSelect, qPromptInput, qXMin, qXMax, qYMin, qYMax, q2dFields, qMcqOptions, qCorrectSelect, qMcqFields,
    btnSaveQueue, btnAddLaunch, qFormError, queueList,
    stageQuestionPrompt, clusterModeToggle, btnModeCurrent, btnModeEvolving,
    stageCanvasWrap, clusterSvg, mcqResultsContainer, qrFloating, qrCanvas, qrRoomLabel, qrUrlLabel,
    rosterModalBackdrop, btnCloseRoster, btnDownloadAttendance, rosterTableBody,
    resetModalBackdrop, btnCancelReset, btnConfirmReset, stageTooltip
  };
}
