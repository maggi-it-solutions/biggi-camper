// Wasserwaage (RuuviTag im Bus) und Bordbatterie (Victron SmartShunt)
const FRESH = 30000;                                    // aeltere Messwerte gelten nicht mehr als aktuell
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'aktuell' : 'vor ' + (m < 120 ? m + ' min' : Math.round(m / 60) + ' h'); };

// --- Wasserwaage
const accs = {};                                        // mac -> letzte Messungen { t, v }
let capture = null, setup = null;                       // laufende Messung, laufende Einrichtung
const mean = list => [0, 1, 2].map(i => list.reduce((a, s) => a + s.v[i], 0) / list.length);
function levelSample(mac, v) {
  const t = Date.now();
  accs[mac] = (accs[mac] || []).filter(s => t - s.t < 8000).concat({ t, v });
  if (capture && capture.mac === mac) {
    capture.list = capture.list.concat({ t, v }).slice(-4);
    const m = mean(capture.list);
    if (capture.list.length === 4 && capture.list.every(s => s.v.every((x, i) => Math.abs(x - m[i]) < 0.03))) finish(m);
  }
  drawLevel();
}
function measure(mac, done) {                           // vier ruhige Messungen abwarten
  if (capture) clearTimeout(capture.timer);
  capture = { mac, done, list: [], timer: setTimeout(() => finish(null), 30000) };
  drawLevelSetup();
}
function finish(v) {
  const c = capture;
  clearTimeout(c.timer); capture = null;
  if (v) c.done(v); else app.message('Keine ruhigen Messwerte empfangen. RuuviTag ruhig halten und nochmal tippen.');
  drawLevelSetup(); drawLevel();
}
function currentLevel() {
  const l = state.level, list = l && accs[l.mac];
  return list && list.length && Date.now() - list[list.length - 1].t < FRESH ? levelNow(l, mean(list)) : null;
}
function drawLevel() {
  const n = currentLevel(), text = !state.level ? 'Einrichten' : !n ? 'Kein Signal' : levelText(n);
  $('levelTile').textContent = text;
  $('levelTile').classList.toggle('ok', !!n && n.ok);
  if (!$('level').classList.contains('on')) return;
  $('levelText').textContent = !state.level ? 'Noch nicht eingerichtet' : !n ? 'Kein Signal vom RuuviTag' : text;
  $('levelText').classList.toggle('ok', !!n && n.ok);
  for (const w of ['vl', 'vr', 'hl', 'hr']) {
    const cm = n && Math.round(n.wheels[w]);
    $('w-' + w).textContent = !n ? '–' : cm ? '+' + cm + ' cm' : '✓';
    $('w-' + w).className = 'wheel ' + w + (!n ? '' : cm ? ' up' : ' ok');
  }
  const lim = x => Math.max(-1, Math.min(1, x / 6)) * 40;   // Blase wandert zur hoeheren Seite
  $('bubble').style.transform = n ? `translate(${-lim(n.left)}px,${-lim(n.front)}px)` : '';
  $('bubble').classList.toggle('ok', !!n && n.ok);
  $('levelDeg').textContent = n ? `Seitlich ${num(Math.abs(n.left), 1)}° · längs ${num(Math.abs(n.front), 1)}°` : '';
}
const STEPS = [
  ['Der Bus steht gerade und der RuuviTag liegt an seinem festen Platz.', 'Bus steht gerade'],
  ['Kippe nur den RuuviTag: Hebe die Kante, die zur Motorhaube zeigt, etwa drei Finger breit an. Tippen und halten.', 'Vorne angehoben'],
  ['Kippe ihn jetzt zur Seite: Hebe die Kante zur Fahrerseite (links) an. Tippen und halten.', 'Links angehoben']
];
function drawLevelSetup() {
  const macs = Object.keys(tags).sort(), busy = capture ? ' disabled' : '';
  const wait = capture ? '<div class="row"><b>Messe… bitte ruhig halten</b></div>' : '';
  $('levelSetup').innerHTML = setup ? `<h2>Einrichten, Schritt ${setup.v.length + 1} von 3</h2><div>${STEPS[setup.v.length][0]}</div>
      <div class="row"><button class="on" data-step="1"${busy}>${STEPS[setup.v.length][1]}</button><button data-cancel="1">Abbrechen</button></div>${wait}`
    : !macs.length ? '<h2>Einrichten</h2><div>Es wird ein RuuviTag gebraucht, der fest im Bus liegt oder klebt. Noch keiner empfangen.</div>'
    : `<h2>Einrichten</h2><div class="row"><select id="levelMac" aria-label="RuuviTag für die Wasserwaage">${macs.map(m => `<option value="${m}"${state.level && state.level.mac === m ? ' selected' : ''}>${esc(tagName(m))}</option>`).join('')}</select><button data-start="1"${busy}>${state.level ? 'Neu einrichten' : 'Starten'}</button></div>
      ${state.level ? `<div class="row"><button data-zero="1"${busy}>Jetzt steht er gerade</button></div><div class="sub">Zum Nachstellen, wenn der Bus gerade steht, die Anzeige aber nicht.</div>` : '<div class="sub">Der RuuviTag muss fest im Bus bleiben, nicht im Kühlschrank.</div>'}${wait}`;
}
$('levelSetup').onclick = e => {
  const d = e.target.dataset;
  if (d.start) { setup = { mac: $('levelMac').value, v: [] }; drawLevelSetup(); }
  if (d.cancel) { if (capture) clearTimeout(capture.timer); capture = setup = null; drawLevelSetup(); }
  if (d.zero) measure(state.level.mac, v => { Object.assign(state.level, levelZero(state.level, v)); save(); app.message('Nullpunkt gespeichert'); });
  if (d.step) measure(setup.mac, v => {
    const all = setup.v.concat([v]);
    if (!levelSetup(...all)) { app.message(all.length === 2 ? 'Zu wenig gekippt. Vorne etwas höher anheben.' : 'Nicht erkannt. Nur die linke Kante anheben, etwas höher.'); return; }
    if (all.length < 3) { setup.v = all; return; }
    state.level = Object.assign({ mac: setup.mac }, levelSetup(...all)); setup = null; save();
    app.message('Fertig. RuuviTag wieder genau an seinen Platz legen und befestigen.');
  });
};

// --- Bordbatterie. Der Schluessel liegt getrennt vom Tagebuch und kommt nicht in die Sicherung.
const shunt = load('shunt', { key: '', mac: '', last: null });
let shuntWrong = 0, shuntSaved = 0;
const saveShunt = () => { try { localStorage.setItem('shunt', JSON.stringify(shunt)); } catch (e) {} };
app.victron = async (mac, hex) => {
  const key = shunt.key;
  if (!key || shunt.mac && shunt.mac !== mac) return;   // fremde Geraete auf dem Platz ignorieren
  const d = await parseShunt(hex, key, crypto.subtle);
  if (key !== shunt.key) return;
  if (!d) { if (!shunt.mac) { shuntWrong = Date.now(); drawShunt(); } return; }
  const fresh = !shunt.mac;
  shunt.mac = mac; shunt.last = Object.assign(d, { t: Date.now() });
  if (fresh || Date.now() - shuntSaved > 60000) { shuntSaved = Date.now(); saveShunt(); }
  drawShunt();
};
const flow = a => a == null ? '' : Math.abs(a) < 0.05 ? 'kein Verbrauch' : num(Math.abs(a), 1) + (a > 0 ? ' A Ladung' : ' A Verbrauch');
function drawShunt() {
  const s = shunt.last, live = s && Date.now() - s.t < FRESH * 4;
  const big = !s ? (shunt.key ? 'Kein Signal' : 'Einrichten') : s.soc != null ? num(s.soc) + ' %' : num(s.volt, 1) + ' V';
  const left = s && s.mins != null && s.amps < 0 ? 'reicht noch ca. ' + duration(s.mins) : '';
  $('shuntTile').textContent = big;
  $('shuntTile').classList.toggle('big', !!s); $('shuntTile').classList.toggle('low', !!s && s.soc != null && s.soc <= 20);
  $('shuntSub').textContent = !s ? '' : !live ? ago(s.t) : left || flow(s.amps);
  if (!$('power').classList.contains('on')) return;
  const row = (name, v) => v ? `<div class="row"><span class="sub" style="width:150px">${name}</span><b>${v}</b></div>` : '';
  $('shuntInfo').innerHTML = `<h2>Bordbatterie</h2><div class="big">${big}</div>` + (!s
    ? `<div class="sub">${!shunt.key ? 'Zuerst den Schlüssel eintragen.' : shuntWrong ? 'Ein SmartShunt ist in Reichweite, aber der Schlüssel passt nicht dazu.' : 'Warte auf den SmartShunt. Die Victron-App darf dabei nicht mit ihm verbunden sein.'}</div>`
    : row('Spannung', num(s.volt, 2) + ' V') + row('Strom', flow(s.amps)) + row('Leistung', s.amps == null ? '' : num(Math.abs(s.amps * s.volt)) + ' W') + row('Restlaufzeit', left && duration(s.mins))
      + row('Entnommen', s.used == null ? '' : num(s.used, 1) + ' Ah') + row('Starterbatterie', s.starter == null ? '' : num(s.starter, 2) + ' V')
      + (s.soc == null ? '<div class="sub">Ladestand noch unbekannt. Der SmartShunt kennt ihn, sobald die Batterie einmal voll geladen war.</div>' : '')
      + (s.alarm ? '<div class="hint">Der SmartShunt meldet einen Alarm. Details stehen in der Victron-App.</div>' : '') + `<div class="sub" style="margin-top:8px">${ago(s.t)}</div>`);
  $('keyState').textContent = shunt.key ? 'Schlüssel ist hinterlegt.' : 'Noch kein Schlüssel hinterlegt.';
}
$('keyBtn').onclick = () => {
  const k = $('keyIn').value.replace(/[\s:-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(k)) { app.message('Der Schlüssel hat 32 Zeichen: Ziffern und die Buchstaben a bis f'); return; }
  Object.assign(shunt, { key: k, mac: '', last: null }); shuntWrong = 0; $('keyIn').value = ''; $('keyIn').blur();
  saveShunt(); drawShunt(); app.message('Schlüssel gespeichert');
};
function drawTech() { drawLevel(); drawShunt(); }
app.shown = p => { if (p === 'level' && !setup) drawLevelSetup(); drawTech(); };
drawLevelSetup(); drawTech();
setInterval(drawTech, 5000);
