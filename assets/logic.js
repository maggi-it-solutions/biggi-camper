// Reine Rechenlogik (auch mit Node testbar)
const bytes = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
function parseRuuvi(hex) {              // Datenformat 5 (RAWv2), ohne Herstellerkennung
  const b = bytes(hex);
  if (b.length < 15 || b[0] !== 5) return null;
  const v = new DataView(b.buffer);
  const t = v.getInt16(1), h = v.getUint16(3), p = v.getUint16(13);
  if (t === -32768) return null;
  const acc = [7, 9, 11].map(i => v.getInt16(i));
  return { acc: acc.includes(-32768) ? null : acc.map(x => x / 1000), temp: t * 0.005, hum: h === 65535 ? null : h * 0.0025, volt: (p >> 5) === 2047 ? null : (p >> 5) / 1000 + 1.6 };
}
function meters(a, b) {
  const k = Math.PI / 180, x = (b.lon - a.lon) * k * Math.cos((a.lat + b.lat) * k / 2), y = (b.lat - a.lat) * k;
  return Math.hypot(x, y) * 6371000;
}
const day = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dayStart = d => new Date(d + 'T00:00').getTime();
const emptyState = () => ({ days: {}, names: {}, sets: [], mounts: [], readings: [], trips: [], tasks: [], home: null });

function migrate(old) {                                 // Daten aus Version 1.x uebernehmen
  const s = Object.assign(emptyState(), old);
  if (s.odo) s.readings.push({ t: dayStart(s.odo.date) + 86399000, km: s.odo.km });
  delete s.odo;
  s.mounts = s.mounts.map(m => m.from == null ? m : { id: m.id, t: m.from === '0000' ? 0 : dayStart(m.from) });
  return s;
}

// --- Strecken. leg = { key: 'lat,lon,lat,lon', km, src: 'est' | 'route' | 'manual' }
const routeKey = (a, b) => [a.lat, a.lon, b.lat, b.lon].map(x => x.toFixed(5)).join(',');
function legFor(old, a, b) {
  if (old && old.src === 'manual' && !old.key) return old;
  if (!a) return null;
  const key = routeKey(a, b);
  return old && old.key === key ? old : { key, km: meters(a, b) / 1000 * 1.3, src: 'est' };
}
function syncLegs(trip) {                               // nach jeder Aenderung an einer Reise aufrufen
  trip.stops.sort((a, b) => a.t - b.t);
  let from = trip.from;
  for (const p of trip.stops) {
    if (p.lat == null) { if (!p.leg || p.leg.src !== 'manual') p.leg = null; continue; }
    p.leg = legFor(p.leg, from, p);
    from = p;
  }
  const last = trip.stops[trip.stops.length - 1];
  if (trip.done && last) trip.doneT = Math.max(trip.doneT || 0, last.t + 1);
  trip.homeLeg = trip.done && trip.from && from !== trip.from ? legFor(trip.homeLeg, from, trip.from) : null;
}
const setManual = (p, km) => { p.leg = { key: p.leg ? p.leg.key : '', km, src: 'manual' }; };
const tripLegs = t => t.stops.map(p => ({ t: p.t, leg: p.leg })).concat({ t: t.doneT, leg: t.homeLeg }).filter(x => x.leg);
const tripKm = t => tripLegs(t).reduce((a, x) => a + x.leg.km, 0);
const pending = s => [].concat(...s.trips.map(tripLegs)).map(x => x.leg).filter(l => l.src === 'est');
const legs = s => Object.entries(s.days).map(([d, km]) => ({ t: dayStart(d) + 43200000, km }))
  .concat(...s.trips.map(t => tripLegs(t).map(x => ({ t: x.t, km: x.leg.km }))));
const kmBetween = (s, a, b) => legs(s).reduce((sum, l) => l.t > a && l.t <= b ? sum + l.km : sum, 0);
const sumKm = (s, prefix) => legs(s).reduce((a, l) => day(new Date(l.t)).startsWith(prefix) ? a + l.km : a, 0);
const monthsOf = s => [...new Set(legs(s).map(l => day(new Date(l.t)).slice(0, 7)))].sort().reverse();

// --- Tacho: ein eingetragener Stand gilt, dazwischen zaehlen die Strecken
function odoAt(s, t) {
  const before = s.readings.filter(r => r.t <= t).pop();
  if (before) return before.km + kmBetween(s, before.t, t);
  const next = s.readings[0];
  return next ? next.km - kmBetween(s, t, next.t) : kmBetween(s, -Infinity, t);
}
function addReading(s, t, km) {                         // false, wenn der Stand nicht zu den Nachbarn passt
  const others = s.readings.filter(r => r.t !== t);
  if (others.some(r => r.t < t ? r.km > km : r.km < km)) return false;
  s.readings = others.concat({ t, km }).sort((a, b) => a.t - b.t);
  return true;
}
const odometer = s => s.readings.length ? odoAt(s, Infinity) : null;
const mountsByTime = s => s.mounts.slice().sort((a, b) => a.t - b.t);
const mountedOn = (s, t) => { const m = mountsByTime(s).filter(x => x.t <= t).pop(); return m ? m.id : null; };
const setKm = (s, id) => mountsByTime(s).reduce((sum, m, i, all) =>
  m.id === id ? sum + Math.max(0, odoAt(s, i + 1 < all.length ? all[i + 1].t : Infinity) - odoAt(s, m.t)) : sum, 0);

function rating(p) {                                    // Durchschnitt der vergebenen Sterne
  const v = Object.values(p.stars || {}).filter(Boolean);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// --- Wetter (Open-Meteo, Wettercodes nach WMO)
const weatherText = c => { const m = [[0, 'klar'], [1, 'überwiegend klar'], [2, 'leicht bewölkt'], [3, 'bedeckt'], [48, 'Nebel'], [57, 'Nieselregen'], [65, 'Regen'], [67, 'gefrierender Regen'], [77, 'Schnee'], [82, 'Regenschauer'], [86, 'Schneeschauer'], [99, 'Gewitter']].find(x => c <= x[0]); return m ? m[1] : ''; };
function weatherHints(w, now) {                         // now in Sekunden; nur Markise und Fenster
  const next = w.hourly.filter(h => h.t + 3600 > now && h.t < now + 12 * 3600);
  const when = h => h.t <= now ? 'jetzt' : 'ab ' + new Date((h.t + w.offset) * 1000).getUTCHours() + ' Uhr';
  const storm = next.find(h => h.code >= 95), wind = next.find(h => h.gust >= 50), rain = next.find(h => h.prob >= 50 && h.rain >= 0.2);
  const out = [];
  if (storm && !(wind && wind.t < storm.t)) out.push('Markise einholen: Gewitter ' + when(storm));
  else if (wind) out.push('Markise einholen: Böen bis ' + Math.round(Math.max(...next.map(h => h.gust))) + ' km/h ' + when(wind));
  if (storm && !(rain && rain.t < storm.t)) out.push('Fenster schließen: Gewitter ' + when(storm));
  else if (rain) out.push('Fenster schließen: Regen ' + when(rain));
  return out;
}

// --- Wasserwaage. In Ruhe zeigt der Beschleunigungsmesser nach oben. up, front, left sind Richtungen aus Sicht des RuuviTags.
const WHEELBASE = 300, TRACK = 163;                     // VW T5 mit kurzem Radstand, in cm
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => { const n = Math.sqrt(dot(v, v)); return v.map(x => x / n); };
const across = (v, ...axes) => axes.reduce((r, a) => { const d = dot(r, a); return r.map((x, i) => x - d * a[i]); }, unit(v));
function levelSetup(up, front, left) {                  // null, wenn zu wenig oder in dieselbe Richtung gekippt wurde
  const u = unit(up), f = front && across(front, u), l = left && f && across(left, u, unit(f));
  if ([f, l].some(x => x && dot(x, x) < 0.0064)) return null;
  return { up: u, front: f && unit(f), left: l && unit(l) };
}
function levelZero(cal, acc) {                          // neuer Nullpunkt, Richtungen bleiben
  const up = unit(acc), front = unit(across(cal.front, up));
  return { up, front, left: unit(across(cal.left, up, front)) };
}
function levelNow(cal, acc) {                           // Grad, positiv = vorne bzw. links hoeher; wheels = cm zum Unterlegen
  const g = unit(acc), sf = dot(g, cal.front), sl = dot(g, cal.left), deg = x => Math.asin(Math.max(-1, Math.min(1, x))) * 180 / Math.PI;
  const front = deg(sf), left = deg(sl), f = Math.abs(front) < 0.5 ? 0 : sf * WHEELBASE / 2, l = Math.abs(left) < 0.5 ? 0 : sl * TRACK / 2;
  const h = { vl: f + l, vr: f - l, hl: l - f, hr: -f - l }, top = Math.max(...Object.values(h)), wheels = {};
  for (const k in h) wheels[k] = top - h[k];
  return { front, left, wheels, side: Math.abs(2 * l), length: Math.abs(2 * f), ok: !f && !l };
}
const levelText = n => {
  const parts = [n.side && (n.left < 0 ? 'links ' : 'rechts ') + Math.round(n.side) + '\u00a0cm', n.length && (n.front < 0 ? 'vorne ' : 'hinten ') + Math.round(n.length) + '\u00a0cm'].filter(Boolean).join(', ');
  return n.ok ? 'Steht gerade' : parts[0].toUpperCase() + parts.slice(1) + ' anheben';
};

// --- Victron SmartShunt (Instant Readout): AES-128-CTR, Zaehler little endian, Nutzdaten passen in einen Block
async function parseShunt(hex, key, subtle) {           // null bei falschem Schluessel oder unplausiblen Werten
  const b = bytes(hex), k = bytes(key);
  if (b.length < 23 || b[0] !== 0x10 || b[4] !== 2 || b[7] !== k[0]) return null;
  const counter = new Uint8Array(16);
  counter[0] = b[5]; counter[1] = b[6];
  const aes = await subtle.importKey('raw', k, 'AES-CTR', false, ['decrypt']);
  return shuntValues(new Uint8Array(await subtle.decrypt({ name: 'AES-CTR', counter, length: 64 }, aes, b.slice(8, 23))));
}
function shuntValues(d) {
  const v = new DataView(d.buffer, d.byteOffset), u = i => v.getUint16(i, true), volt = v.getInt16(2, true);
  const mix = d[8] | d[9] << 8 | d[10] << 16, cur = mix >> 2, last = v.getUint32(11, true), used = last & 0xfffff, soc = last >>> 20 & 0x3ff;
  if (volt === 0x7fff || volt < 500 || volt > 7000 || soc > 1000 && soc !== 0x3ff) return null;
  const starter = (mix & 3) === 0 && u(6) !== 0x7fff ? v.getInt16(6, true) / 100 : null;
  return {
    mins: u(0) === 0xffff ? null : u(0), volt: volt / 100, alarm: u(4),
    starter: starter > 3 ? starter : null,              // Kabel nicht angeschlossen
    amps: cur === 0x3fffff ? null : (cur & 0x200000 ? cur - 0x400000 : cur) / 1000,
    used: used === 0xfffff ? null : used / 10, soc: soc === 0x3ff ? null : soc / 10
  };
}
const duration = m => m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' Tage';

// --- Diagramm
function niceScale(min, max, count) {                   // runde Achse mit etwa count Schritten
  if (max - min < 2) { const m = (min + max) / 2; min = m - 1; max = m + 1; }
  const raw = (max - min) / count, p = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map(x => x * p).find(x => x >= raw);
  const lo = Math.floor(min / step + 1e-9), hi = Math.ceil(max / step - 1e-9), ticks = [];
  for (let i = lo; i <= hi; i++) ticks.push(Math.round(i * step * 100) / 100);
  return { min: ticks[0], max: ticks[ticks.length - 1], step, ticks };
}
function splitGaps(rows, gap) {                         // Luecken ohne Messung nicht verbinden
  const out = [];
  rows.forEach((r, i) => { if (!i || r.t - rows[i - 1].t > gap) out.push([]); out[out.length - 1].push(r); });
  return out;
}
function timeTicks(from, to, max) {                     // Ortszeit: volle Stunden, Tage oder Monate
  const two = n => String(n).padStart(2, '0'), out = [], span = to - from, h = 3600000;
  const steps = [[2 * h, 'h', 2], [4 * h, 'h', 4], [6 * h, 'h', 6], [24 * h, 'd', 1], [48 * h, 'd', 2], [120 * h, 'd', 5], [240 * h, 'd', 10], [730 * h, 'm', 1], [1460 * h, 'm', 2], [2190 * h, 'm', 3], [4380 * h, 'm', 6], [8760 * h, 'm', 12]];
  const [, unit, n] = steps.find(s => span / s[0] <= max) || steps[steps.length - 1];
  const d = new Date(from);
  d.setMinutes(0, 0, 0); if (unit !== 'h') d.setHours(0); if (unit === 'm') d.setDate(1);
  if (unit === 'h') d.setHours(Math.ceil(d.getHours() / n) * n); if (unit === 'm') d.setMonth(Math.ceil(d.getMonth() / n) * n);
  while (d <= to) {
    if (d >= from) out.push({ t: d.getTime(), text: unit === 'h' ? two(d.getHours()) + ':00' : unit === 'd' ? two(d.getDate()) + '.' + two(d.getMonth() + 1) + '.' : two(d.getMonth() + 1) + '/' + d.getFullYear() });
    if (unit === 'h') d.setHours(d.getHours() + n); else if (unit === 'd') d.setDate(d.getDate() + n); else d.setMonth(d.getMonth() + n);
  }
  return out;
}

// Reicht ein ungenauer oder aelterer Standort? 'now' = sofort nehmen, 'old' = nur, wenn nichts Besseres kommt
const roughUse = (acc, age) => acc <= 5000 && age < 30 * 60000 ? 'now' : acc <= 20000 && age < 24 * 3600000 ? 'old' : '';

// --- Sensorstatus. level: good, warn, bad, off
const since = (now, t) => { const m = Math.max(0, Math.round((now - t) / 60000)); return m < 1 ? 'gerade eben' : 'vor ' + (m < 120 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' Tagen'); };
function sensorStatus(now, on, list, shunt, fix, backup) {
  const MIN = 60000, chip = (name, text, level) => ({ name, text, level });
  const block = on.bt === false ? 'Bluetooth aus' : on.perm === false ? 'Standortfreigabe fehlt' : on.loc === false ? 'Standort am Tablet aus' : '';   // ohne Standort liefert Android kein Bluetooth
  const age = (t, good) => now - t < good ? 'good' : now - t < 24 * 60 * MIN ? 'warn' : 'bad';
  const lost = list.filter(x => now - x.t >= 20 * MIN).sort((a, b) => a.t - b.t)[0], newest = Math.max(...list.map(x => x.t));
  const ruuvi = block ? chip('RuuviTags', block, 'bad') : !list.length ? chip('RuuviTags', 'noch keiner', 'off')
    : lost ? chip('RuuviTags', lost.name + ' ' + since(now, lost.t), age(lost.t, 0)) : chip('RuuviTags', (list.length > 1 ? list.length + ' da, ' : '') + since(now, newest), 'good');
  const victron = !shunt.key ? chip('Victron', 'nicht eingerichtet', 'off') : block ? chip('Victron', block, 'bad') : !shunt.t ? chip('Victron', 'kein Signal', 'bad') : chip('Victron', since(now, shunt.t), age(shunt.t, 5 * MIN));
  const net = fix && fix.src !== 'gps';
  const gps = on.perm === false ? chip('GPS', 'Freigabe fehlt', 'bad') : on.gps === false ? chip('GPS', 'ausgeschaltet', 'bad') : !fix ? chip('GPS', 'noch kein Standort', 'off')
    : chip('GPS', since(now, fix.t) + (net ? ' über WLAN' : ''), net ? 'off' : age(fix.t, 120 * MIN));
  const save = !backup.folder ? chip('Sicherung', 'nicht eingerichtet', 'off') : backup.error ? chip('Sicherung', 'fehlgeschlagen', 'bad') : !backup.at ? chip('Sicherung', 'läuft', 'off')
    : chip('Sicherung', since(now, backup.at), now - backup.at < 48 * 60 * MIN ? 'good' : 'warn');
  return [ruuvi, victron, gps, save];
}

// --- Termine. task = { name, date: 'JJJJ-MM-TT' | '', km, months, every } mit Wiederholung in Monaten und km
function addMonths(d, n) {                              // 31.01. + 1 Monat = 28.02.
  const [y, m, t] = d.split('-').map(Number), last = new Date(y, m + n, 0).getDate();
  return day(new Date(y, m - 1 + n, Math.min(t, last)));
}
function taskState(t, today, odo) {                     // level: bad = faellig, warn = bald, ok
  const parts = [], group = n => String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+$)/g, '.');
  if (t.date) {
    const n = Math.round((dayStart(t.date) - dayStart(today)) / 86400000);
    parts.push({ rank: n / 30, text: n < 0 ? 'seit ' + -n + (n === -1 ? ' Tag' : ' Tagen') + ' fällig' : n === 0 ? 'heute fällig' : n <= 60 ? 'in ' + n + (n === 1 ? ' Tag' : ' Tagen') : 'am ' + t.date.split('-').reverse().join('.'), due: n <= 0 });
  }
  if (t.km != null) {
    const n = odo == null ? null : t.km - odo;
    parts.push(n == null ? { rank: 99, text: 'bei ' + group(t.km) + ' km (Tachostand fehlt)', due: false }
      : { rank: n / 1000, text: n <= -1 ? 'seit ' + group(n) + ' km fällig' : n < 1 ? 'jetzt fällig' : n <= 3000 ? 'in ' + group(n) + ' km' : 'bei ' + group(t.km) + ' km', due: n < 1 });
  }
  parts.sort((a, b) => a.rank - b.rank);
  const p = parts[0], level = p.due ? 'bad' : p.rank <= 1 ? 'warn' : 'ok';
  return { level, rank: p.rank, text: level === 'ok' ? parts.map(x => x.text).join(' oder ') : p.text };
}
function taskNext(t, today, odo) {                      // naechster Termin; null ohne Wiederholung, false wenn der Tachostand fehlt
  if (!t.months && !t.every) return null;
  if (!t.months && odo == null) return false;
  return Object.assign({}, t, { date: t.months ? addMonths(today, t.months) : '', km: t.every && odo != null ? Math.round(odo + t.every) : null });
}

// --- Orte aus OpenStreetMap: Abfrage, Umkreis in km, Suchwort fuer Google Maps
const KINDS = {
  camp: { label: 'Camping- und Stellplätze', many: 'Plätze', km: 25, google: 'Campingplatz', q: ['[tourism=camp_site]', '[tourism=caravan_site]'] },
  dump: { label: 'Entsorgung', many: 'Entsorgungen', km: 25, google: 'Entsorgungsstation Wohnmobil', color: '#a0522d', q: ['[amenity=sanitary_dump_station]', '[sanitary_dump_station~"^(yes|public|customers)$"]'] },
  water: { label: 'Trinkwasser', many: 'Wasserstellen', km: 25, google: 'Trinkwasser', color: '#0b8fa3', q: ['[amenity=drinking_water]', '[amenity=water_point]', '[man_made=water_tap][drinking_water=yes]'] },
  fuel: { label: 'Tankstellen', many: 'Tankstellen', km: 10, google: 'Tankstelle', color: '#c0392b', q: ['[amenity=fuel]'] },
  gas: { label: 'Gasflaschen', many: 'Gashändler', km: 25, google: 'Gasflaschen', color: '#b8860b', q: ['[shop=gas]', '["fuel:propane"~"."]'] },
  shop: { label: 'Supermärkte', many: 'Supermärkte', km: 5, google: 'Supermarkt', color: '#34568b', q: ['[shop=supermarket]'] }
};
function webUrl(w) {                                    // Kartendaten kann jeder aendern: nur echte Webadressen, sonst ''
  let s = String(w || '').split(/;\s*(?=https?:|www\.)/i)[0].trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && /^[^.]+(\.[^.]+)+$/.test(u.hostname) ? u.href : ''; } catch (e) { return ''; }
}
const kindQuery = (k, lat, lon, km = KINDS[k].km) => `[out:json][timeout:25];(${KINDS[k].q.map(f => `nwr${f}["access"!~"^(private|no)$"](around:${km * 1000},${lat.toFixed(4)},${lon.toFixed(4)});`).join('')});out center 500;`;
function placeOf(k, e) {                                // OSM-Objekt -> Ort; Eigenschaften nur, wenn eingetragen
  const p = e.center || e, t = e.tags || {}, camp = t.tourism === 'camp_site', site = camp || t.tourism === 'caravan_site';
  const kind = k === 'camp' ? (camp ? 'Campingplatz' : 'Stellplatz') : k === 'dump' ? (site ? 'Entsorgung am ' + (camp ? 'Campingplatz' : 'Stellplatz') : 'Entsorgungsstation')
    : k === 'water' ? (t.amenity === 'water_point' ? 'Wasser zum Tanken' : 'Trinkwasser') : k === 'gas' ? 'Gasflaschen' : k === 'fuel' ? 'Tankstelle' : 'Supermarkt';
  const notes = [k !== 'camp' && t.access === 'customers' || k === 'dump' && t.sanitary_dump_station === 'customers' ? 'nur für Gäste' : '', site ? '' : t.fee === 'yes' ? 'kostet Geld' : t.fee === 'no' ? 'kostenlos' : '',
    k === 'fuel' && t['fuel:lpg'] === 'yes' ? 'mit Autogas' : '', t.opening_hours === '24/7' ? 'immer geöffnet' : t.opening_hours || ''].filter(Boolean);
  return { lat: p.lat, lon: p.lon, kind, name: t.name || t.brand || t.operator || kind, notes, phone: t.phone || t['contact:phone'] || '', web: webUrl(t.website || t['contact:website'] || t.url), color: KINDS[k].color || (camp ? '#2a8a4a' : '#8a4ab0') };
}
// --- Wohin am Wochenende? Entfernungen in Strassen-km, geschaetzt als Luftlinie mal 1,3
const ROAD = 1.3, NEAR = 10;                            // NEAR: Plaetze im Umkreis von 10 km um das Ziel
function weekendDays(today, n) {                        // Samstag und Sonntag; am Sonntag schon das naechste Wochenende
  const d = new Date(today + 'T12:00'), w = d.getDay();
  d.setDate(d.getDate() + (w ? 6 - w : 6) + 7 * n);
  const sat = day(d); d.setDate(d.getDate() + 1);
  return [sat, day(d)];
}
function weekendQuery(p, km) {
  const r = Math.round(km / ROAD * 1000), at = `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
  return `[out:json][timeout:25];node[place~"^(town|city)$"](around:${r},${at});out;nwr[tourism~"^(camp_site|caravan_site)$"]["access"!~"^(private|no)$"](around:${r + NEAR * 1000},${at});out ids center;`;
}
function weekendSpots(elements, from, km, own) {        // hoechstens 48 gut verteilte Orte mit mindestens 3 Plaetzen im Umkreis
  const max = km / ROAD * 1000, gap = max / 4.5, camps = [], towns = [];
  for (const e of elements) {
    const p = e.center || e;
    if (e.tags && e.tags.place) towns.push({ lat: p.lat, lon: p.lon, name: e.tags['name:de'] || e.tags.name }); else if (p.lat != null) camps.push(p);
  }
  const count = p => {
    p.count = camps.filter(c => Math.abs(c.lat - p.lat) < 0.1 && meters(c, p) <= NEAR * 1000).length;
    p.air = meters(from, p) / 1000; p.km = p.air * ROAD;
    return p;
  };
  const fits = p => p.name && p.air >= 15 && p.air * 1000 <= max, out = [];
  const add = (list, limit, space) => { for (const p of list) if (out.length < limit && out.every(o => meters(o, p) >= space)) out.push(p); };
  add(own.map(count).filter(fits).sort((a, b) => b.own - a.own), 10, 5000);
  add(towns.map(count).filter(p => fits(p) && p.count >= 3).sort((a, b) => b.count - a.count), 48, gap);
  return out;
}
const weekendWeather = d => d.time.map((t, i) => ({ code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_sum[i], prob: d.precipitation_probability_max[i],
  sun: (d.sunshine_duration[i] || 0) / 3600, light: (d.daylight_duration[i] || 43200) / 3600, gust: d.wind_gusts_10m_max[i] })).filter(x => x.max != null);
function dayText(d) {
  const s = d.sun / d.light;
  return d.code >= 95 ? 'Gewitter' : d.rain >= 1 && (d.prob == null || d.prob >= 40) ? (d.code >= 71 && d.code <= 77 || d.code === 85 || d.code === 86 ? (s >= 0.4 ? 'Sonne und Schneeschauer' : 'Schnee') : s >= 0.4 ? 'Sonne und Schauer' : 'Regen')
    : s >= 0.65 ? 'sonnig' : s >= 0.3 ? 'teils sonnig' : 'bedeckt';
}
function dayScore(d) {                                  // 0 bis 100: Sonne 45, Temperatur 30, trocken 25; Abzug fuer Boeen, Gewitter, Frost
  const part = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  const temp = d.max > 28 ? 1 - part(d.max, 28, 38) : part(d.max, 4, 22), wet = Math.max(part(d.rain, 0.2, 6), part(d.prob || 0, 30, 100) * 0.7);
  return Math.max(0, 45 * part(d.sun / d.light, 0, 0.8) + 30 * temp + 25 * (1 - wet) - 20 * part(d.gust, 45, 80) - (d.code >= 95 ? 15 : 0) - 10 * part(-d.min, 0, 8));
}
function bestSpots(spots, km) {                         // drei Ziele in verschiedenen Gegenden
  const out = [], ok = spots.filter(p => p.days.length === 2);
  for (const p of ok) {
    const s = p.days.map(dayScore);
    p.score = (s[0] + s[1]) / 2 * 0.8 + Math.min(...s) * 0.2;
    p.rank = p.score + (p.own ? 4 : 0) - 5 * p.km / km;   // eigene gute Plaetze vor, bei Gleichstand das naehere Ziel
  }
  for (const p of ok.sort((a, b) => b.rank - a.rank)) if (out.length < 3 && out.every(o => meters(o, p) > km / ROAD * 1000 / 3)) out.push(p);
  return out;
}

// --- Abbezahlen: zinsfreies Darlehen mit fester Monatsrate. loan = { sum, rate, first } mit Betraegen in Cent
function parseEuro(text) {                              // '12.000', '12000', '150,50', '150.50 €' in Cent, sonst null
  let v = String(text).replace(/[\s€]/g, '');
  if (v.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0 ? Math.round(Number(v) * 100) : null;
}
function loanState(l, today) {                          // jede Rate gilt an ihrem Tag als bezahlt
  const count = Math.ceil(l.sum / l.rate), rateAt = i => i < count - 1 ? l.rate : l.sum - (count - 1) * l.rate;
  let n = 0;
  while (n < count && addMonths(l.first, n) <= today) n++;
  const paid = n === count ? l.sum : n * l.rate;
  return { count, n, paid, left: l.sum - paid, part: paid / l.sum, end: addMonths(l.first, count - 1), last: rateAt(count - 1), next: n < count ? { date: addMonths(l.first, n), sum: rateAt(n) } : null };
}
if (typeof module !== 'undefined') module.exports = { parseEuro, loanState, roughUse, NEAR, weekendDays, weekendQuery, weekendSpots, weekendWeather, dayText, dayScore, bestSpots, addMonths, taskState, taskNext, KINDS, webUrl, kindQuery, placeOf, niceScale, splitGaps, timeTicks, sensorStatus, levelSetup, levelZero, levelNow, levelText, parseShunt, shuntValues, duration, parseRuuvi, meters, day, emptyState, migrate, syncLegs, setManual, tripKm, pending, sumKm, monthsOf, odometer, addReading, setKm, mountedOn, rating, weatherText, weatherHints };
