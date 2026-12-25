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
console.log('OK');
