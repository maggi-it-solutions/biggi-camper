const $ = id => document.getElementById(id);
const bridge = window.Android || { series() { return '[]'; }, latest() { return ''; }, sensors() { return ''; }, backupInfo() { return ''; }, addReadings() {}, restoreReadings() {}, chooseFolder() {}, autoBackup() {}, takePhoto() {}, takePending() { return ''; }, deletePhoto() {}, exportBackup() {}, importBackup() {}, keepOn() {}, battery() { return ''; }, openMaps(app, web) { window.open(web); }, openWeb(url) { window.open(url, '_blank', 'noopener'); } };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const save = () => { try { localStorage.setItem('state', JSON.stringify(state)); localStorage.setItem('tags', JSON.stringify(tags)); } catch (e) { app.message('Speichern fehlgeschlagen. Bitte Sicherung erstellen.'); } };
const state = migrate(load('state', {}));
const tags = load('tags', {});
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = (n, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
let map, marker, stopLayer, camps, picking = null, here = null;

const isHidden = mac => (state.hidden || []).includes(mac);
function spark(rows) {                                  // letzte 48 Stunden: [t, Mittel, Min, Max, Feuchte]
  if (rows.length < 2) return '<div class="sub">Verlauf entsteht gerade</div>';
  const t0 = rows[0][0], tw = rows[rows.length - 1][0] - t0, min = Math.min(...rows.map(r => r[2])), max = Math.max(...rows.map(r => r[3]));
  const pts = rows.map(r => ((r[0] - t0) / tw * 300).toFixed(1) + ',' + (55 - (r[1] - min) / (max - min || 1) * 50).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 300 60" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#f2a93b" stroke-width="2"/></svg>
    <div class="sub">48 h: ${num(min, 1)} bis ${num(max, 1)} °C</div>`;
}
const tagName = mac => { const i = Object.keys(tags).sort().indexOf(mac); return state.names[mac] || (i === 0 ? 'Innen' : i === 1 ? 'Kühlschrank' : 'Sensor ' + (i + 1)); };
function drawTags() {
  if (document.activeElement && document.activeElement.dataset.mac) return;   // Name wird getippt
  const list = Object.keys(tags).sort();
  $('tags').innerHTML = list.map(mac => {
    const t = tags[mac], name = tagName(mac);
    return `<div class="card tile" data-tag="${mac}" role="button" tabindex="0"><h2><input data-mac="${mac}" value="${esc(name)}"></h2>
      <div class="big">${num(t.temp, 1)} °C</div>
      <div class="sub">${t.hum == null ? '' : num(t.hum) + ' % Feuchte · '}${t.volt == null ? '' : 'Batterie ' + num(t.volt, 2) + ' V · '}${since(Date.now(), t.seen)}</div>
      ${spark(recent[mac] || [])}</div>`;
  }).join('') || '<div class="card">Noch kein RuuviTag empfangen. Bluetooth und Standort einschalten.</div>';
}
function drawKm() {
  const now = new Date(), month = day(now).slice(0, 7), year = month.slice(0, 4);
  $('kmMonth').textContent = num(sumKm(state, month)) + ' km';
  $('kmYear').textContent = now.toLocaleString('de-DE', { month: 'long' }) + ' · ' + year + ': ' + num(sumKm(state, year)) + ' km';
  const stops = [].concat(...state.trips.map(t => t.stops)).sort((a, b) => b.t - a.t), last = stops[0];
  $('lastStop').textContent = last ? (last.place || 'Stopp') + ' · ' + new Date(last.t).toLocaleDateString('de-DE') : 'Noch keine Einträge';
  const months = monthsOf(state).slice(0, 18);
  const max = Math.max(1, ...months.map(m => sumKm(state, m)));
  $('months').innerHTML = months.map(m => `<div class="bar"><span>${m.slice(5)}/${m.slice(0, 4)}</span><i style="width:${sumKm(state, m) / max * 55}%"></i>${num(sumKm(state, m))} km</div>`).join('') || '<div class="sub">Noch keine Daten</div>';
  const o = odometer(state);
  $('odo').textContent = o == null ? '–' : num(o) + ' km';
  const active = mountedOn(state, Infinity);
  $('sets').innerHTML = state.sets.map(s => `<div class="row"><span style="margin-right:auto">${esc(s.name)}: <b>${num(setKm(state, s.id))} km</b></span>
    ${s.id === active ? '<span class="sub">montiert</span>' : `<button data-mount="${s.id}">Montieren</button>`}
    <button data-del="${s.id}">Löschen</button></div>`).join('') || '<div class="sub">Noch kein Reifensatz eingetragen</div>';
  $('readings').innerHTML = state.readings.slice(-5).reverse().map(r => `<div class="row"><span class="sub" style="margin-right:auto">${new Date(r.t).toLocaleDateString('de-DE')}: ${num(r.km)} km</span><button data-rdel="${r.t}">Löschen</button></div>`).join('');
  drawTasks(); drawLoan();
}
const app = {
  ruuvi(mac, hex) {
    const d = parseRuuvi(hex);
    if (!d || isHidden(mac)) return;
    const t = tags[mac] || (tags[mac] = {}), now = Date.now();
    Object.assign(t, { temp: d.temp, hum: d.hum, volt: d.volt, seen: now });
    if (d.acc) levelSample(mac, d.acc);
    if (!app.saved || now - app.saved > 300000) { app.saved = now; save(); }     // der Verlauf liegt in der Datenbank
  },
  message(text) { $('toast').textContent = text; $('toast').style.display = 'block'; clearTimeout(app.timer); app.timer = setTimeout(() => { $('toast').style.display = ''; }, 5000); }
};
function drawMap() {
  if (!map) return;
  stopLayer.clearLayers();
  for (const t of state.trips) {
    const pts = t.stops.filter(p => p.lat != null), at = p => [p.lat, p.lon];
    const way = (t.from ? [t.from] : []).concat(pts, t.done && t.from ? [t.from] : []);
    L.polyline(way.map(at), { color: '#e0672f', weight: 3, dashArray: '6 8' }).addTo(stopLayer);
    for (const p of pts) {
      const r = rating(p);
      L.circleMarker(at(p), { radius: 9, color: '#e0672f', fillOpacity: .9 }).addTo(stopLayer)
        .bindTooltip(r ? '★ ' + num(r, 1) : esc(p.place || 'Stopp'), { permanent: true, direction: 'top', offset: [0, -8] })
        .bindPopup(`<b>${esc(p.place || 'Stopp')}</b><br>${new Date(p.t).toLocaleDateString('de-DE')}${p.price == null ? '' : '<br>' + num(p.price, 2) + ' € pro Nacht'}${p.notes ? '<br>' + esc(p.notes) : ''}${routeButton(p)}`);
    }
  }
  if (here) marker.setLatLng(here).addTo(map);
}
function pickOnMap(text, start, done) {                 // naechstes Antippen der Karte liefert den Ort
  show('mapp'); picking = done; $('mapInfo').textContent = text;
  if (start && start.lat != null) map.setView([start.lat, start.lon], 13);
}
function initMap() {
  if (map) { map.invalidateSize(); return; }
  const last = [].concat(...state.trips.map(t => t.stops)).filter(p => p.lat != null).sort((a, b) => b.t - a.t)[0] || state.home;
  map = L.map('map').setView(last ? [last.lat, last.lon] : [50.1, 8.3], last ? 10 : 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap-Mitwirkende' }).addTo(map);
  map.on('dragstart', () => { moved = true; });
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));
  stopLayer = L.layerGroup().addTo(map);
  marker = L.marker([0, 0], { icon: L.divIcon({ className: 'me', iconSize: [26, 26] }), zIndexOffset: 1000, interactive: false })
    .bindTooltip('Du bist hier', { permanent: true, direction: 'bottom', offset: [0, 14], className: 'metip' });
  camps = L.layerGroup().addTo(map);
  map.on('click', e => {
    if (!picking) return;
    const done = picking, c = e.latlng.wrap();
    picking = null; $('mapInfo').textContent = '';
    done({ lat: c.lat, lon: c.lng });
  });
  drawMap();
}
// Overpass-Server sind oft kurz ueberlastet: der Reihe nach versuchen, den Hauptserver zweimal
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
async function overpass(query, note = t => { $('mapInfo').textContent = t; }) {
  let reached = false;
  for (const [i, url] of OVERPASS.entries()) {
    if (i) { note('Server antwortet nicht, neuer Versuch…'); await new Promise(ok => setTimeout(ok, 1500)); }
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: stop.signal });
      reached = true;
      const j = r.ok ? await r.json() : null;
      if (j && (j.elements.length || !j.remark)) return j.elements;       // remark ohne Treffer = abgebrochen
    } catch (e) { if (e.name === 'AbortError') reached = true; }
    finally { clearTimeout(timer); }
  }
  throw new Error(reached ? 'Der Kartendienst ist gerade überlastet. Versuch es später oder nimm Google Maps.' : 'Keine Verbindung zum Kartendienst. Ist das Internet an?');
}
// Liste neben der Karte, nach Entfernung sortiert
let places = [], placesAt = null;
function drawPlaces() {
  $('places').hidden = !places.length;
  if (!places.length) return;
  const me = here && { lat: here[0], lon: here[1] }, near = me && meters(me, placesAt) < 25000, from = near ? me : placesAt;
  places.forEach(p => { p.dist = meters(from, p) / 1000; });
  places.sort((a, b) => a.dist - b.dist);
  $('places').innerHTML = `<div class="head"><div><b>${places.length} Treffer</b><div class="sub">Luftlinie ab ${near ? 'deinem Standort' : 'Kartenmitte'}</div></div><button data-close="1" aria-label="Liste schließen">✕</button></div>
    <div class="list">${places.map((p, i) => `<button class="place" data-i="${i}"><i style="background:${p.color}"></i><span>${esc(p.name)}${p.name === p.kind ? '' : `<div class="sub">${p.kind}</div>`}${p.notes.some(n => n === 'nur für Gäste') ? '<div class="sub">nur für Gäste</div>' : ''}</span><em>${num(p.dist, p.dist < 10 ? 1 : 0)} km</em></button>`).join('')}</div>`;
}
$('places').onclick = e => {
  if (e.target.dataset.close) { $('places').hidden = true; return; }
  const b = e.target.closest('.place'), p = b && places[Number(b.dataset.i)];
  if (!p) return;
  document.querySelectorAll('.place').forEach(x => x.classList.toggle('sel', x === b));
  moved = true;
  map.setView([p.lat, p.lon], Math.max(map.getZoom(), 13), { animate: false });
  p.marker.openPopup();
};
const webLink = u => u && `<br><button class="web" data-web="${esc(u)}">${esc(new URL(u).hostname.replace(/^www\./, ''))} öffnen</button>`;
const routeButton = p => `<br><button class="route" data-route="${p.lat},${p.lon}">Route in Google Maps</button>`;
$('kind').innerHTML = Object.keys(KINDS).map(k => `<option value="${k}">${KINDS[k].label}</option>`).join('');
async function loadPlaces(near) {                       // near: kleinerer Umkreis in km
  const c = map.getCenter(), k = $('kind').value, K = KINDS[k], km = near || K.km;
  $('mapInfo').textContent = 'Lade…'; $('campBtn').disabled = $('kind').disabled = true;
  try {
    const list = await overpass(kindQuery(k, c.lat, c.lng, km));
    camps.clearLayers();
    placesAt = { lat: c.lat, lon: c.lng };
    places = list.map(e => placeOf(k, e));
    for (const p of places) p.marker = L.circleMarker([p.lat, p.lon], { radius: 8, color: p.color, fillOpacity: .9 })
      .bindPopup(`<b>${esc(p.name)}</b>${[p.name === p.kind ? '' : p.kind].concat(p.notes, p.phone).filter(Boolean).map(x => '<br>' + esc(x)).join('')}${webLink(p.web)}${routeButton(p)}`).addTo(camps);
    drawPlaces();
    const zoom = km > 10 ? 10 : km > 5 ? 11 : 12;
    if (list.length && map.getZoom() < zoom) map.setView(c, zoom);
    $('mapInfo').textContent = list.length ? list.length + ' ' + K.many + ' im Umkreis von ' + km + ' km' + (list.length === 500 ? ' (nicht alle)' : '') : K.many + ': nichts im Umkreis von ' + km + ' km gefunden';
  } catch (e) { $('mapInfo').textContent = e.message; }
  $('campBtn').disabled = $('kind').disabled = false;
}
$('campBtn').onclick = $('kind').onchange = () => loadPlaces();
$('gmapsBtn').onclick = () => {
  const c = map.getCenter(), at = c.lat.toFixed(5) + ',' + c.lng.toFixed(5), q = encodeURIComponent(KINDS[$('kind').value].google);
  bridge.openMaps('geo:' + at + '?z=11&q=' + q, 'https://www.google.com/maps/search/' + q + '/@' + at + ',11z');
};
$('map').addEventListener('click', e => {
  const to = e.target.dataset && e.target.dataset.route, url = 'https://www.google.com/maps/dir/?api=1&destination=' + to;
  if (to) bridge.openMaps(url, url);
  if (e.target.dataset && e.target.dataset.web) bridge.openWeb(e.target.dataset.web);
});
let moved = false;
function locateMap(auto) {                              // auto: nicht verschieben, wenn die Karte inzwischen bewegt wurde
  moved = false;
  $('mapInfo').textContent = 'Suche Standort…';
  let age = Infinity;                                   // Alter des vorab gezeigten Standorts
  const put = (p, old) => {
    here = [p.lat, p.lon]; drawMap();
    marker.setTooltipContent(old ? 'Zuletzt hier' : 'Du bist hier');
    if (!$('places').hidden) drawPlaces();
    if (!moved) map.setView(here, auto || old ? 11 : 13);
  };
  const text = t => { if (/Standort|genau/.test($('mapInfo').textContent) || !$('mapInfo').textContent) $('mapInfo').textContent = t; };   // Suchergebnis nicht ueberschreiben
  locate((p, acc) => { put(p, false); text(acc > 100 ? 'Nur auf ca. ' + num(acc) + ' m genau' : ''); },
    why => text(age < Infinity ? 'Standort ' + since(Date.now(), Date.now() - age) + '. ' + why : why),
    (p, acc, a) => {
      if (!roughUse(acc, a) || a > age) return false;
      age = a; put(p, a > 10 * 60000);
      text('Ungefährer Standort' + (a > 60000 ? ' (' + since(Date.now(), Date.now() - a) + ')' : '') + ', suche genauer…');
      return false;
    });
}
$('hereBtn').onclick = () => locateMap(false);
function show(p) {
  if (picking) { picking = null; $('mapInfo').textContent = ''; }
  document.querySelectorAll('main').forEach(x => x.classList.toggle('on', x.id === p));
  if (p === 'mapp') initMap();
  if (p === 'loan') loanForm();
  app.shown(p);
}
// Kacheln der Startseite fuehren in die Bereiche; Knoepfe und Felder darin behalten ihre eigene Funktion
document.querySelectorAll('.tile').forEach(t => {
  t.onclick = e => { if (!e.target.closest('button, input')) { show(t.dataset.go); if (t.dataset.go === 'mapp') locateMap(true); } };
});
app.back = () => {                                      // true = erledigt, false = App verlassen
  if ($('home').classList.contains('on')) return false;
  show(picking ? 'diary' : 'home');
  return true;
};
$('logo').onclick = () => show('home');
$('keep').onclick = () => { state.keep = !state.keep; save(); applyKeep(); };
const applyKeep = () => { $('keep').classList.toggle('on', !!state.keep); bridge.keepOn(!!state.keep); };
$('tags').onchange = e => { state.names[e.target.dataset.mac] = e.target.value.trim(); save(); e.target.blur(); drawTags(); };
// Datum heute = jetzt, sonst Tagesbeginn
const dateValue = id => { const v = $(id).value; return !v || v >= day(new Date()) ? Date.now() : dayStart(v); };
const kmValue = id => { const v = $(id).value; return v !== '' && Number(v) >= 0 ? Number(v) : null; };
function reading(t, km) {
  if (addReading(state, t, km)) return true;
  app.message('Der Tachostand passt nicht zu den anderen Einträgen. Bitte Datum und Kilometer prüfen.');
  return false;
}
$('odoBtn').onclick = () => {
  const km = kmValue('odoIn');
  if (km != null && reading(Date.now(), km)) { $('odoIn').value = ''; save(); drawKm(); }
};
$('setDate').value = day(new Date());
$('setBtn').onclick = () => {
  const name = $('setIn').value.trim(), km = kmValue('setKm'), t = dateValue('setDate');
  if (!name || km == null) { app.message('Bitte Name und Tachostand eintragen'); return; }
  if (!reading(t, km)) return;
  let s = state.sets.find(x => x.name === name);
  if (!s) state.sets.push(s = { id: Date.now(), name });
  state.mounts = state.mounts.filter(m => m.t !== t).concat({ id: s.id, t });
  $('setIn').value = $('setKm').value = ''; $('setDate').value = day(new Date()); save(); drawKm();
};
$('sets').onclick = e => {
  const { mount, del } = e.target.dataset;
  if (mount) { $('setIn').value = state.sets.find(s => s.id === Number(mount)).name; $('setKm').focus(); }
  if (del && confirm('Reifensatz löschen?')) { state.sets = state.sets.filter(s => s.id !== Number(del)); save(); drawKm(); }
};
$('readings').onclick = e => {
  const t = e.target.dataset.rdel;
  if (t && confirm('Diesen Tachostand löschen?')) { state.readings = state.readings.filter(r => r.t !== Number(t)); save(); drawKm(); }
};
function drawHeader() {                                 // Android meldet '85' oder '85+' (laedt)
  const b = bridge.battery(), pct = parseInt(b, 10);
  $('today').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('battery').textContent = b ? 'Akku ' + pct + ' %' + (b.endsWith('+') ? ' (lädt)' : '') : '';
  $('battery').classList.toggle('low', pct <= 20 && !b.endsWith('+'));
}
drawHeader(); setInterval(drawHeader, 30000);
applyKeep(); drawTags();
setInterval(drawTags, 3000);
