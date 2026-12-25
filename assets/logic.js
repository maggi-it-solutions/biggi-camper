// Reine Rechenlogik (auch mit Node testbar)
const bytes = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
function parseRuuvi(hex) {              // Datenformat 5 (RAWv2), ohne Herstellerkennung
  const b = bytes(hex);
  if (b.length < 15 || b[0] !== 5) return null;
  const v = new DataView(b.buffer);
  const t = v.getInt16(1), h = v.getUint16(3), p = v.getUint16(13);
  if (t === -32768) return null;
  return { temp: t * 0.005, hum: h === 65535 ? null : h * 0.0025, volt: (p >> 5) === 2047 ? null : (p >> 5) / 1000 + 1.6 };
}
function meters(a, b) {
  const k = Math.PI / 180, x = (b.lon - a.lon) * k * Math.cos((a.lat + b.lat) * k / 2), y = (b.lat - a.lat) * k;
  return Math.hypot(x, y) * 6371000;
}
const day = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dayStart = d => new Date(d + 'T00:00').getTime();
const emptyState = () => ({ days: {}, names: {}, sets: [], mounts: [], readings: [], trips: [], home: null });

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
if (typeof module !== 'undefined') module.exports = { parseRuuvi, meters, day, emptyState, migrate, syncLegs, setManual, tripKm, pending, sumKm, monthsOf, odometer, addReading, setKm, mountedOn, rating, weatherText, weatherHints };
