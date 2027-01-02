// Bound rendered content without narrowing selections, exports or batch actions.
export function pageRange(total, size, requested = 0) {
  const last = Math.max(0, Math.ceil(total / size) - 1);
  const index = Math.max(0, Math.min(requested, last));
  const start = index * size;
  return {index, last, start, end:Math.min(start + size, total)};
}

export function showPages(id, range, total, go) {
  const nav = document.getElementById(id);
  nav.hidden = !range.last;
  if (nav.hidden) return;
  const [previous, label, next] = nav.children;
  const {start, end, index, last} = range;
  previous.disabled = index === 0;
  next.disabled = index === last;
  label.textContent = [start+1,end].map(n => n.toLocaleString()).join('–') + ' of ' + total.toLocaleString();
  previous.onclick = () => go(index-1);
  next.onclick = () => go(index+1);
}

// Small lists stay synchronous. A reset or change of view cancels pending work.
export function searchHandler(count, refresh) {
  let timer;
  const cancel = () => { clearTimeout(timer); timer = undefined; };
  function run() { cancel(); refresh(); }
  function schedule() {
    cancel();
    if (count() <= 120) run();
    else timer = setTimeout(run, 130);
  }
  return {schedule, cancel, flush() { if (timer !== undefined) run(); }};
}

// A shorter page is not evidence that an unprocessed video disappeared.
// Keep unseen IDs until YouTube supplies the complete playlist. Known
// duplicates and unavailable rows are never safe targets.
export function reconcileSelection(selected, library, complete) {
  if (!selected.size) return 0;
  const loaded = new Map(library.map(item => [item.id, item.selectable]));
  let pending = 0;
  for (const id of selected) {
    if (loaded.get(id)) continue;
    if (complete || loaded.has(id)) selected.delete(id);
    else pending++;
  }
  return pending;
}

export function batchSummary({removed, remaining, stopped, failure, stale, warnings, historyError}) {
  const report = [removed.toLocaleString() + (removed === 1 ? ' video' : ' videos') + ' removed from Watch Later.'];
  if (stopped && remaining) report.push('Stopped at your request.');
  if (remaining) report.push(remaining.toLocaleString() + ' still selected.');
  if (failure) report.push(failure);
  else if (stale) report.push('Disconnected. Refresh to check the playlist.');
  for (const text of new Set(warnings)) if (text) report.push(text.trim());
  if (historyError) report.push('Some history is temporary. Open history and save links before closing this window.');
  return {text:report.join(' '), warning:!!(historyError || failure || stale || warnings.some(Boolean))};
}

export function selectAllShortcut(event) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a';
}
