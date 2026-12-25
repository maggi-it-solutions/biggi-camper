const $ = id => document.getElementById(id);
const bridge = window.Android || { sync() {}, keepOn() {} };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const save = () => { try { localStorage.setItem('state', JSON.stringify(state)); localStorage.setItem('tags', JSON.stringify(tags)); } catch (e) {} };
const state = Object.assign(emptyState(), load('state', {}));
const tags = load('tags', {});
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = (n, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
let syncing = false, lastTry = 0, map, marker, line, camps, here = null;

function spark(hist) {
  if (hist.length < 2) return '<div class="sub">Verlauf entsteht, solange die App läuft</div>';
  const t0 = hist[0][0], tw = hist[hist.length - 1][0] - t0 || 1;
  const v = hist.map(h => h[1]), min = Math.min(...v), span = Math.max(...v) - min || 1;
  const pts = hist.map(h => ((h[0] - t0) / tw * 300).toFixed(1) + ',' + (55 - (h[1] - min) / span * 50).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 300 60" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#f2a93b" stroke-width="2"/></svg>
    <div class="sub">48 h: ${num(min, 1)} bis ${num(Math.max(...v), 1)} °C</div>`;
}
function drawTags() {
  if (document.activeElement && document.activeElement.dataset.mac) return;   // Name wird getippt
  const list = Object.keys(tags).sort();
  $('tags').innerHTML = list.map((mac, i) => {
    const t = tags[mac], name = state.names[mac] || (i === 0 ? 'Innen' : i === 1 ? 'Kühlschrank' : 'Sensor ' + (i + 1));
    const age = Math.round((Date.now() - t.seen) / 60000);
    return `<div class="card"><h2><input data-mac="${mac}" value="${esc(name)}"></h2>
      <div class="big">${num(t.temp, 1)} °C</div>
      <div class="sub">${t.hum == null ? '' : num(t.hum) + ' % Feuchte · '}${t.volt == null ? '' : 'Batterie ' + num(t.volt, 2) + ' V · '}${age < 2 ? 'aktuell' : 'vor ' + (age < 120 ? age + ' min' : Math.round(age / 60) + ' h')}</div>
      ${spark(t.hist)}</div>`;
  }).join('') || '<div class="card">Noch kein RuuviTag empfangen. Bluetooth und Standort einschalten.</div>';
}
function drawKm() {
  const now = new Date(), month = day(now).slice(0, 7), year = month.slice(0, 4);
  $('monthName').textContent = now.toLocaleString('de-DE', { month: 'long' });
  $('kmMonth').textContent = num(sumKm(state, month)) + ' km';
  $('kmYear').textContent = year + ': ' + num(sumKm(state, year)) + ' km';
  $('lastSync').textContent = state.last ? 'Letzter Punkt: ' + new Date(state.last.t * 1000).toLocaleString('de-DE') : 'Noch keine Fahrten';
  const months = [...new Set(Object.keys(state.days).map(d => d.slice(0, 7)))].sort().reverse().slice(0, 18);
  const max = Math.max(1, ...months.map(m => sumKm(state, m)));
  $('months').innerHTML = months.map(m => `<div class="bar"><span>${m.slice(5)}/${m.slice(0, 4)}</span><i style="width:${sumKm(state, m) / max * 55}%"></i>${num(sumKm(state, m))} km</div>`).join('') || '<div class="sub">Noch keine Daten</div>';
  const o = odometer(state);
  $('odo').textContent = o == null ? '–' : num(o) + ' km';
  const active = mountedOn(state, day(now));
  $('sets').innerHTML = state.sets.map(s => `<div class="row"><span style="margin-right:auto">${esc(s.name)}: <b>${num(setKm(state, s.id))} km</b></span>
    ${s.id === active ? '<span class="sub">montiert</span>' : `<button data-mount="${s.id}">Montieren</button>`}
    <button data-del="${s.id}">Löschen</button></div>`).join('');
}
const app = {
  ruuvi(mac, hex) {
    const d = parseRuuvi(hex);
    if (!d) return;
    const t = tags[mac] || (tags[mac] = { hist: [] }), now = Date.now();
    Object.assign(t, d, { seen: now });
    if (!t.hist.length || now - t.hist[t.hist.length - 1][0] > 300000) {
      t.hist.push([now, d.temp]);
      t.hist = t.hist.filter(h => now - h[0] < 48 * 3600000);
      save();
    }
  },
  loggerSeen() {
    if (!syncing && Date.now() - lastTry > 300000) app.sync();
  },
  sync() {
    if (syncing) return;
    syncing = true; lastTry = Date.now();
    bridge.sync(String(state.last ? state.last.t : 0));
  },
  points(hex) { addPoints(state, parsePoints(hex)); },
  syncDone(ok) {
    syncing = false; save(); drawKm(); drawMap();
    if (ok) app.status('Abgerufen um ' + new Date().toLocaleTimeString('de-DE').slice(0, 5));
  },
  status(text) { $('status').textContent = text; }
};
function drawMap() {
  if (!map) return;
  const p = here || (state.last && [state.last.lat, state.last.lon]);
  line.setLatLngs(state.trip);
  if (p) { marker.setLatLng(p).addTo(map); map.setView(p, Math.max(map.getZoom(), 12)); }
}
function initMap() {
  if (map) { map.invalidateSize(); return; }
  map = L.map('map').setView([50.1, 8.3], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap-Mitwirkende' }).addTo(map);
  line = L.polyline([], { color: '#e0672f', weight: 4 }).addTo(map);
  marker = L.circleMarker([0, 0], { radius: 9, color: '#1661c9', fillOpacity: 1 });
  camps = L.layerGroup().addTo(map);
  drawMap();
}
$('campBtn').onclick = async () => {
  const c = map.getCenter(), at = `(around:25000,${c.lat.toFixed(4)},${c.lng.toFixed(4)})`;
  $('mapInfo').textContent = 'Lade…';
  try {
    const q = `[out:json][timeout:25];(nwr[tourism=camp_site]${at};nwr[tourism=caravan_site]${at};);out center 200;`;
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
    if (!r.ok) throw new Error(r.status);
    const list = (await r.json()).elements;
    camps.clearLayers();
    for (const e of list) {
      const p = e.center || e, t = e.tags || {};
      L.circleMarker([p.lat, p.lon], { radius: 8, color: t.tourism === 'camp_site' ? '#2a8a4a' : '#8a4ab0', fillOpacity: .9 })
        .bindPopup(`<b>${esc(t.name || (t.tourism === 'camp_site' ? 'Campingplatz' : 'Stellplatz'))}</b>${t.phone ? '<br>' + esc(t.phone) : ''}${t.website ? '<br>' + esc(t.website) : ''}`).addTo(camps);
    }
    $('mapInfo').textContent = list.length + ' Plätze um die Kartenmitte';
  } catch (e) { $('mapInfo').textContent = 'Laden fehlgeschlagen (Internet?)'; }
};
$('hereBtn').onclick = () => {
  $('mapInfo').textContent = 'Suche Standort…';
  navigator.geolocation.getCurrentPosition(
    p => { here = [p.coords.latitude, p.coords.longitude]; $('mapInfo').textContent = ''; drawMap(); },
    () => { $('mapInfo').textContent = 'Kein Standort'; }, { enableHighAccuracy: true, timeout: 60000 });
};
document.querySelector('nav').onclick = e => {
  const p = e.target.dataset.p;
  if (!p) return;
  document.querySelectorAll('nav button, main').forEach(x => x.classList.toggle('on', x.dataset.p === p || x.id === p));
  if (p === 'mapp') initMap();
};
$('syncBtn').onclick = () => { lastTry = 0; app.sync(); };
$('keep').onclick = () => { state.keep = !state.keep; save(); applyKeep(); };
const applyKeep = () => { $('keep').classList.toggle('on', !!state.keep); bridge.keepOn(!!state.keep); };
$('tags').onchange = e => { state.names[e.target.dataset.mac] = e.target.value.trim(); save(); e.target.blur(); drawTags(); };
$('odoBtn').onclick = () => {
  const km = Number($('odoIn').value);
  if (km > 0) { state.odo = { km, date: day(new Date()) }; $('odoIn').value = ''; save(); drawKm(); }
};
$('setBtn').onclick = () => {
  const name = $('setIn').value.trim();
  if (!name) return;
  const id = Date.now();
  state.sets.push({ id, name });
  if (!state.mounts.length) state.mounts.push({ id, from: '0000' });    // erster Satz gilt als montiert
  $('setIn').value = ''; save(); drawKm();
};
$('sets').onclick = e => {
  const { mount, del } = e.target.dataset;
  if (mount) state.mounts.push({ id: Number(mount), from: day(new Date()) });
  if (del && confirm('Reifensatz löschen?')) {
    state.sets = state.sets.filter(s => s.id !== Number(del));
    state.mounts = state.mounts.filter(m => m.id !== Number(del));
  }
  if (mount || del) { save(); drawKm(); }
};
applyKeep(); drawTags(); drawKm();
setInterval(drawTags, 3000);
