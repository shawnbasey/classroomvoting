/** Host PIN-scoped saved question sets and recent room history controller. */
import { deriveOwnerPinHash } from '../shared/crypto.mjs';

function makeOption(value, text) {
  const opt = document.createElement('option');
  opt.value = value;
  opt.textContent = text;
  return opt;
}

function populateSelect(selectEl, items, emptyText, placeholderText = '') {
  if (!selectEl) return;
  const nodes = [];
  if (items.length === 0) {
    nodes.push(makeOption('', emptyText));
  } else {
    if (placeholderText) nodes.push(makeOption('', placeholderText));
    for (const item of items) nodes.push(makeOption(item.value, item.label));
  }
  selectEl.replaceChildren(...nodes);
  selectEl.value = nodes[0]?.value ?? '';
}

export function createSetsController({ sb, dom, state, getValidatedPin, setHostMsg, refreshAll }) {
  function setStatus(msg) {
    if (dom.setsStatus) dom.setsStatus.textContent = msg || '';
  }

  async function refreshOwnerLists(ownerHash) {
    const [sessRes, setsRes] = await Promise.all([
      sb.rpc('list_owner_sessions', { p_owner_hash: ownerHash }),
      sb.rpc('list_question_sets', { p_owner_hash: ownerHash })
    ]);
    if (sessRes?.error) return { error: sessRes.error.message };
    if (setsRes?.error) return { error: setsRes.error.message };

    const sessions = Array.isArray(sessRes?.data) ? sessRes.data : [];
    const sets = Array.isArray(setsRes?.data) ? setsRes.data : [];

    populateSelect(
      dom.recentRoomsSelect,
      sessions.map((s) => ({
        value: s.room_code,
        label: `${s.room_code} — ${s.question_count ?? 0} Qs, ${s.participant_count ?? 0} joined`
      })),
      'No past rooms for this PIN yet',
      'Select a past room...'
    );

    populateSelect(
      dom.questionSetsSelect,
      sets.map((s) => ({
        value: s.id,
        label: `${s.title} (${s.question_count ?? 0} Qs)`
      })),
      'No saved sets yet'
    );

    return { sessions, sets };
  }

  async function unlockOwner() {
    setHostMsg(dom.sessionError, '');
    const pin = getValidatedPin();
    if (!pin) return null;
    const ownerHash = await deriveOwnerPinHash(pin);
    const res = await refreshOwnerLists(ownerHash);
    if (res.error) {
      setStatus(res.error);
      return null;
    }
    setStatus(`Unlocked ${res.sessions.length} room(s) and ${res.sets.length} saved set(s).`);
    return res;
  }

  async function attachOwnerToSession(pin) {
    if (!state.session || !state.hostToken || !pin) return;
    try {
      const ownerHash = await deriveOwnerPinHash(pin);
      const { error } = await sb.rpc('attach_session_owner', {
        p_session_id: state.session.id,
        p_host_token: state.hostToken,
        p_owner_hash: ownerHash
      });
      if (!error) await unlockOwner();
    } catch {
      // Non-fatal: room remains operable even if owner attachment fails.
    }
  }

  async function saveCurrentSet() {
    if (!state.session) { setStatus('Create or open a class room first.'); return; }
    const pin = getValidatedPin();
    if (!pin) return;
    const title = (dom.setTitleInput?.value || '').trim();
    if (!title) { setStatus('Enter a title for this question set.'); return; }

    const ownerHash = await deriveOwnerPinHash(pin);
    const { error } = await sb.rpc('save_session_question_set', {
      p_session_id: state.session.id,
      p_host_token: state.hostToken,
      p_owner_hash: ownerHash,
      p_title: title
    });
    if (error) { setStatus(error.message); return; }

    dom.setTitleInput.value = '';
    await refreshOwnerLists(ownerHash);
    setStatus(`Saved set "${title}".`);
  }

  async function loadSelectedSet() {
    if (!state.session) { setStatus('Create or open a class room first.'); return; }
    const pin = getValidatedPin();
    if (!pin) return;
    const setId = dom.questionSetsSelect?.value || '';
    if (!setId) { setStatus('Select a saved set to load.'); return; }

    const ownerHash = await deriveOwnerPinHash(pin);
    const { error } = await sb.rpc('load_question_set_into_session', {
      p_session_id: state.session.id,
      p_host_token: state.hostToken,
      p_owner_hash: ownerHash,
      p_set_id: setId
    });
    if (error) { setStatus(error.message); return; }

    await refreshAll();
    setStatus('Loaded question set into current room.');
  }

  async function deleteSelectedSet() {
    const pin = getValidatedPin();
    if (!pin) return;
    const setId = dom.questionSetsSelect?.value || '';
    if (!setId) { setStatus('Select a saved set to delete.'); return; }

    const ownerHash = await deriveOwnerPinHash(pin);
    const { error } = await sb.rpc('delete_question_set', {
      p_owner_hash: ownerHash,
      p_set_id: setId
    });
    if (error) { setStatus(error.message); return; }

    await refreshOwnerLists(ownerHash);
    setStatus('Deleted saved set.');
  }

  return {
    unlockOwner,
    attachOwnerToSession,
    saveCurrentSet,
    loadSelectedSet,
    deleteSelectedSet
  };
}
