/** Host workspace-scoped saved question sets and recent room history controller. */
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

export function createSetsController({ sb, dom, state, hostAccessKey, refreshAll, openConfirm }) {
  let ownerHashPromise = null;
  const getOwnerHash = () => (ownerHashPromise ??= deriveOwnerPinHash(hostAccessKey));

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
        label: s.title
          ? `${s.title} (${s.room_code}) — ${s.participant_count ?? 0} joined`
          : `Room ${s.room_code} — ${s.participant_count ?? 0} joined`
      })),
      'No past rooms yet',
      'Select a class room...'
    );
    if (state.session?.room_code && dom.recentRoomsSelect) {
      const hasRoom = [...(dom.recentRoomsSelect.children || [])].some((o) => o.value === state.session.room_code);
      if (hasRoom) dom.recentRoomsSelect.value = state.session.room_code;
    }

    populateSelect(
      dom.questionSetsSelect,
      sets.map((s) => ({ value: s.id, label: `${s.title} (${s.question_count ?? 0} Qs)` })),
      'No saved question sets yet'
    );

    return { sessions, sets };
  }

  async function refreshLists() {
    const ownerHash = await getOwnerHash();
    const res = await refreshOwnerLists(ownerHash);
    if (res.error) {
      setStatus(res.error);
      return null;
    }
    return res;
  }

  async function attachOwnerToSession() {
    if (!state.session || !state.hostToken) return;
    try {
      const ownerHash = await getOwnerHash();
      const { error } = await sb.rpc('attach_session_owner', {
        p_session_id: state.session.id,
        p_host_token: state.hostToken,
        p_owner_hash: ownerHash
      });
      if (!error) await refreshOwnerLists(ownerHash);
    } catch {
      // Non-fatal: room remains operable even if owner attachment fails.
    }
  }

  async function saveCurrentSet() {
    if (!state.session) { setStatus('Start or open a class room first.'); return; }
    const title = (dom.setTitleInput?.value || '').trim();
    if (!title) { setStatus('Enter a title for this question set.'); return; }

    const ownerHash = await getOwnerHash();
    const { data, error } = await sb.rpc('save_session_question_set', {
      p_session_id: state.session.id,
      p_host_token: state.hostToken,
      p_owner_hash: ownerHash,
      p_title: title
    });
    if (error) { setStatus(error.message); return; }

    dom.setTitleInput.value = '';
    await refreshOwnerLists(ownerHash);
    if (data && dom.questionSetsSelect) {
      const hasOption = [...(dom.questionSetsSelect.children || [])].some((o) => o.value === data);
      if (hasOption) dom.questionSetsSelect.value = data;
    }
    setStatus(`Saved set "${title}".`);
  }

  async function loadSelectedSet() {
    if (!state.session) { setStatus('Start or open a class room first.'); return; }
    const setId = dom.questionSetsSelect?.value || '';
    if (!setId) { setStatus('Select a saved set to load.'); return; }

    const doLoad = async () => {
      const ownerHash = await getOwnerHash();
      const { error } = await sb.rpc('load_question_set_into_session', {
        p_session_id: state.session.id,
        p_host_token: state.hostToken,
        p_owner_hash: ownerHash,
        p_set_id: setId,
        p_replace: true
      });
      if (error) { setStatus(error.message); return; }
      await refreshAll();
      setStatus('Switched room to selected question set.');
    };

    if (state.questions.length > 0 && state.votes.length > 0 && openConfirm) {
      openConfirm({
        title: 'Switch Question Set?',
        body: 'Replace the current questions in this room and clear votes from the previous set? Joined students stay in the room.',
        confirmText: 'Switch Question Set',
        onConfirm: doLoad
      });
      return;
    }
    await doLoad();
  }

  async function deleteSelectedSet() {
    const setId = dom.questionSetsSelect?.value || '';
    if (!setId) { setStatus('Select a saved set to delete.'); return; }

    const ownerHash = await getOwnerHash();
    const { error } = await sb.rpc('delete_question_set', { p_owner_hash: ownerHash, p_set_id: setId });
    if (error) { setStatus(error.message); return; }

    await refreshOwnerLists(ownerHash);
    setStatus('Deleted saved set.');
  }

  return {
    refreshLists,
    attachOwnerToSession,
    saveCurrentSet,
    loadSelectedSet,
    deleteSelectedSet
  };
}
