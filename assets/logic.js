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
function parsePoints(hex) {
  const b = bytes(hex), v = new DataView(b.buffer), out = [];
  for (let i = 0; i + 12 <= b.length; i += 12)
    out.push({ t: v.getUint32(i, true), lat: v.getInt32(i + 4, true) / 1e6, lon: v.getInt32(i + 8, true) / 1e6 });
  return out;
}
function meters(a, b) {
  const k = Math.PI / 180, x = (b.lon - a.lon) * k * Math.cos((a.lat + b.lat) * k / 2), y = (b.lat - a.lat) * k;
  return Math.hypot(x, y) * 6371000;
}
const day = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const emptyState = () => ({ days: {}, last: null, trip: [], sets: [], mounts: [], odo: null, names: {} });
function addPoints(s, pts) {
  for (const p of pts) {
    if (s.last && p.t <= s.last.t) continue;
    if (s.last) {
      const dt = p.t - s.last.t, d = meters(s.last, p);
      if (dt > 600) s.trip = [];                       // neue Fahrt
      else if (d / dt <= 50) {                         // Ausreisser ueber 180 km/h verwerfen
        const k = day(new Date(p.t * 1000));
        s.days[k] = (s.days[k] || 0) + d / 1000;
      }
    }
    s.last = p;
    s.trip.push([p.lat, p.lon]);
    if (s.trip.length > 3000) s.trip.shift();
  }
  return s;
}
const sumKm = (s, prefix) => Object.entries(s.days).reduce((a, [d, km]) => d.startsWith(prefix) ? a + km : a, 0);
function mountedOn(s, d) {                              // welcher Reifensatz an Tag d
  let id = null;
  for (const m of s.mounts) if (m.from <= d) id = m.id;
  return id;
}
const setKm = (s, id) => Object.entries(s.days).reduce((a, [d, km]) => mountedOn(s, d) === id ? a + km : a, 0);
const odometer = s => s.odo && s.odo.km + Object.entries(s.days).reduce((a, [d, km]) => d > s.odo.date ? a + km : a, 0);
if (typeof module !== 'undefined') module.exports = { parseRuuvi, parsePoints, meters, addPoints, sumKm, setKm, mountedOn, odometer, emptyState, day };
