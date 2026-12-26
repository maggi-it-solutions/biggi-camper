const assert = require('assert'), L = require('../assets/logic.js');
const near = (a, b, e = 0.01) => assert(Math.abs(a - b) < e, a + ' statt ' + b);
const T = s => new Date(s).getTime();
// Testvektor aus der Ruuvi-Spezifikation (Datenformat 5)
const r = L.parseRuuvi('0512FC5394C37C0004FFFC040CAC364200CDCBB8334C884F');
assert(Math.abs(r.temp - 24.3) < 1e-9 && Math.abs(r.hum - 53.49) < 1e-9 && Math.abs(r.volt - 2.977) < 1e-9);
assert.strictEqual(L.parseRuuvi('03'), null);
near(L.meters({ lat: 50, lon: 8 }, { lat: 50.009, lon: 8 }), 1000.8, 1);

// Uebernahme alter Daten: Kilometer, Tacho und Reifen bleiben richtig
let s = L.migrate({ days: { '2026-05-01': 100, '2026-06-10': 50 }, odo: { km: 1000, date: '2026-05-31' }, names: { a: 'b' },
  sets: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }], mounts: [{ id: 1, from: '0000' }, { id: 2, from: '2026-06-01' }] });
near(L.sumKm(s, '2026'), 150); near(L.odometer(s), 1050); near(L.setKm(s, 1), 100); near(L.setKm(s, 2), 50);
assert.strictEqual(s.names.a, 'b');
assert.deepStrictEqual(L.migrate(JSON.parse(JSON.stringify(s))), s);                 // zweimal ist wie einmal
assert.strictEqual(L.odometer(L.migrate({})), null);

// Reise: Zuhause -> A -> B, mit Rueckfahrt
const stop = (id, t, lat) => ({ id, t: T(t), lat, lon: 8, stars: {} });
s = L.migrate({ home: { lat: 50, lon: 8 } });
const trip = { id: 1, from: s.home, stops: [stop(3, '2026-06-20T12:00', 52), stop(2, '2026-06-14T12:00', 51)], done: false, doneT: null, homeLeg: null };
s.trips.push(trip);
L.syncLegs(trip);
assert.deepStrictEqual(trip.stops.map(x => x.id), [2, 3]);
near(trip.stops[0].leg.km, 111.19 * 1.3, 0.1); assert.strictEqual(trip.stops[0].leg.src, 'est');
assert.strictEqual(L.pending(s).length, 2);
Object.assign(trip.stops[0].leg, { km: 130, src: 'route' }); Object.assign(trip.stops[1].leg, { km: 120, src: 'route' });
L.syncLegs(trip); near(L.tripKm(trip), 250); assert.strictEqual(L.pending(s).length, 0); // berechnete Strecken bleiben
trip.done = true; trip.doneT = T('2026-06-01T12:00'); L.syncLegs(trip);
assert(trip.doneT > trip.stops[1].t);                                                // Heimweg nie vor dem letzten Stopp
Object.assign(trip.homeLeg, { km: 240, src: 'route' }); near(L.sumKm(s, '2026-06'), 490);
trip.done = false; L.syncLegs(trip); near(L.sumKm(s, '2026-06'), 250);                 // Haekchen zurueckgenommen
// Nachgetragener Stopp: nur Teilstrecken mit neuem Start oder Ziel werden neu berechnet
trip.stops.push(stop(4, '2026-06-17T12:00', 51.5)); L.syncLegs(trip);
assert.deepStrictEqual(trip.stops.map(x => x.leg.src), ['route', 'est', 'est']);
trip.stops = trip.stops.filter(x => x.id !== 4);
// Eigene Kilometer
L.syncLegs(trip); L.setManual(trip.stops[1], 200); L.syncLegs(trip); near(trip.stops[1].leg.km, 200);
assert.strictEqual(L.pending(s).length, 0);
// Stopp ohne Standort: keine Strecke, der naechste rechnet ab dem letzten bekannten Ort
trip.stops.splice(1, 0, { id: 5, t: T('2026-06-15T12:00'), lat: null, lon: null, stars: {} }); L.syncLegs(trip);
assert.strictEqual(trip.stops[1].leg, null); near(trip.stops[2].leg.km, 200);
trip.stops.splice(1, 1);
// Ohne Zuhause: erste Strecke fehlt, von Hand eingetragene bleibt auch spaeter
const t2 = { id: 9, from: null, stops: [stop(1, '2026-07-01T12:00', 51)], done: false }; L.syncLegs(t2);
assert.strictEqual(t2.stops[0].leg, null); L.setManual(t2.stops[0], 77); t2.from = s.home; L.syncLegs(t2);
near(t2.stops[0].leg.km, 77);

// Reifen und Tacho: Strecke 130 km am 14.06., 200 km am 20.06.
assert(L.addReading(s, T('2026-06-01T00:00'), 50000)); s.sets.push({ id: 1, name: 'Sommer' }); s.mounts.push({ id: 1, t: T('2026-06-01T00:00') });
near(L.odometer(s), 50330); near(L.setKm(s, 1), 330);
assert(L.addReading(s, T('2026-06-21T12:00'), 50400)); near(L.odometer(s), 50400); near(L.setKm(s, 1), 400); // echter Tacho gilt
assert(!L.addReading(s, T('2026-06-25T12:00'), 50100)); assert(!L.addReading(s, T('2026-06-10T12:00'), 60000));
assert(L.addReading(s, T('2026-07-01T00:00'), 50500)); s.sets.push({ id: 2, name: 'Winter' }); s.mounts.push({ id: 2, t: T('2026-07-01T00:00') });
near(L.setKm(s, 1), 500); near(L.setKm(s, 2), 0); assert.strictEqual(L.mountedOn(s, T('2026-06-15T00:00')), 1);
s.sets = s.sets.filter(x => x.id !== 2); near(L.setKm(s, 1), 500);                     // geloeschter Satz veraendert andere nicht

assert.deepStrictEqual(L.monthsOf(L.migrate({ days: { '2026-05-01': 1 }, trips: s.trips })), ['2026-06', '2026-05']);
assert.strictEqual(L.rating({ stars: {} }), null);
near(L.rating({ stars: { price: 4, sanitary: 4, location: 5 } }), 4.333); near(L.rating({ stars: { price: 3, location: 4 } }), 3.5);

// Wetter: Hinweise nur fuer Markise und Fenster, nur fuer die naechsten 12 Stunden
const H = 3600, now = 1798200000, hours = (gust, rain, prob, code) => ({ offset: H, hourly: Array.from({ length: 24 }, (_, i) => ({ t: now + i * H, gust: gust[i] || 10, rain: rain[i] || 0, prob: prob[i] || 0, code: code[i] || 1 })) });
assert.deepStrictEqual(L.weatherHints(hours({}, {}, {}, {}), now), []);
assert.deepStrictEqual(L.weatherHints(hours({ 3: 50 }, {}, {}, {}), now), ['Markise einholen: Böen bis 50 km/h ab 16 Uhr']);
assert.deepStrictEqual(L.weatherHints(hours({ 3: 49 }, { 2: 5 }, { 2: 40 }, {}), now), []);       // zu schwach, zu unwahrscheinlich
assert.deepStrictEqual(L.weatherHints(hours({}, { 0: 1 }, { 0: 80 }, {}), now + 600), ['Fenster schließen: Regen jetzt']);
assert.deepStrictEqual(L.weatherHints(hours({}, {}, {}, { 5: 95 }), now), ['Markise einholen: Gewitter ab 18 Uhr', 'Fenster schließen: Gewitter ab 18 Uhr']);
assert.deepStrictEqual(L.weatherHints(hours({ 14: 90 }, {}, {}, {}), now), []);                     // zu weit weg
assert.deepStrictEqual(L.weatherHints(hours({ 1: 90 }, {}, {}, {}), now + 3 * H), []);              // schon vorbei
assert.strictEqual(L.weatherText(0), 'klar'); assert.strictEqual(L.weatherText(63), 'Regen'); assert.strictEqual(L.weatherText(999), '');

// Wasserwaage: RuuviTag beliebig eingebaut (hier hochkant und verdreht), Richtungen kommen nur aus dem Kippen
near(r.acc[0], 0.004, 1e-9); near(r.acc[1], -0.004, 1e-9); near(r.acc[2], 1.036, 1e-9);
const rad = x => x * Math.PI / 180;
for (const [F, Q, U] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 0.6, 0.8], [-1, 0, 0], [0, -0.8, 0.6]], [[1, 0, 0], [0, -1, 0], [0, 0, 1]]]) {   // vorne, links, oben; zuletzt gespiegelt
  const g = (f, l) => { const a = Math.sin(rad(f)), b = Math.sin(rad(l)), c = Math.sqrt(1 - a * a - b * b); return [0, 1, 2].map(i => 1.02 * (a * F[i] + b * Q[i] + c * U[i])); };
  const cal = L.levelSetup(g(0, 0), g(25, 4), g(-5, 25)), at = (f, l) => L.levelNow(cal, g(f, l));
  assert.strictEqual(L.levelText(at(0.3, -0.3)), 'Steht gerade'); assert.deepStrictEqual(Object.values(at(0.3, -0.3).wheels), [0, 0, 0, 0]);
  const w = L.levelNow(L.levelSetup(g(0, 0), g(25, 0), g(0, 25)), g(2, -3));                  // vorne hoeher, links tiefer
  near(w.front, 2); near(w.left, -3); assert.strictEqual(L.levelText(w), 'Links 9\u00a0cm, hinten 10\u00a0cm anheben');
  near(w.wheels.vr, 0); near(w.wheels.vl, 8.53); near(w.wheels.hr, 10.47); near(w.wheels.hl, 19);
  assert.strictEqual(L.levelSetup(g(0, 0), g(2, 0)), null); assert.strictEqual(L.levelSetup(g(0, 0), g(25, 0), g(20, 0)), null);   // zu wenig, gleiche Richtung
  const z = Object.assign(L.levelSetup(g(0, 0), g(25, 0), g(0, 25)), L.levelZero(L.levelSetup(g(0, 0), g(25, 0), g(0, 25)), g(3, 2)));
  assert(L.levelNow(z, g(3, 2)).ok); near(L.levelNow(z, g(6, 2)).front, 3, 0.05); near(L.levelNow(z, g(3, 5)).left, 3, 0.05);
}

// SmartShunt: Testdaten aus dem Projekt victron-ble (gemeinfrei)
const raw = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16));
const full = L.shuntValues(raw('ffffe50400000000030000f40140df03'));
assert.deepStrictEqual(full, { mins: null, volt: 12.53, alarm: 0, starter: null, amps: 0, used: 50, soc: 50 });
// selbst gebaut: 600 min, 12,80 V, Starter 12,60 V, -3,2 A, 18 Ah, 82 %
const pack = (amps, soc) => { const d = new DataView(new ArrayBuffer(16)); d.setUint16(0, 600, true); d.setInt16(2, 1280, true); d.setInt16(6, 1260, true); const c = (amps * 1000 & 0x3fffff) << 2; d.setUint8(8, c & 255); d.setUint8(9, c >> 8 & 255); d.setUint8(10, c >> 16 & 255); d.setUint32(11, (180 | soc << 20) >>> 0, true); return new Uint8Array(d.buffer); };
assert.deepStrictEqual(L.shuntValues(pack(-3.2, 820)), { mins: 600, volt: 12.8, alarm: 0, starter: 12.6, amps: -3.2, used: 18, soc: 82 });
assert.strictEqual(L.shuntValues(pack(25, 1023)).soc, null); assert.strictEqual(L.shuntValues(pack(25, 1023)).amps, 25);
assert.strictEqual(L.shuntValues(pack(1, 1010)), null);
assert.deepStrictEqual([45, 600, 14400].map(L.duration), ['45 min', '10 h', '10 Tage']);
// Diagrammachsen, Luecken, Zeitmarken
assert.deepStrictEqual(L.niceScale(3.2, 21.7, 4), { min: 0, max: 25, step: 5, ticks: [0, 5, 10, 15, 20, 25] });
assert.deepStrictEqual(L.niceScale(5, 5, 4).ticks, [4, 4.5, 5, 5.5, 6]); assert.deepStrictEqual(L.niceScale(-12.3, -1, 4).ticks, [-15, -10, -5, 0]);
assert.deepStrictEqual(L.splitGaps([1, 2, 9, 10].map(t => ({ t })), 3).map(p => p.map(r => r.t)), [[1, 2], [9, 10]]); assert.deepStrictEqual(L.splitGaps([], 3), []);
assert.deepStrictEqual(L.timeTicks(T('2026-06-01T10:20'), T('2026-06-02T10:20'), 7).map(x => x.text), ['12:00', '16:00', '20:00', '00:00', '04:00', '08:00']);
assert.deepStrictEqual(L.timeTicks(T('2026-06-01T10:20'), T('2026-06-08T10:20'), 8).map(x => x.text), ['02.06.', '03.06.', '04.06.', '05.06.', '06.06.', '07.06.', '08.06.']);
assert.deepStrictEqual(L.timeTicks(T('2025-06-10T10:20'), T('2026-06-10T10:20'), 5).map(x => x.text), ['07/2025', '10/2025', '01/2026', '04/2026']);
assert(L.timeTicks(T('2010-01-01T10:20'), T('2026-06-10T10:20'), 6).length > 10);

// Sensorstatus
const M = 60000, all = { bt: true, perm: true, gps: true, loc: true }, st = (on, tg, sh, fx, bk) => L.sensorStatus(now, Object.assign({}, all, on), tg, sh, fx, bk).map(c => c.text + '/' + c.level);
assert.deepStrictEqual(st({}, [], { key: '' }, null, {}), ['noch keiner/off', 'nicht eingerichtet/off', 'noch kein Standort/off', 'nicht eingerichtet/off']);
assert.deepStrictEqual(st({}, [{ name: 'Innen', t: now }, { name: 'Bad', t: now - 3 * M }], { key: 'a', t: now }, { t: now - 5 * M, src: 'gps' }, { folder: 'x', at: now - 180 * M }),
  ['2 da, gerade eben/good', 'gerade eben/good', 'vor 5 min/good', 'vor 3 h/good']);
assert.deepStrictEqual(st({}, [{ name: 'Innen', t: now }, { name: 'Bad', t: now - 180 * M }], { key: 'a', t: now - 4320 * M }, { t: now - 5 * M, src: 'netz' }, { folder: 'x', at: now - 4320 * M }),
  ['Bad vor 3 h/warn', 'vor 3 Tagen/bad', 'vor 5 min über WLAN/off', 'vor 3 Tagen/warn']);
assert.deepStrictEqual(st({ bt: false, gps: false }, [{ name: 'Innen', t: now }], { key: 'a', t: now }, null, { folder: 'x', at: 1, error: true }), ['Bluetooth aus/bad', 'Bluetooth aus/bad', 'ausgeschaltet/bad', 'fehlgeschlagen/bad']);
assert.strictEqual(st({ perm: false }, [], { key: '' }, null, {})[0], 'Standortfreigabe fehlt/bad'); assert.strictEqual(st({ loc: false }, [], { key: '' }, null, {})[0], 'Standort am Tablet aus/bad');

(async () => {
  const subtle = require('crypto').webcrypto.subtle, adv = '100289a302b040af925d09a4d89aa0128bdef48c6298a9';
  assert.deepStrictEqual(await L.parseShunt(adv, 'aff4d0995b7d1e176c0c33ecb9e70dcd', subtle), full);
  assert.strictEqual(await L.parseShunt(adv, 'ff'.repeat(16), subtle), null);
  assert.strictEqual(await L.parseShunt('1002', 'ff'.repeat(16), subtle), null);
  console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
