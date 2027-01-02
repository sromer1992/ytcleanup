import {subjectNames, detectSubjects} from './subjects.js';
import {countSubjects} from './library.js';
import {changeSubjects} from './preferences.js';

const $ = id => document.getElementById(id);
export const settingKey = 'ytcleanup.detectSubjects';
const unknown = 'Uncategorised';
const normalise = text => text.trim().replace(/\s+/g, ' ');
const sameName = (a,b) => a.toLowerCase() === b.toLowerCase();

function enabledHere() {
  try { return localStorage.getItem(settingKey) === '1'; }
  catch { return false; }
}

// The setting belongs to this Chrome profile. Corrections use the same
// per-playlist storage and verified IDs as dates and playback marks.
export function createSubjectUI({context, matches, refresh, rebuild, commit}) {
  let enabled = enabledHere();
  let active = new Set();
  const trigger = $('subjects');
  const dialog = $('subjectDialog');
  const list = $('subjectList');
  const nameField = $('subjectName');
  const apply = $('applySubjects');
  let editing;
  let draft;

  function updateLabel() {
    const names = [...active];
    trigger.hidden = !enabled;
    trigger.classList.toggle('active', active.size > 0);
    trigger.querySelector('span').textContent = active.size > 1 ? active.size + ' subjects' : names[0] || 'All subjects';
    trigger.title = names.join(', ') || 'Filter by subject';
  }

  function reset() {
    active.clear();
    updateLabel();
  }
  updateLabel();

  function sync() {
    const next = enabledHere();
    if (enabled === next) return;
    enabled = next;
    if (dialog.open) dialog.close();
    reset();
  }

  $('settings').onclick = () => {
    $('autoSubjects').checked = enabled;
    $('settingsError').textContent = '';
    $('settingsDialog').showModal();
  };
  $('cancelSettings').onclick = () => $('settingsDialog').close();
  $('saveSettings').onclick = () => {
    const next = $('autoSubjects').checked;
    if (enabled !== next) {
      try {
        if (next) localStorage.setItem(settingKey, '1');
        else localStorage.removeItem(settingKey);
      } catch {
        $('settingsError').textContent = 'Could not save this setting in Chrome.';
        return;
      }
      sync();
      rebuild();
    }
    $('settingsDialog').close();
  };

  function syncChecks() {
    for (const input of list.querySelectorAll('input')) input.checked = draft.has(input.value);
    apply.disabled = !!editing && draft.size === 0;
  }

  function resetDraft(names) {
    draft = new Set(names);
    nameField.value = '';
    $('subjectError').textContent = '';
    syncChecks();
  }

  function choose(name, checked) {
    // Uncategorised can be combined with other filters but is exclusive
    // when assigning subjects to a single video.
    if (checked) {
      if (editing && name === unknown) draft.clear();
      else if (editing) draft.delete(unknown);
      draft.add(name);
    } else draft.delete(name);
    syncChecks();
  }

  function appendChoice(name, count) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = name;
    input.onchange = () => choose(name, input.checked);
    const text = document.createElement('span');
    text.textContent = name;
    label.append(input, text);
    if (count !== undefined) {
      const badge = document.createElement('small');
      badge.textContent = count.toLocaleString();
      label.append(badge);
    }
    list.append(label);
    return input;
  }

  function open(item = null) {
    const {owner, library} = context();
    if (!enabled || (item && (!item.selectable || !owner))) return;
    editing = item && {item, owner};
    const counts = item ? null : countSubjects(matches());
    const available = countSubjects(library).keys();
    const choices = item ? new Set([...subjectNames, ...available]) :
      new Set([...available, ...active].sort((a,b) =>
        (counts.get(b) || 0) - (counts.get(a) || 0) || a.localeCompare(b)));
    if (choices.delete(unknown)) choices.add(unknown);
    $('subjectTitle').textContent = item ? 'Edit subjects' : 'Filter by subject';
    $('subjectHint').textContent = item ? item.title : 'Show videos matching any ticked subject. A video can have more than one.';
    $('clearSubjects').textContent = item ? 'Use automatic' : 'Clear';
    apply.textContent = item ? 'Save' : 'Apply';
    $('newSubject').hidden = !item;
    list.replaceChildren();
    for (const name of choices) appendChoice(name, item ? undefined : counts.get(name) || 0);
    resetDraft(item ? item.subjects : active);
    dialog.showModal();
    list.scrollTop = 0;
  }

  trigger.onclick = () => open();
  $('cancelSubjects').onclick = () => dialog.close();
  $('clearSubjects').onclick = () => {
    resetDraft(editing ? detectSubjects(editing.item.title, editing.item.channel) : []);
  };

  function addName() {
    const name = normalise(nameField.value);
    if (!editing || !name) return;
    const existing = [...list.querySelectorAll('input')].find(input => sameName(input.value, name));
    const input = existing || appendChoice(name);
    choose(input.value, true);
    nameField.value = '';
    input.scrollIntoView({block:'nearest'});
  }

  $('newSubject').onsubmit = event => {
    event.preventDefault();
    addName();
    nameField.focus();
  };

  apply.onclick = () => {
    if (!enabled || !dialog.open) return;
    if (!editing) {
      active = draft;
      updateLabel();
      dialog.close();
      refresh();
      return;
    }
    const {owner, item} = editing;
    if (owner !== context().owner) return dialog.close();
    addName();
    if (!draft.size) return;
    const automatic = detectSubjects(item.title, item.channel);
    const useAuto = automatic.length === draft.size && automatic.every(name => draft.has(name));
    if (!commit(current => changeSubjects(current, item.id, useAuto ? null : [...draft]))) {
      $('subjectError').textContent = 'Could not save this correction. Check local storage and try again.';
      return;
    }
    dialog.close();
    refresh(true);
  };

  dialog.onclose = () => {
    if (dialog.open) return;
    editing = null;
    list.replaceChildren();
  };
  return {
    get detect() { return enabled ? detectSubjects : null; },
    get active() { return active; },
    sync, reset, edit:open,
    afterRemoval(names, library) {
      if (!active.size || !names.size) return;
      const remaining = countSubjects(library);
      for (const name of names) if (!remaining.has(name)) active.delete(name);
      updateLabel();
    }
  };
}
