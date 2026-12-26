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

// Termine
assert.strictEqual(L.addMonths('2026-01-31', 1), '2026-02-28'); assert.strictEqual(L.addMonths('2026-12-26', 24), '2028-12-26'); assert.strictEqual(L.addMonths('2026-08-31', 6), '2027-02-28');
const due = (t, odo = null) => { const x = L.taskState(Object.assign({ date: '', km: null }, t), '2026-12-26', odo); return x.text + '/' + x.level; };
assert.deepStrictEqual([{ date: '2026-12-25' }, { date: '2026-12-26' }, { date: '2026-12-27' }, { date: '2027-01-25' }, { date: '2027-01-26' }, { date: '2027-06-01' }].map(t => due(t)),
  ['seit 1 Tag fällig/bad', 'heute fällig/bad', 'in 1 Tag/warn', 'in 30 Tagen/warn', 'in 31 Tagen/ok', 'am 01.06.2027/ok']);
assert.deepStrictEqual([148000, 149000, 150000, 150250, 120000].map(o => due({ km: 150000 }, o)), ['in 2.000 km/ok', 'in 1.000 km/warn', 'jetzt fällig/bad', 'seit 250 km fällig/bad', 'bei 150.000 km/ok']);
assert.strictEqual(due({ km: 150000 }), 'bei 150.000 km (Tachostand fehlt)/ok');
assert.strictEqual(due({ date: '2027-06-01', km: 150000 }, 149500), 'in 500 km/warn'); assert.strictEqual(due({ date: '2027-06-01', km: 150000 }, 120000), 'am 01.06.2027 oder bei 150.000 km/ok');
const oil = { id: 1, name: 'Öl', date: '2026-12-01', km: 150000, months: 12, every: 15000 };
assert.deepStrictEqual(L.taskNext(oil, '2026-12-26', 150100.4), Object.assign({}, oil, { date: '2027-12-26', km: 165100 })); assert.strictEqual(L.taskNext(oil, '2026-12-26', null).km, null);
assert.strictEqual(L.taskNext({ date: 'x' }, '2026-12-26', 1), null); assert.strictEqual(L.taskNext({ km: 5, every: 10 }, '2026-12-26', null), false);
assert.deepStrictEqual(L.migrate({}).tasks, []);

// Orte
assert.strictEqual(L.kindQuery('fuel', 53.86, 8.7), '[out:json][timeout:25];(nwr[amenity=fuel]["access"!~"^(private|no)$"](around:10000,53.8600,8.7000););out center 500;');
const pl = (k, tags) => { const p = L.placeOf(k, { center: { lat: 1, lon: 2 }, tags }); return [p.name, p.kind, p.notes.join(', ')].join(' | '); };
assert.strictEqual(pl('dump', { tourism: 'camp_site', name: 'See', sanitary_dump_station: 'customers', fee: 'yes' }), 'See | Entsorgung am Campingplatz | nur für Gäste');
assert.strictEqual(pl('dump', { amenity: 'sanitary_dump_station', fee: 'yes' }), 'Entsorgungsstation | Entsorgungsstation | kostet Geld');
assert.strictEqual(pl('water', { amenity: 'drinking_water' }), 'Trinkwasser | Trinkwasser | '); assert.strictEqual(pl('fuel', { brand: 'Aral', 'fuel:lpg': 'yes', opening_hours: '24/7' }), 'Aral | Tankstelle | mit Autogas, immer geöffnet');
assert.strictEqual(pl('camp', { tourism: 'camp_site', name: 'See', access: 'customers' }), 'See | Campingplatz | ');
assert.strictEqual(L.placeOf('camp', { lat: 1, lon: 2, tags: { tourism: 'caravan_site' } }).color, '#8a4ab0');

assert.deepStrictEqual(['www.see.de', 'https://a.de/x?b=1&c=2', 'HTTP://A.de', 'https://a.de;https://b.de', '//a.de'].map(L.webUrl), ['https://www.see.de/', 'https://a.de/x?b=1&c=2', 'http://a.de/', 'https://a.de/', 'https://a.de/']);
assert.deepStrictEqual(['', undefined, 'javascript:alert(1)', 'intent://x#Intent;end', 'file:///sdcard/a', 'keine', 'https://google.com@boese.de', 'tel:123'].map(L.webUrl), Array(8).fill(''));

// Wochenende
assert.deepStrictEqual(['2026-12-26', '2026-12-27', '2026-12-28', '2027-01-01'].map(d => L.weekendDays(d, 0)[0]), ['2026-12-26', '2027-01-02', '2027-01-02', '2027-01-02']);
assert.deepStrictEqual(L.weekendDays('2026-12-26', 1), ['2027-01-02', '2027-01-03']); assert.deepStrictEqual(L.weekendDays('2026-03-23', 0), ['2026-03-28', '2026-03-29']);   // Zeitumstellung
const wd = o => Object.assign({ code: 1, max: 22, min: 12, rain: 0, prob: 5, sun: 11, light: 13, gust: 25 }, o), sc = o => L.dayScore(wd(o));
assert.ok(sc({}) > 95); assert.ok(sc({ code: 63, rain: 9, prob: 95, sun: 1, max: 13 }) < 25); assert.ok(sc({ max: 10 }) < sc({}) && sc({ max: 37 }) < sc({ max: 26 }));
assert.ok(sc({ gust: 80 }) < sc({}) - 15 && sc({ code: 96 }) < sc({}) - 10 && sc({ min: -6 }) < sc({}) - 5); assert.ok(sc({ code: 75, max: -12, min: -20, gust: 120, rain: 20, prob: 100, sun: 0 }) === 0);
assert.deepStrictEqual([{}, { sun: 6 }, { sun: 1 }, { rain: 4, prob: 80, sun: 1, code: 61 }, { rain: 4, prob: 80, sun: 7, code: 80 }, { rain: 3, prob: 90, sun: 0, code: 73 }, { rain: 3, prob: 90, sun: 7, code: 85 }, { code: 95 }, { rain: 2, prob: 10 }].map(o => L.dayText(wd(o))),
  ['sonnig', 'teils sonnig', 'bedeckt', 'Regen', 'Sonne und Schauer', 'Schnee', 'Sonne und Schneeschauer', 'Gewitter', 'sonnig']);
const O = { lat: 50, lon: 8 }, town = (name, lat, lon, n) => [{ type: 'node', lat, lon, tags: { place: 'town', name } }].concat(Array.from({ length: n }, (_, i) => ({ type: 'way', id: i, center: { lat: lat + i / 1000, lon } })));
const found = L.weekendSpots([].concat(town('Nah', 50.02, 8, 9), town('Nord', 50.6, 8, 5), town('Nord-Nachbar', 50.62, 8, 4), town('Ost', 50, 8.9, 3), town('Leer', 49.4, 8, 2), town('Plaetze 15 km weg', 50.35, 7.2, 0), town('Dort', 50.485, 7.2, 5).slice(1), town('Weit', 52, 8, 9)), O, 150, [{ lat: 49.5, lon: 8, name: 'Lieblingsplatz', own: 4.5 }, { lat: 53, lon: 8, name: 'Zu weit', own: 5 }]);
assert.deepStrictEqual(found.map(p => p.name + ' ' + p.count), ['Lieblingsplatz 0', 'Nord 9', 'Ost 3']);
found.forEach((p, i) => { p.days = [wd({ sun: [10, 11, 11][i] }), wd({ sun: [10, 11, 2][i] })]; });
assert.deepStrictEqual(L.bestSpots(found, 150).map(p => p.name), ['Lieblingsplatz', 'Nord', 'Ost']);
found[0].days = [wd({ sun: 7 }), wd({ sun: 7 })]; assert.strictEqual(L.bestSpots(found, 150)[0].name, 'Nord');   // deutlich schoeneres Wetter schlaegt den eigenen Platz
found[0].days = found[0].days.map(d => Object.assign({}, d, { rain: 9, prob: 90, sun: 0 })); found[2].days = [];
assert.deepStrictEqual(L.bestSpots(found, 150).map(p => p.name), ['Nord', 'Lieblingsplatz']);

// Abbezahlen (erfundene Betraege)
assert.deepStrictEqual(['12.000', '12000', ' 12.000,00 € ', '150,5', '150.50', '1.234.567'].map(L.parseEuro), [1200000, 1200000, 1200000, 15050, 15050, 123456700]);
assert.deepStrictEqual(['', '0', '-5', 'abc', '1,2,3', '1,234'].map(L.parseEuro), Array(6).fill(null));
const loan = { sum: 100000, rate: 30000, first: '2026-01-31' }, ln = d => L.loanState(loan, d);
assert.deepStrictEqual(ln('2026-01-30'), { count: 4, n: 0, paid: 0, left: 100000, part: 0, end: '2026-04-30', last: 10000, next: { date: '2026-01-31', sum: 30000 } });
assert.deepStrictEqual(['2026-01-31', '2026-02-27', '2026-02-28', '2026-03-31'].map(d => ln(d).left), [70000, 70000, 40000, 10000]);
assert.deepStrictEqual(ln('2026-03-31').next, { date: '2026-04-30', sum: 10000 });     // letzte Rate ist kleiner
assert.deepStrictEqual([ln('2026-04-30'), ln('2040-01-01')].map(x => [x.n, x.left, x.part, x.next]), [[4, 0, 1, null], [4, 0, 1, null]]);
assert.strictEqual(L.loanState({ sum: 60000, rate: 30000, first: '2026-01-01' }, '2026-01-01').last, 30000);
assert.strictEqual(L.loanState({ sum: 5000, rate: 30000, first: '2026-01-01' }, '2025-01-01').next.sum, 5000);

// Ungefaehrer Standort
assert.deepStrictEqual([[30, 0], [5000, 29 * 6e4], [30, 31 * 6e4], [9000, 0], [30, 25 * 36e5], [50000, 0]].map(x => L.roughUse(...x)), ['now', 'now', 'old', 'old', '', '']);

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
