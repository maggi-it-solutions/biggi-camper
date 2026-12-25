const assert = require('assert'), L = require('../assets/logic.js');
// Testvektor aus der Ruuvi-Spezifikation (Datenformat 5)
const r = L.parseRuuvi('0512FC5394C37C0004FFFC040CAC364200CDCBB8334C884F');
assert(Math.abs(r.temp - 24.3) < 1e-9 && Math.abs(r.hum - 53.49) < 1e-9 && Math.abs(r.volt - 2.977) < 1e-9);
assert.strictEqual(L.parseRuuvi('03'), null);
const b = Buffer.alloc(24); [[1798230600, 50116667, 8233333], [1798230660, 50125667, 8233333]].forEach((p, i) => {
  b.writeUInt32LE(p[0], i * 12); b.writeInt32LE(p[1], i * 12 + 4); b.writeInt32LE(p[2], i * 12 + 8); });
const s = L.addPoints(L.emptyState(), L.parsePoints(b.toString('hex')));
assert(Math.abs(L.sumKm(s, '2026') - 1.0) < 0.01);
L.addPoints(s, L.parsePoints(b.toString('hex')));                       // erneuter Abruf zaehlt nicht doppelt
assert(Math.abs(L.sumKm(s, '2026') - 1.0) < 0.01);
L.addPoints(s, [{ t: 1798240000, lat: 51, lon: 8 }]);                   // Luecke zaehlt nicht
L.addPoints(s, [{ t: 1798240010, lat: 52, lon: 8 }]);                   // Ausreisser zaehlt nicht
assert(Math.abs(L.sumKm(s, '') - 1.0) < 0.01);
s.sets = [{ id: 1 }, { id: 2 }]; s.mounts = [{ id: 1, from: '0000' }, { id: 2, from: '2027-01-01' }];
assert(L.setKm(s, 1) > 0.9 && L.setKm(s, 2) === 0);
s.odo = { km: 1000, date: '2026-01-01' }; assert(Math.abs(L.odometer(s) - 1001) < 0.01);
console.log('OK');
