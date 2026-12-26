// Temperaturverlauf aus der Datenbank, Sensorstatus und automatische Sicherung
const parse = t => { try { return JSON.parse(t || '{}'); } catch (e) { return {}; } };
const zone = () => -new Date().getTimezoneOffset() * 60000;
const series = (mac, from, bucket) => { const r = parse(bridge.series(mac, from, bucket, zone())); return Array.isArray(r) ? r : []; };

// --- Letzte Werte und 48-Stunden-Linie der Startseite
const recent = {};
function loadRecent() {
  const last = parse(bridge.latest());
  for (const mac in last) {
    const [t, temp, hum] = last[mac], old = tags[mac];
    if (!isHidden(mac) && (!old || old.seen < t)) tags[mac] = Object.assign(old || {}, { temp, hum, seen: t });
  }
  for (const mac in tags) recent[mac] = series(mac, Date.now() - 48 * 3600000, 1800000);
}
function moveOldHistory() {                             // bis 1.8 lag der Verlauf in der Oberflaeche
  const rows = [];
  for (const mac in tags) { for (const h of tags[mac].hist || []) rows.push([mac, h[0], h[1], ''].join(';')); }
  if (rows.length) bridge.addReadings(rows.join('\n'));
  for (const mac in tags) delete tags[mac].hist;
  if (rows.length) save();
}

// --- Seite Temperaturverlauf
const H1 = 3600000, D1 = 24 * H1;
const RANGES = { '24 h': [D1, 300000], '7 Tage': [7 * D1, 1800000], '30 Tage': [30 * D1, 2 * H1], '1 Jahr': [365 * D1, D1], Alles: [0, D1] };
const view = { mac: '', range: '24 h', hum: false };
let plot = null;
function drawTemps() {
  const macs = Object.keys(tags).sort();
  if (!macs.includes(view.mac)) view.mac = macs[0] || '';
  const btn = (attr, v, on, text) => `<button data-${attr}="${v}" class="${on ? 'on' : ''}">${text}</button>`;
  $('tempBar').innerHTML = Object.keys(RANGES).map(r => btn('range', r, r === view.range, r)).join('') +
    `<select id="tempMac" class="right" aria-label="Sensor">${macs.map(m => `<option value="${esc(m)}"${m === view.mac ? ' selected' : ''}>${esc(tagName(m))}</option>`).join('')}</select>` +
    btn('hum', view.hum ? '' : 1, view.hum, 'Feuchte');
  const [span, bucket] = RANGES[view.range], now = Date.now();
  const rows = (view.mac ? series(view.mac, span ? now - span : 0, bucket) : []).filter(r => !view.hum || r[4] != null)
    .map(r => view.hum ? { t: r[0], v: r[4], min: r[4], max: r[4] } : { t: r[0], v: r[1], min: r[2], max: r[3] });
  const unit = view.hum ? ' %' : ' °C', d = view.hum ? 0 : 1, when = t => new Date(bucket === D1 ? t + D1 / 2 : t).toLocaleString('de-DE', bucket === D1 ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const hiddenN = (state.hidden || []).length;
  $('tempFoot').innerHTML = (view.mac ? '<button id="hideTag">Sensor ausblenden</button>' : '') + (hiddenN ? `<button id="unhide">Ausgeblendete zeigen (${hiddenN})</button>` : '');
  if (!rows.length) { plot = null; $('tempStats').textContent = ''; $('tempTable').innerHTML = ''; $('chart').innerHTML = '<div class="sub">Für diesen Zeitraum gibt es noch keine Werte.</div>'; return; }
  const low = rows.reduce((a, r) => r.min < a.min ? r : a), high = rows.reduce((a, r) => r.max > a.max ? r : a), avg = rows.reduce((a, r) => a + r.v, 0) / rows.length;
  $('tempStats').innerHTML = `<span>Tiefstwert <b>${num(low.min, d)}${unit}</b> <span class="sub">${when(low.t)}</span></span><span>Mittel <b>${num(avg, d)}${unit}</b></span><span>Höchstwert <b>${num(high.max, d)}${unit}</b> <span class="sub">${when(high.t)}</span></span>`;
  $('tempTable').innerHTML = rows.slice(-400).reverse().map(r => `<tr><td>${when(r.t)}</td><td>${num(r.v, d)}${unit}</td>${view.hum ? '' : `<td>${num(r.min, d)} bis ${num(r.max, d)}${unit}</td>`}</tr>`).join('');
  const W = Math.max(280, $('chart').clientWidth), H = Math.max(160, $('chart').clientHeight), L = 52, R = 14, T = 10, B = 26;
  const t0 = span ? now - span : Math.min(rows[0].t, now - D1), scale = niceScale(low.min, high.max, Math.max(3, Math.round(H / 60)));
  const x = t => L + (t - t0) / (now - t0) * (W - L - R), y = v => T + (scale.max - v) / (scale.max - scale.min) * (H - T - B), p = (t, v) => x(t).toFixed(1) + ' ' + y(v).toFixed(1);
  const parts = splitGaps(rows, Math.max(bucket * 2.5, 45 * 60000));
  $('chart').innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Verlauf ${esc(tagName(view.mac))}: ${num(low.min, d)} bis ${num(high.max, d)}${unit}">
    ${scale.ticks.map(v => `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 5}" text-anchor="end">${num(v, scale.step < 1 ? 1 : 0)}${view.hum ? '%' : '°'}</text>`).join('')}
    ${timeTicks(t0, now, Math.floor((W - L - R) / 75)).map(k => `<text x="${x(k.t)}" y="${H - 6}" text-anchor="middle">${k.text}</text>`).join('')}
    ${view.hum ? '' : parts.map(s => `<path class="band" d="M${s.map(r => p(r.t, r.max)).join('L')}L${s.slice().reverse().map(r => p(r.t, r.min)).join('L')}Z"/>`).join('')}
    ${parts.map(s => `<path class="line" d="M${s.map(r => p(r.t, r.v)).join('L')}${s.length === 1 ? 'h0' : ''}"/>`).join('')}
    <g id="cross" visibility="hidden"><line class="hair" y1="${T}" y2="${H - B}"/><circle r="5"/></g></svg><div id="tip" hidden></div>`;
  plot = { rows, x, y, W, i: rows.length - 1, text: r => [num(r.v, d) + unit, when(r.t) + (view.hum || r.min === r.max ? '' : ` · ${num(r.min, d)} bis ${num(r.max, d)}${unit}`)] };
}
function pointAt(i) {
  const c = $('cross'), r = plot && plot.rows[i];
  if (!r || !c) return;
  plot.i = i;
  const x = plot.x(r.t), tip = $('tip'), [value, label] = plot.text(r), b = document.createElement('b'), s = document.createElement('div');
  c.setAttribute('visibility', 'visible');
  c.firstChild.setAttribute('x1', x); c.firstChild.setAttribute('x2', x);
  c.lastChild.setAttribute('cx', x); c.lastChild.setAttribute('cy', plot.y(r.v));
  b.textContent = value; s.textContent = label; s.className = 'sub';
  tip.textContent = ''; tip.append(b, s); tip.hidden = false;
  tip.style.left = Math.max(0, Math.min(plot.W - tip.offsetWidth, x + (x > plot.W / 2 ? -tip.offsetWidth - 12 : 12))) + 'px';
}
$('chart').onpointermove = $('chart').onpointerdown = e => {
  if (!plot) return;
  const px = e.clientX - $('chart').getBoundingClientRect().left;
  let best = 0;
  plot.rows.forEach((r, i) => { if (Math.abs(plot.x(r.t) - px) < Math.abs(plot.x(plot.rows[best].t) - px)) best = i; });
  pointAt(best);
};
$('chart').onkeydown = e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s && plot) { e.preventDefault(); pointAt(Math.max(0, Math.min(plot.rows.length - 1, plot.i + s))); } };
$('tempBar').onclick = e => {
  const d = e.target.dataset;
  if (d.range) view.range = d.range; else if (d.hum != null) view.hum = !!d.hum; else return;
  drawTemps();
};
$('tempBar').onchange = e => { view.mac = e.target.value; drawTemps(); };
$('tempFoot').onclick = e => {
  if (e.target.id === 'hideTag' && confirm(tagName(view.mac) + ' ausblenden? Die gespeicherten Werte bleiben erhalten.')) {
    for (const m of Object.keys(tags)) state.names[m] = tagName(m);   // Standardnamen haengen von der Reihenfolge ab
    state.hidden = (state.hidden || []).concat(view.mac); delete tags[view.mac];
  } else if (e.target.id === 'unhide') { state.hidden = []; loadRecent(); } else return;
  save(); drawTags(); drawTemps(); drawSensors();
};
$('tags').onclick = e => { const c = e.target.closest('[data-tag]'); if (c && !e.target.closest('input')) { view.mac = c.dataset.tag; show('temps'); } };
window.addEventListener('resize', () => { if ($('temps').classList.contains('on')) drawTemps(); });

// --- Sensorstatus
function drawSensors() {
  const b = parse(bridge.backupInfo());
  $('sensors').innerHTML = sensorStatus(Date.now(), parse(bridge.sensors()), Object.keys(tags).sort().map(m => ({ name: tagName(m), t: tags[m].seen })),
    { key: shunt.key, t: shunt.last && shunt.last.t }, load('fix', null), b)
    .map(c => `<div class="chip ${c.level}"><i></i><b>${c.name}</b> ${esc(c.text)}</div>`).join('');
  $('autoInfo').textContent = !b.folder ? 'Noch nicht eingerichtet. Am besten einen Ordner auf der SD-Karte wählen.'
    : `Täglich in „${b.folder}“. ` + (b.error ? 'Letzter Versuch fehlgeschlagen. Ist die Karte eingelegt? Sonst Ordner neu wählen.' : b.at ? 'Zuletzt am ' + new Date(b.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '.' : 'Die erste Sicherung läuft…');
}

// --- Automatische Sicherung: einmal am Tag, sobald BIGGI offen ist
const backupJson = () => JSON.stringify({ app: 'BIGGI', version: 2, state });
app.backupNow = () => { bridge.autoBackup(backupJson()); drawSensors(); };
app.backupDone = drawSensors;
function autoBackup() { const b = parse(bridge.backupInfo()); if (b.folder && (b.error || Date.now() - b.at > D1 - H1)) app.backupNow(); }
$('autoBtn').onclick = () => bridge.chooseFolder();
setTimeout(autoBackup, 60000); setInterval(autoBackup, H1);

function refresh() { loadRecent(); drawTags(); drawSensors(); if ($('temps').classList.contains('on')) drawTemps(); }
app.resumed = refresh;
moveOldHistory(); refresh();
setInterval(refresh, 300000); setInterval(drawSensors, 5000);
