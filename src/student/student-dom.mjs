/** DOM builder and view helpers for the Show of Hands student voting experience. */
import { AVATARS } from '../shared/constants.mjs';
import { getBrandLogoUrl, initClassroomTheme } from '../shared/theme.mjs';

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'type' || k === 'id' || k === 'placeholder' || k === 'maxLength') {
      node[k] = v;
    } else if (k === 'href') {
      node.href = v;
      node.setAttribute('href', v);
    } else {
      node.setAttribute(k, v);
    }
  }
  for (const child of children) {
    if (child) node.appendChild(child);
  }
  return node;
}

export function buildStudentDom(rootEl) {
  initClassroomTheme();
  rootEl.replaceChildren();
  const wrap = el('main', { className: 'student-wrap' });

  // View 1: Room Code
  const roomCodeInput = el('input', {
    id: 'roomCodeInput',
    className: 'room-input',
    type: 'text',
    maxLength: 8,
    placeholder: 'ABCD',
    autocomplete: 'off'
  });
  const roomContinueBtn = el('button', { id: 'roomContinueBtn', className: 'btn btn-primary', type: 'button', text: 'Continue' });
  const roomError = el('p', { id: 'roomError', className: 'error-text hidden' });
  const teacherLink = el('a', {
    href: '/classroom/voting/host',
    className: 'muted-text student-teacher-link',
    text: 'Teacher? Open Instructor Console →'
  });
  const viewRoom = el('section', { id: 'viewRoom', className: 'card' }, [
    el('div', { className: 'brand-lockup', style: 'margin-bottom:8px;' }, [
      el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 36, height: 36, className: 'brand-logo-sm' }),
      el('h1', { style: 'margin:0;font-size:1.35rem;', text: 'Show of Hands' })
    ]),
    el('p', { className: 'muted-text', text: 'Enter the 4-character room code shown on the screen.' }),
    roomCodeInput,
    el('div', { style: 'margin-top:12px;display:flex;justify-content:flex-end;' }, [roomContinueBtn]),
    roomError,
    el('div', { className: 'student-teacher-footer' }, [teacherLink])
  ]);

  // View 2: Profile
  const profileRoomBadge = el('span', { id: 'profileRoomBadge', className: 'badge', text: 'ROOM: ----' });
  const changeRoomBtn = el('button', { id: 'changeRoomBtn', className: 'btn btn-ghost', type: 'button', text: 'Change Room' });
  const studentNameInput = el('input', {
    id: 'studentNameInput',
    type: 'text',
    maxLength: 18,
    placeholder: 'Your display name (max 18 chars)'
  });
  const avatarButtons = AVATARS.map((emoji) =>
    el('button', { className: 'avatar-btn', type: 'button', 'data-avatar': emoji, text: emoji })
  );
  const avatarGrid = el('div', { id: 'avatarGrid', className: 'avatar-grid' }, avatarButtons);
  const joinClassBtn = el('button', { id: 'joinClassBtn', className: 'btn btn-success', type: 'button', text: 'Join Class' });
  const profileError = el('p', { id: 'profileError', className: 'error-text hidden' });

  const viewProfile = el('section', { id: 'viewProfile', className: 'card hidden' }, [
    el('div', { className: 'student-header' }, [profileRoomBadge, changeRoomBtn]),
    el('h2', { text: 'Pick Your Name & Avatar' }),
    studentNameInput,
    avatarGrid,
    el('div', { style: 'margin-top:14px;display:flex;justify-content:flex-end;' }, [joinClassBtn]),
    profileError
  ]);

  // View 3: Class States
  const classHeaderBadge = el('span', { id: 'classHeaderBadge', className: 'badge' });
  const classParticipantLabel = el('span', { id: 'classParticipantLabel', className: 'muted-text' });

  const stateLobby = el('div', { id: 'stateLobby', className: 'card hidden' }, [
    el('h2', { text: 'Waiting in Lobby' }),
    el('p', { className: 'muted-text', text: 'You are checked in. Look at the projector for the next question.' })
  ]);

  const votingPrompt = el('h2', { id: 'votingPrompt' });
  const yMaxLabel = el('div', { id: 'yMaxLabel', className: 'pad-axis-label' });
  const yMinLabel = el('div', { id: 'yMinLabel', className: 'pad-axis-label' });
  const xMinLabel = el('div', { id: 'xMinLabel', className: 'pad-axis-label pad-axis-side' });
  const xMaxLabel = el('div', { id: 'xMaxLabel', className: 'pad-axis-label pad-axis-side' });
  const padMarker = el('div', { id: 'padMarker', className: 'pad-marker hidden' });
  const padBox = el('div', { id: 'padBox', className: 'pad-box' }, [
    el('div', { className: 'pad-crosshair-x' }),
    el('div', { className: 'pad-crosshair-y' }),
    padMarker
  ]);
  const coordReadout = el('p', { id: 'coordReadout', className: 'muted-text', text: 'Tap or drag inside the grid' });
  const submit2dBtn = el('button', { id: 'submit2dBtn', className: 'btn btn-primary', type: 'button', text: 'Submit Position' });
  const padContainer = el('div', { id: 'padContainer', className: 'hidden' }, [
    el('div', { className: 'pad-wrapper' }, [
      yMaxLabel,
      el('div', { className: 'pad-row' }, [xMinLabel, padBox, xMaxLabel]),
      yMinLabel
    ]),
    coordReadout,
    submit2dBtn
  ]);

  const mcqList = el('div', { id: 'mcqList', className: 'mcq-list' });
  const mcqContainer = el('div', { id: 'mcqContainer', className: 'hidden' }, [mcqList]);
  const voteStatusMsg = el('p', { id: 'voteStatusMsg', className: 'muted-text' });
  const voteError = el('p', { id: 'voteError', className: 'error-text hidden' });

  const stateVoting = el('div', { id: 'stateVoting', className: 'card hidden' }, [
    votingPrompt,
    padContainer,
    mcqContainer,
    voteStatusMsg,
    voteError
  ]);

  const revealPrompt = el('h2', { id: 'revealPrompt' });
  const revealSummary = el('p', { id: 'revealSummary', className: 'muted-text' });
  const stateReveal = el('div', { id: 'stateReveal', className: 'card hidden' }, [
    el('span', { className: 'badge', text: 'Results Revealed' }),
    revealPrompt,
    revealSummary
  ]);

  const stateKicked = el('div', { id: 'stateKicked', className: 'card hidden' }, [
    el('h2', { text: 'Removed from Session' }),
    el('p', { className: 'muted-text', text: 'The instructor removed you from this classroom session.' })
  ]);

  const viewClass = el('section', { id: 'viewClass', className: 'hidden', style: 'display:flex;flex-direction:column;gap:12px;' }, [
    el('div', { className: 'student-header' }, [
      el('span', { className: 'brand-lockup' }, [
        el('img', { src: getBrandLogoUrl(), alt: 'Show of Hands', width: 36, height: 36, className: 'brand-logo-sm' }),
        el('strong', { text: 'Show of Hands' })
      ]),
      classHeaderBadge,
      classParticipantLabel
    ]),
    stateLobby,
    stateVoting,
    stateReveal,
    stateKicked
  ]);

  wrap.append(viewRoom, viewProfile, viewClass);
  rootEl.appendChild(wrap);

  return {
    viewRoom, roomCodeInput, roomContinueBtn, roomError,
    viewProfile, profileRoomBadge, changeRoomBtn, studentNameInput, avatarButtons, joinClassBtn, profileError,
    viewClass, classHeaderBadge, classParticipantLabel,
    stateLobby, stateVoting, votingPrompt, yMaxLabel, yMinLabel, xMinLabel, xMaxLabel,
    padBox, padMarker, coordReadout, submit2dBtn, padContainer, mcqContainer, mcqList,
    voteStatusMsg, voteError, stateReveal, revealPrompt, revealSummary, stateKicked
  };
}

export function getClientToken() {
  const key = 'classpulse_token';
  let token = localStorage.getItem(key);
  if (!token || token.length < 16 || token.length > 128) {
    token = crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`.padEnd(24, '0');
    localStorage.setItem(key, token);
  }
  return token;
}

export function showOnly(nodes, active) {
  for (const n of nodes) n.classList.toggle('hidden', n !== active);
}

export function setError(el, msg) {
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

export function renderMcqOptions(mcqList, options, selectedIndex, onSelect) {
  mcqList.replaceChildren();
  options.forEach((label, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mcq-btn${selectedIndex === idx ? ' selected' : ''}`;
    const letter = document.createElement('span');
    letter.className = 'mcq-letter';
    letter.textContent = String.fromCharCode(65 + idx);
    const text = document.createElement('span');
    text.textContent = label;
    btn.append(letter, text);
    btn.addEventListener('click', () => onSelect(idx, label));
    mcqList.appendChild(btn);
  });
}

export function renderPadMarker(dom, x, y, leftPct, topPct) {
  dom.padMarker.style.left = `${leftPct}%`;
  dom.padMarker.style.top = `${topPct}%`;
  dom.padMarker.classList.remove('hidden');
  dom.coordReadout.textContent = `Selected: (X: ${x}, Y: ${y})`;
}

export function applyAvatarSelection(avatarButtons, emoji) {
  for (const btn of avatarButtons) {
    btn.classList.toggle('active', btn.getAttribute('data-avatar') === emoji);
  }
}
