/** Safe DOM shell builder for the Show of Hands host console using createElement and textContent. */
import { DEFAULT_2D_LABELS } from '../shared/constants.mjs';
import { CLASSROOM_THEMES, getBrandLogoUrl, initClassroomTheme } from '../shared/theme.mjs';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'open') { if (v) { node.open = true; node.setAttribute('open', ''); } }
    else if (['id', 'type', 'placeholder', 'value', 'accept', 'rows'].includes(k)) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

function sidebarCard(id, title, bodyChildren, { open = false, badgeEl = null } = {}) {
  return el('details', { id, className: 'card sidebar-card', open }, [
    el('summary', { className: 'sidebar-summary' }, [
      el('span', { className: 'sidebar-summary-title', text: title }),
      badgeEl,
      el('span', { className: 'sidebar-chevron', 'aria-hidden': 'true', text: '▾' })
    ]),
    el('div', { className: 'sidebar-card-body' }, bodyChildren)
  ]);
}

export function buildHostDom(rootEl) {
  rootEl.replaceChildren();
  const shell = el('div', { className: 'host-shell' });

  const brandLockup = el('span', { className: 'brand-lockup' }, [
    el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 28, height: 28, className: 'brand-logo-sm' }),
    el('strong', { text: 'Show of Hands' })
  ]);
  const hostRoomBadge = el('span', { id: 'hostRoomBadge', className: 'badge', text: 'ROOM: ----' });
  const hostStatusBadge = el('span', { id: 'hostStatusBadge', className: 'badge', text: 'IDLE' });
  const hostCountBadge = el('span', { id: 'hostCountBadge', className: 'badge', text: '0 joined' });
  const themeSelect = el('select', { id: 'themeSelect', className: 'theme-select', 'aria-label': 'Color theme' },
    CLASSROOM_THEMES.map((t) => el('option', { value: t.id, text: t.label }))
  );
  initClassroomTheme(themeSelect);

  const btnLobby = el('button', { id: 'btnLobby', className: 'btn', type: 'button', text: 'Lobby / QR' });
  const btnOpenVoting = el('button', { id: 'btnOpenVoting', className: 'btn btn-primary', type: 'button', text: 'Open Voting' });
  const btnReveal = el('button', { id: 'btnReveal', className: 'btn btn-success', type: 'button', text: 'Reveal & Cluster' });
  const btnPrevQ = el('button', { id: 'btnPrevQ', className: 'btn', type: 'button', text: '← Prev Q' });
  const btnNextQ = el('button', { id: 'btnNextQ', className: 'btn', type: 'button', text: 'Next Q →' });
  const btnToggleQr = el('button', { id: 'btnToggleQr', className: 'btn', type: 'button', text: 'Toggle Corner QR' });
  const btnRoster = el('button', { id: 'btnRoster', className: 'btn', type: 'button', text: '📋 Roster / Attendance' });
  const btnResetQuiz = el('button', { id: 'btnResetQuiz', className: 'btn btn-danger', type: 'button', text: '↺ Reset Quiz' });

  const topbar = el('header', { className: 'host-topbar' }, [
    el('div', { className: 'host-topbar-group' }, [brandLockup, hostRoomBadge, hostStatusBadge, hostCountBadge]),
    el('div', { className: 'host-topbar-group' }, [btnLobby, btnOpenVoting, btnReveal, btnPrevQ, btnNextQ, btnToggleQr, btnRoster, btnResetQuiz, themeSelect])
  ]);

  const recentRoomsSelect = el('select', { id: 'recentRoomsSelect' }, [
    el('option', { value: '', text: 'Loading past rooms...' })
  ]);
  const resumeCodeInput = el('input', { id: 'resumeCodeInput', type: 'text', placeholder: 'Room code (e.g. ABCD)' });
  const btnLoadSession = el('button', { id: 'btnLoadSession', className: 'btn', type: 'button', text: 'Open Room' });
  const classTitleInput = el('input', { id: 'classTitleInput', type: 'text', placeholder: 'Class name, e.g. "Intro to Marketing"' });
  const btnNewSession = el('button', { id: 'btnNewSession', className: 'btn btn-primary', type: 'button', text: '+ Create Class Room' });
  const btnSignOut = el('button', { id: 'btnSignOut', className: 'btn btn-ghost', type: 'button', text: 'Sign Out' });
  const linkAdminConsole = el('a', { id: 'linkAdminConsole', className: 'btn btn-ghost hidden', href: '/classroom/admin', text: '⚙ Admin' });
  const teacherEmailBadge = el('p', { id: 'teacherEmailBadge', className: 'helper-caption hidden', style: 'margin:0;' });
  const sessionError = el('p', { id: 'sessionError', className: 'error-text hidden' });

  const sessionCard = sidebarCard('sessionCard', 'Class Rooms', [
    el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;' }, [
      teacherEmailBadge,
      el('div', { style: 'display:flex;align-items:center;gap:4px;margin-left:auto;' }, [linkAdminConsole, btnSignOut])
    ]),
    el('div', { className: 'session-step' }, [
      recentRoomsSelect,
      el('div', { style: 'margin-top:6px;display:flex;gap:6px;' }, [resumeCodeInput, btnLoadSession])
    ]),
    el('div', { className: 'session-step' }, [
      el('div', { style: 'display:flex;flex-direction:column;gap:6px;' }, [classTitleInput, btnNewSession]),
      el('p', { className: 'helper-caption', text: 'Creates a reusable 4-letter QR room for a class section.' })
    ]),
    sessionError
  ], { open: true });

  const questionSetsSelect = el('select', { id: 'questionSetsSelect' }, [
    el('option', { value: '', text: 'Loading saved question sets...' })
  ]);
  const btnLoadSet = el('button', { id: 'btnLoadSet', className: 'btn btn-primary', type: 'button', text: '📥 Load into Room' });
  const btnDeleteSet = el('button', { id: 'btnDeleteSet', className: 'btn btn-danger', type: 'button', text: '🗑 Delete' });
  const setTitleInput = el('input', { id: 'setTitleInput', type: 'text', placeholder: 'Set title, e.g. "Week 4 — AI Ethics"' });
  const btnSaveSet = el('button', { id: 'btnSaveSet', className: 'btn', type: 'button', text: '💾 Save Current Queue as Set' });
  const setsStatus = el('p', { id: 'setsStatus', className: 'muted-text' });

  const csvFileInput = el('input', { id: 'csvFileInput', className: 'hidden', type: 'file', accept: '.csv,text/csv' });
  const btnImportCsv = el('button', { id: 'btnImportCsv', className: 'btn', type: 'button', text: '⬆ Import CSV' });
  const btnExportQuizCsv = el('button', { id: 'btnExportQuizCsv', className: 'btn', type: 'button', text: '⬇ Export CSV' });
  const btnDownloadTemplate = el('button', { id: 'btnDownloadTemplate', className: 'btn btn-ghost', type: 'button', text: '⬇ Template' });
  const csvStatus = el('p', { id: 'csvStatus', className: 'muted-text' });
  const csvDetails = el('details', { className: 'csv-details' }, [
    el('summary', { className: 'csv-summary', text: 'Offline CSV Backup / Excel Import' }),
    csvFileInput,
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;' }, [btnImportCsv, btnExportQuizCsv, btnDownloadTemplate]),
    csvStatus
  ]);

  const setsCard = sidebarCard('setsCard', 'Question Sets (Library)', [
    questionSetsSelect,
    el('div', { style: 'display:flex;gap:6px;' }, [btnLoadSet, btnDeleteSet]),
    el('div', { style: 'margin-top:4px;padding-top:8px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:6px;' }, [
      setTitleInput,
      btnSaveSet
    ]),
    setsStatus,
    csvDetails
  ], { open: false });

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

  const addQuestionCard = sidebarCard('addQuestionCard', 'Add Question', [
    qModeSelect,
    qPromptInput,
    q2dFields,
    qMcqFields,
    el('div', { style: 'display:flex;gap:8px;' }, [btnSaveQueue, btnAddLaunch]),
    qFormError
  ], { open: false });

  const btnClearQueue = el('button', { id: 'btnClearQueue', className: 'btn btn-ghost', type: 'button', text: 'Clear Queue' });
  const queueList = el('div', { id: 'queueList', className: 'queue-list' });
  const queueCountBadge = el('span', { id: 'queueCountBadge', className: 'badge sidebar-count-badge', text: '0' });
  const queueCard = sidebarCard('queueCard', 'Question Queue', [
    el('div', { style: 'display:flex;justify-content:flex-end;' }, [btnClearQueue]),
    queueList
  ], { open: false, badgeEl: queueCountBadge });

  const sidebar = el('aside', { className: 'host-sidebar' }, [sessionCard, setsCard, addQuestionCard, queueCard]);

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

  const resetModalTitle = el('h2', { id: 'resetModalTitle', style: 'margin:0 0 8px;', text: 'Reset Quiz Scores?' });
  const resetModalBody = el('p', {
    id: 'resetModalBody',
    className: 'muted-text',
    style: 'margin:0 0 16px;',
    text: 'Clear all student votes and reset everyone back to 0 so this quiz can be taken again? Joined students and questions stay in the room.'
  });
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
      resetModalTitle,
      resetModalBody,
      el('div', { style: 'display:flex;justify-content:flex-end;gap:8px;' }, [btnCancelReset, btnConfirmReset])
    ])
  ]);

  const stageTooltip = el('div', { id: 'stageTooltip', className: 'tooltip hidden' });
  shell.append(topbar, body, rosterModalBackdrop, resetModalBackdrop, stageTooltip);
  rootEl.appendChild(shell);

  return {
    themeSelect, hostRoomBadge, hostStatusBadge, hostCountBadge,
    sessionCard, setsCard, addQuestionCard, queueCard, queueCountBadge,
    btnLobby, btnOpenVoting, btnReveal, btnPrevQ, btnNextQ, btnToggleQr, btnRoster, btnResetQuiz,
    btnNewSession, classTitleInput, recentRoomsSelect, resumeCodeInput, btnLoadSession, btnSignOut, linkAdminConsole, teacherEmailBadge, sessionError,
    setTitleInput, btnSaveSet, questionSetsSelect, btnLoadSet, btnDeleteSet, setsStatus,
    csvFileInput, btnImportCsv, btnExportQuizCsv, btnDownloadTemplate, csvStatus,
    qModeSelect, qPromptInput, qXMin, qXMax, qYMin, qYMax, q2dFields, qMcqOptions, qCorrectSelect, qMcqFields,
    btnSaveQueue, btnAddLaunch, qFormError, queueList, btnClearQueue,
    stageQuestionPrompt, clusterModeToggle, btnModeCurrent, btnModeEvolving,
    stageCanvasWrap, clusterSvg, mcqResultsContainer, qrFloating, qrCanvas, qrRoomLabel, qrUrlLabel,
    rosterModalBackdrop, btnCloseRoster, btnDownloadAttendance, rosterTableBody,
    resetModalBackdrop, resetModalTitle, resetModalBody, btnCancelReset, btnConfirmReset, stageTooltip
  };
}
