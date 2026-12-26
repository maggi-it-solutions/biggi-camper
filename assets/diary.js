// Reisetagebuch: Formular, Liste, Strecken, Zuhause, Sicherung
const STARS = { price: 'Preis', sanitary: 'Sanitär', location: 'Lage' };
const localIso = t => { const d = new Date(t); return day(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fmtDate = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const parseNum = v => { const n = parseFloat(String(v).replace(',', '.')); return n >= 0 ? n : null; };
const openTrip = () => state.trips.find(t => !t.done);
const byDate = () => state.trips.filter(t => t.stops.length).sort((a, b) => b.stops[0].t - a.stops[0].t);
const tripName = t => t.name || 'Reise ab ' + fmtDate(t.stops[0].t);
const legText = l => l ? (l.src === 'est' ? 'ca. ' : '') + num(l.km) + ' km' : 'Strecke unbekannt';
let draft = load('draft', null), locating = 0;

let waiting = [];
function locate(done, fail, rough) {                     // fail bekommt den Grund als Text; rough(p, acc, alter) meldet vorab ungefaehre Standorte, true = reicht
  const w = { done, fail, rough }, last = load('fix', null);
  waiting.push(w);
  if (rough && last && last.lat != null && rough({ lat: last.lat, lon: last.lon }, last.acc, Date.now() - last.t)) waiting = waiting.filter(x => x !== w);
  if (bridge.locate) bridge.locate();
  else navigator.geolocation.getCurrentPosition(p => located(p.coords.latitude, p.coords.longitude, Math.round(p.coords.accuracy), 'netz'), () => locateFailed('Kein Standort gefunden.'), { timeout: 60000 });
}
function located(lat, lon, acc, src) { try { localStorage.setItem('fix', JSON.stringify({ t: Date.now(), src, lat, lon, acc })); } catch (e) {} const w = waiting; waiting = []; w.forEach(x => x.done({ lat, lon }, acc)); }
function roughly(lat, lon, acc, age) { waiting = waiting.filter(x => !(x.rough && x.rough({ lat, lon }, acc, age))); }
function quickLocate(done, fail, limit) {                // fuer Wetter und Ziele: done(p, alt); spaetestens nach limit ms, sonst nach der ganzen Suche
  let old = null, over = false, timer = 0;
  const end = f => { if (!over) { over = true; clearTimeout(timer); f(); } };
  const giveUp = why => end(() => old ? done(old.p, true) : fail(why));
  if (limit) timer = setTimeout(() => giveUp('Kein Standort gefunden.'), limit);
  locate(p => end(() => done(p, false)), giveUp, (p, acc, age) => {
    const use = over ? 'now' : roughUse(acc, age);
    if (use === 'now') end(() => done(p, false)); else if (use && (!old || age < old.age)) old = { p, age };
    return use === 'now';
  });
}
function locateFailed(reason) { const w = waiting; waiting = []; w.forEach(x => x.fail(reason)); }

// --- Formular. Der Entwurf wird laufend gesichert, weil Android die App waehrend der Kamera beenden kann.
const saveDraft = () => { try { draft ? localStorage.setItem('draft', JSON.stringify(draft)) : localStorage.removeItem('draft'); } catch (e) {} };
function newStop(tripId) {
  const trip = state.trips.find(t => t.id === tripId);
  draft = { tripId: tripId || null, id: null, t: trip ? trip.stops[trip.stops.length - 1].t : Date.now(), lat: null, lon: null, place: '', photo: null, price: '', stars: {}, notes: '', km: '' };
  saveDraft(); show('diary'); drawForm(); $('form').scrollIntoView();
  if (!trip) locateDraft();                              // Nachgetragene Stopps liegen woanders
}
function editStop(trip, p) {
  draft = Object.assign({}, p, { tripId: trip.id, stars: Object.assign({}, p.stars), price: p.price == null ? '' : p.price, km: p.leg && p.leg.src === 'manual' ? Math.round(p.leg.km * 10) / 10 : '' });
  saveDraft(); drawForm(); $('form').scrollIntoView();
}
function locateDraft() {
  const run = ++locating;
  drawPos('Suche Standort… Das kann bis zu 90 Sekunden dauern.');
  locate((p, acc) => { if (draft && run === locating) { Object.assign(draft, p); saveDraft(); drawPos(acc > 100 ? 'Standort nur auf ca. ' + num(acc) + ' m genau. Bei Bedarf auf der Karte wählen.' : ''); } },
    why => { if (run === locating) drawPos(why + ' Oder auf der Karte wählen.'); });
}
function drawPos(text) {
  if ($('fPos')) $('fPos').textContent = text || (draft.lat == null ? 'Noch kein Standort' : 'Standort gesetzt (' + num(draft.lat, 4) + ' / ' + num(draft.lon, 4) + ')');
}
function drawForm() {
  $('form').style.display = draft ? '' : 'none';
  if (!draft) { $('form').innerHTML = ''; return; }
  const d = draft, stars = k => `<div class="row"><span class="lbl">${STARS[k]}</span><span class="stars" data-stars="${k}">${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${n <= (d.stars[k] || 0) ? 'lit' : ''}" aria-label="${STARS[k]} ${n} Sterne">★</button>`).join('')}</span></div>`;
  $('form').innerHTML = `<h2>${d.id ? 'Stopp bearbeiten' : 'Neuer Stopp'}</h2>
    <div class="grid"><div>
      ${d.photo ? `<img src="photos/${esc(d.photo)}" alt="">` : ''}
      <div class="row"><button data-f="photo">${d.photo ? 'Neues Foto' : 'Foto aufnehmen'}</button></div>
      <div class="row sub" id="fPos"></div>
      <div class="row"><button data-f="here">Hier</button><button data-f="map">Auf Karte wählen</button></div>
      <div class="row"><span class="lbl">Ankunft</span><input type="datetime-local" data-d="t" value="${localIso(d.t)}"></div>
      <div class="row"><span class="lbl">Ort</span><input data-d="place" value="${esc(d.place)}" placeholder="z. B. Campingplatz am See"></div>
    </div><div>
      ${stars('price')}
      <div class="row"><span class="lbl"></span><input class="short" data-d="price" inputmode="decimal" value="${esc(d.price)}"> € pro Nacht</div>
      ${stars('sanitary')}${stars('location')}
      <div class="row"><span class="lbl">Notizen</span><textarea data-d="notes" rows="3">${esc(d.notes)}</textarea></div>
      <div class="row"><span class="lbl">Strecke</span><input class="short" data-d="km" inputmode="decimal" value="${esc(d.km)}" placeholder="auto"> km</div>
      <div class="sub">Leer lassen, dann rechnet die App.</div>
    </div></div>
    <div class="row"><button class="on" data-f="save">Speichern</button><button data-f="cancel">Abbrechen</button>${d.id ? '<button data-f="del" class="right">Löschen</button>' : ''}</div>`;
  drawPos();
}
const savedPhoto = () => { const t = state.trips.find(x => x.id === draft.tripId), p = t && t.stops.find(x => x.id === draft.id); return p ? p.photo : null; };
function dropPhoto(name) { if (name) bridge.deletePhoto(name); }
function closeForm() { draft = null; locating++; saveDraft(); drawForm(); }
function saveStop() {
  const d = draft, old = savedPhoto();
  let trip = state.trips.find(t => t.id === d.tripId) || openTrip();
  if (!trip) state.trips.push(trip = { id: Date.now(), name: '', from: state.home, stops: [], done: false, doneT: null, homeLeg: null });
  let p = trip.stops.find(x => x.id === d.id);
  if (!p) trip.stops.push(p = { id: Date.now(), leg: null });
  if (old && old !== d.photo) dropPhoto(old);
  const km = parseNum(d.km);
  Object.assign(p, { t: Math.min(d.t, Date.now()), lat: d.lat, lon: d.lon, place: d.place.trim(), photo: d.photo, price: parseNum(d.price), stars: d.stars, notes: d.notes.trim() });
  if (km == null && p.leg && p.leg.src === 'manual') p.leg = null;
  syncLegs(trip);
  if (km != null) setManual(p, km);
  closeForm(); changed();
}
function deleteStop() {
  if (!confirm('Stopp mit Foto löschen?')) return;
  const trip = state.trips.find(t => t.id === draft.tripId), old = savedPhoto();
  if (draft.photo !== old) dropPhoto(draft.photo);
  dropPhoto(old);
  trip.stops = trip.stops.filter(p => p.id !== draft.id);
  if (trip.stops.length) syncLegs(trip); else state.trips = state.trips.filter(t => t !== trip);
  closeForm(); changed();
}
$('form').onclick = e => {
  const f = e.target.dataset.f, n = Number(e.target.dataset.n);
  if (n) {
    const k = e.target.parentNode.dataset.stars;
    draft.stars[k] = draft.stars[k] === n ? 0 : n;       // nochmal antippen loescht die Bewertung
    saveDraft();
    e.target.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('lit', Number(b.dataset.n) <= draft.stars[k]));
  }
  if (f === 'photo') bridge.takePhoto();
  if (f === 'here') locateDraft();
  if (f === 'map') pickOnMap('Karte antippen: Wo war der Stopp?', draft, p => { locating++; Object.assign(draft, p); saveDraft(); show('diary'); drawPos(); });
  if (f === 'save') saveStop();
  if (f === 'cancel') { if (draft.photo !== savedPhoto()) dropPhoto(draft.photo); closeForm(); }
  if (f === 'del') deleteStop();
};
$('form').oninput = e => {
  const k = e.target.dataset.d;
  if (!k) return;
  if (k === 't') { const t = new Date(e.target.value).getTime(); if (t) draft.t = t; } else draft[k] = e.target.value;
  saveDraft();
};

// --- Liste
function stopHtml(p, trip) {
  const r = rating(p), s = Object.keys(STARS).filter(k => p.stars[k]).map(k => STARS[k] + ' ' + '★'.repeat(p.stars[k])).join(' · ');
  return `<div class="stop" data-edit="${p.id}" data-trip="${trip.id}">${p.photo ? `<img src="photos/${esc(p.photo)}" alt="" loading="lazy">` : '<div class="noimg"></div>'}
    <div><b>${esc(p.place || 'Stopp')}</b>${r ? `<span class="grade">★ ${num(r, 1)}</span>` : ''}
      <div class="sub">${fmtDate(p.t)} · ${legText(p.leg)}${p.price == null ? '' : ' · ' + num(p.price, p.price % 1 ? 2 : 0) + ' € pro Nacht'}</div>
      ${s ? `<div class="sub">${s}</div>` : ''}${p.notes ? `<div class="notes">${esc(p.notes)}</div>` : ''}</div></div>`;
}
function tripHtml(t) {
  const other = openTrip(), canToggle = !t.done || !other;
  return `<div class="card"><div class="row"><input class="title" data-name="${t.id}" value="${esc(tripName(t))}"><span class="sub">${t.stops.length} ${t.stops.length === 1 ? 'Stopp' : 'Stopps'} · ${num(tripKm(t))} km</span></div>
    ${t.stops.map(p => stopHtml(p, t)).join('')}
    <label class="row ret"><input type="checkbox" data-home="${t.id}" ${t.done ? 'checked' : ''} ${canToggle ? '' : 'disabled'}> ${t.done ? 'Rückfahrt nach Hause' : 'Als Nächstes geht es nach Hause'}</label>
    ${t.done ? `<div class="row"><input class="short" data-homekm="${t.id}" inputmode="decimal" value="${t.homeLeg ? Math.round(t.homeLeg.km) : ''}"> km Heimweg${t.homeLeg && t.homeLeg.src === 'est' ? ' <span class="sub">geschätzt</span>' : ''}</div>` : ''}
    <div class="row"><button data-add="${t.id}">Stopp nachtragen</button></div></div>`;
}
function drawDiary() {
  $('homeInfo').textContent = state.home ? 'Zuhause ist festgelegt.' : 'Zuhause ist noch nicht festgelegt. Ohne Zuhause fehlen Hin- und Rückweg.';
  const list = $('trips');
  if (list.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox])')) return;   // es wird getippt
  const all = [].concat(...state.trips.map(t => t.stops.map(p => [p, t])));
  list.innerHTML = !all.length ? '<div class="card">Noch keine Einträge. Tippe unterwegs auf „Neuer Stopp“.</div>'
    : $('sort').value === 'date' ? byDate().map(tripHtml).join('')
    : '<div class="card">' + all.sort((a, b) => (rating(b[0]) || 0) - (rating(a[0]) || 0)).map(x => stopHtml(x[0], x[1])).join('') + '</div>';
}
$('trips').onclick = e => {
  const s = e.target.closest('[data-edit]'), add = e.target.dataset.add;
  if (add) newStop(Number(add));
  if (!s) return;
  const trip = state.trips.find(t => t.id === Number(s.dataset.trip));
  if (draft && !confirm('Der offene Eintrag wird verworfen. Fortfahren?')) return;
  if (draft && draft.photo !== savedPhoto()) dropPhoto(draft.photo);
  editStop(trip, trip.stops.find(p => p.id === Number(s.dataset.edit)));
};
$('trips').onchange = e => {
  const { name, home, homekm } = e.target.dataset, trip = state.trips.find(t => t.id === Number(name || home || homekm));
  if (!trip) return;
  if (name) trip.name = e.target.value.trim();
  if (home) { trip.done = e.target.checked; trip.doneT = trip.done ? Date.now() : null; syncLegs(trip); }
  if (homekm) {
    const km = parseNum(e.target.value), l = trip.homeLeg;
    if (km != null) trip.homeLeg = { key: l ? l.key : '', km, src: 'manual' }; else { trip.homeLeg = null; syncLegs(trip); }
  }
  e.target.blur(); changed();
};
$('sort').onchange = drawDiary;
$('newBtn').onclick = $('newBtn2').onclick = () => { if (draft) { show('diary'); $('form').scrollIntoView(); } else newStop(); };

// --- Zuhause
function setHome(p) {
  state.home = { lat: p.lat, lon: p.lon };
  for (const t of state.trips) if (!t.from || !t.done) { t.from = state.home; syncLegs(t); }   // abgeschlossene Reisen behalten ihr Zuhause
  show('diary'); changed();
}
$('homeHere').onclick = () => { $('homeInfo').textContent = 'Suche Standort…'; locate((p, acc) => { if (acc > 100) $('homeInfo').textContent = 'Standort zu ungenau (ca. ' + num(acc) + ' m). Bitte auf der Karte wählen.'; else setHome(p); }, why => { $('homeInfo').textContent = why + ' Oder auf der Karte wählen.'; }); };
$('homeMap').onclick = () => pickOnMap('Karte antippen: Wo ist Zuhause?', state.home, setHome);

// --- Strassenrouten nachrechnen (oeffentlicher OSRM-Dienst: hoechstens eine Anfrage pro Sekunde)
let routing = false;
async function resolveRoutes() {
  if (routing) return;
  routing = true;
  const tried = new Set();
  try {
    for (let leg; (leg = pending(state).find(l => !tried.has(l.key)));) {
      tried.add(leg.key);
      const [a, b, c, d] = leg.key.split(',');
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${b},${a};${d},${c}?overview=false`);
      const j = await r.json();
      if (j.code === 'Ok' && leg.src === 'est') { leg.km = j.routes[0].distance / 1000; leg.src = 'route'; save(); redraw(); }
      await new Promise(ok => setTimeout(ok, 1100));
    }
  } catch (e) { /* offline: Schaetzung bleibt, naechster Versuch spaeter */ }
  routing = false;
}
window.addEventListener('online', resolveRoutes);
setInterval(() => { if (pending(state).length) resolveRoutes(); }, 600000);

// --- Sicherung und Ergebnisse aus Android
$('expBtn').onclick = () => bridge.exportBackup(backupJson(), 'BIGGI-Tagebuch-' + day(new Date()) + '.zip');
$('impBtn').onclick = () => bridge.importBackup();
function pendingReady() {
  const photo = bridge.takePending('photo'), backup = bridge.takePending('import');
  if (photo) {
    if (!draft) dropPhoto(photo);
    else { if (draft.photo !== savedPhoto()) dropPhoto(draft.photo); draft.photo = photo; saveDraft(); show('diary'); drawForm(); }
  }
  if (backup) restore(backup);
}
function restore(text) {
  let s;
  try {
    const b = JSON.parse(text);
    if (b.app !== 'BIGGI' || !Array.isArray(b.state.trips)) throw 0;
    s = migrate(b.state);
  } catch (e) { app.message('Das ist keine lesbare BIGGI-Sicherung'); return; }
  if (!confirm('Sicherung mit ' + s.trips.length + ' Reisen einspielen? Alle jetzigen Einträge werden ersetzt.')) return;
  Object.keys(state).forEach(k => delete state[k]);
  Object.assign(state, s);
  bridge.restoreReadings(); for (const m of Object.keys(tags)) if (isHidden(m)) delete tags[m];
  closeForm(); changed(); refresh(); app.message('Sicherung eingespielt');
}
function changed() { save(); redraw(); resolveRoutes(); }
function redraw() { drawDiary(); drawKm(); drawMap(); }

Object.assign(app, { pendingReady, located, roughly, locateFailed });
if (draft) { show('diary'); drawForm(); }
redraw(); pendingReady(); resolveRoutes();
