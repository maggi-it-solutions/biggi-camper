// Termine nach Datum oder Tachostand (Seite Kilometer & Termine)
const TASKS = { 'TÜV': [24, null], 'Gasprüfung': [24, null], 'Ölwechsel': [12, 15000], 'Reifenwechsel': [6, null] };   // Vorschlaege: Monate, km
let taskId = null;
const deDate = d => d.split('-').reverse().join('.');
const taskField = (id, v) => { $(id).value = v == null ? '' : v; };
function drawTasks() {
  const today = day(new Date()), odo = odometer(state);
  const list = state.tasks.map(t => ({ t, s: taskState(t, today, odo) })).sort((a, b) => a.s.rank - b.s.rank);
  $('taskList').innerHTML = list.map(({ t, s }) => `<div class="row task"><span><i class="${s.level}"></i><b>${esc(t.name)}</b> <span class="${s.level === 'ok' ? 'sub' : s.level}">${s.text}</span></span>
    <button data-tdone="${t.id}">Erledigt</button><button data-tedit="${t.id}">Ändern</button></div>`).join('') || '<div class="sub">Noch keine Termine eingetragen</div>';
  const due = list.filter(x => x.s.level !== 'ok');
  $('due').hidden = !due.length;
  if (due.length) { $('due').textContent = due[0].t.name + ' ' + due[0].s.text + (due.length > 1 ? ' (+' + (due.length - 1) + ')' : ''); $('due').className = due[0].s.level; }
}
function taskForm(t) {
  taskId = t ? t.id : null;
  taskField('tName', t && t.name); taskField('tDate', t && t.date); taskField('tKm', t && t.km); taskField('tMonths', t && t.months); taskField('tEvery', t && t.every);
  $('tTitle').textContent = t ? 'Termin ändern' : 'Neuer Termin'; $('tCancel').hidden = $('tDel').hidden = !t;
}
$('tPick').innerHTML = Object.keys(TASKS).map(n => `<button data-pick="${n}">${n}</button>`).join('');
$('tPick').onclick = e => {
  const n = e.target.dataset.pick;
  if (n) { taskField('tName', n); taskField('tMonths', TASKS[n][0]); taskField('tEvery', TASKS[n][1]); $('tDate').focus(); }
};
$('tSave').onclick = () => {
  const whole = id => { const v = kmValue(id); return v == null || v === 0 ? null : Math.round(v); };
  const t = { id: taskId || Math.max(Date.now(), ...state.tasks.map(x => x.id + 1)), name: $('tName').value.trim(), date: $('tDate').value, km: whole('tKm'), months: whole('tMonths'), every: whole('tEvery') };
  if (!t.name || !t.date && t.km == null) { app.message('Bitte Name und Datum oder Tachostand eintragen'); return; }
  state.tasks = state.tasks.filter(x => x.id !== t.id).concat(t);
  taskForm(null); save(); drawTasks(); app.message('Termin gespeichert');
};
$('tCancel').onclick = () => taskForm(null);
$('tDel').onclick = () => { if (confirm('Diesen Termin löschen?')) { state.tasks = state.tasks.filter(x => x.id !== taskId); taskForm(null); save(); drawTasks(); } };
$('taskList').onclick = e => {
  const { tdone, tedit } = e.target.dataset, t = state.tasks.find(x => x.id === Number(tdone || tedit));
  if (!t) return;
  if (tedit) { taskForm(t); $('tTitle').scrollIntoView(); return; }
  const next = taskNext(t, day(new Date()), odometer(state));
  if (next === false) { app.message('Bitte zuerst den Tachostand eintragen'); return; }
  const text = next && [next.date && 'am ' + deDate(next.date), next.km != null && 'bei ' + num(next.km) + ' km'].filter(Boolean).join(' oder ');
  if (!confirm(next ? t.name + ' erledigt? Nächster Termin ' + text + '.' : t.name + ' erledigt? Der Termin wird entfernt, weil keine Wiederholung eingetragen ist.')) return;
  state.tasks = state.tasks.filter(x => x !== t).concat(next || []);
  if (taskId === t.id) taskForm(null);
  save(); drawTasks();
};
$('due').onclick = () => show('km');
taskForm(null);
setInterval(drawTasks, 3600000);
