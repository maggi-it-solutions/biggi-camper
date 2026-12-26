// Wohin am Wochenende? Vergleicht das Wetter an Orten mit Plaetzen im Umkreis und schlaegt drei Ziele vor.
let trip3 = load('weekend', null), tripBusy = false;
const wkNote = t => { $('wkInfo').textContent = t; };
const wkDay = d => new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
function drawWeekendDays() {
  const today = day(new Date()), old = $('wkWhen').value || '0';
  $('wkWhen').innerHTML = [0, 1].map(n => { const d = weekendDays(today, n); return `<option value="${n}">${n ? 'Wochenende darauf' : 'Kommendes Wochenende'} (${wkDay(d[0])} – ${wkDay(d[1])})</option>`; }).join('');
  $('wkWhen').value = old;
}
function weekendStart() {                               // Tablet-Standort, sonst Zuhause
  return new Promise((ok, fail) => quickLocate((p, old) => ok({ lat: p.lat, lon: p.lon, name: state.home && meters(state.home, p) < 2000 ? 'Zuhause' : old ? 'deinem letzten Standort' : 'deinem Standort' }),
    why => state.home ? ok(Object.assign({ name: 'Zuhause' }, state.home)) : fail(new Error(why + ' Lege im Tagebuch dein Zuhause fest, dann geht es auch ohne Standort.')), 10000));
}
async function getJson(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
  try { const r = await fetch(url, { signal: stop.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(timer); }
}
async function findWeekend() {
  if (tripBusy) return;
  tripBusy = true; $('wkGo').disabled = true;
  try {
    const km = Number($('wkKm').value), days = weekendDays(day(new Date()), Number($('wkWhen').value));
    wkNote('Suche Standort…');
    const from = await weekendStart();
    wkNote('Suche Orte mit Camping- und Stellplätzen…');
    const own = [].concat(...state.trips.map(t => t.stops)).filter(p => p.lat != null && rating(p) >= 4).map(p => ({ lat: p.lat, lon: p.lon, name: p.place || 'Dein Stopp', own: rating(p) }));
    const spots = weekendSpots(await overpass(weekendQuery(from, km), wkNote), from, km, own);
    if (!spots.length) throw new Error('Im Umkreis wurden keine Orte mit Plätzen gefunden. Wähle eine größere Entfernung.');
    wkNote('Vergleiche das Wetter an ' + spots.length + ' Orten…');
    const all = [from].concat(spots), at = k => all.map(p => p[k].toFixed(2)).join(',');
    let wx;
    try { wx = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${at('lat')}&longitude=${at('lon')}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunshine_duration,daylight_duration,wind_gusts_10m_max&timezone=auto&start_date=${days[0]}&end_date=${days[1]}`); }
    catch (e) { throw new Error('Der Wetterdienst antwortet nicht. Bitte später noch einmal versuchen.'); }
    all.forEach((p, i) => { p.days = weekendWeather(wx[i].daily); });
    const best = bestSpots(spots, km);
    if (!best.length) throw new Error('Für dieses Wochenende gibt es noch keine Vorhersage.');
    wkNote('Berechne Fahrstrecken…');
    try {
      const j = await getJson(`https://router.project-osrm.org/table/v1/driving/${[from].concat(best).map(p => p.lon.toFixed(5) + ',' + p.lat.toFixed(5)).join(';')}?sources=0&annotations=distance,duration`);
      best.forEach((p, i) => { if (j.distances[0][i + 1] != null) { p.km = j.distances[0][i + 1] / 1000; p.min = j.durations[0][i + 1] / 60; } });
    } catch (e) {}                                      // dann bleibt die Schaetzung aus der Luftlinie
    trip3 = { t: Date.now(), days, limit: km, near: NEAR, from: { name: from.name, days: from.days }, best };
    try { localStorage.setItem('weekend', JSON.stringify(trip3)); } catch (e) {}
    wkNote('');
  } catch (e) { wkNote(e.message.replace(' oder nimm Google Maps', '')); }
  tripBusy = false; $('wkGo').disabled = false;
  drawWeekend();
}
function drawWeekend() {
  if (trip3 && (trip3.near !== NEAR || trip3.days[1] < day(new Date()))) trip3 = null;
  if (!trip3) { $('wkList').innerHTML = ''; return; }
  const line = (d, i) => `<div class="wkday"><b>${i ? 'So' : 'Sa'}</b><span class="deg">${num(d.max)}°</span><span>${dayText(d)}<div class="sub">${num(d.sun, 0)} h Sonne · Regen ${num(d.prob || 0)} % · nachts ${num(d.min)}°</div></span></div>`;
  const time = m => m < 60 ? num(m) + ' min' : Math.floor(Math.round(m / 5) * 5 / 60) + ' h ' + String(Math.round(m / 5) * 5 % 60).padStart(2, '0');
  const f = trip3.from, bad = trip3.best[0].score < 50, far = (dayStart(trip3.days[0]) - trip3.t) / 86400000 > 6;
  $('wkList').innerHTML = `<div class="wkhead"><b>${wkDay(trip3.days[0])} – ${wkDay(trip3.days[1])}, bis ${trip3.limit} km</b> <span class="sub">${bad ? 'Überall eher ungemütlich, das hier ist noch am besten. ' : ''}${far ? 'Mehr als eine Woche voraus ist die Vorhersage unsicher. ' : ''}Zum Vergleich ${f.name === 'Zuhause' ? 'zu Hause' : 'an ' + f.name}: ${f.days.map((d, i) => (i ? 'So ' : 'Sa ') + num(d.max) + '° ' + dayText(d)).join(', ')}</span></div>
    <div class="wkgrid">${trip3.best.map((p, i) => `<div class="card wk"><div class="title2">${i + 1}. ${esc(p.name)}</div>
      <div class="sub">${p.min == null ? 'ca. ' + num(p.km) + ' km Fahrt' : num(p.km) + ' km · ' + time(p.min) + ' Fahrt'} · ${p.count || 'keine weiteren'} ${p.count === 1 ? 'Platz' : 'Plätze'}</div>
      ${p.own ? `<div class="grade" style="margin:0">★ ${num(p.own, 1)} in deinem Tagebuch</div>` : ''}${p.days.map(line).join('')}
      <div class="row"><button class="on" data-wk="${i}">Plätze zeigen</button><button data-wkroute="${i}">Route</button></div></div>`).join('')}</div>
    <div class="sub wkfoot">Stand ${new Date(trip3.t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Plätze im Umkreis von ${NEAR} km um den Ort, ob sie geöffnet haben, bitte dort nachfragen. Wetter: Open-Meteo.com (CC BY 4.0), Orte: © OpenStreetMap-Mitwirkende, Strecke: OSRM. Für die Suche wird dein Standort an diese Dienste übertragen.</div>`;
}
$('wkList').onclick = e => {
  const { wk, wkroute } = e.target.dataset, p = trip3 && trip3.best[Number(wk || wkroute)];
  if (!p || !(wk || wkroute)) return;
  if (wkroute) { const u = 'https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lon; bridge.openMaps(u, u); return; }
  show('mapp'); moved = true; map.setView([p.lat, p.lon], 11, { animate: false });
  $('kind').value = 'camp'; loadPlaces(NEAR);
};
$('wkBtn').onclick = () => { drawWeekendDays(); wkNote(''); drawWeekend(); show('weekend'); };
$('wkKm').value = String(state.wkKm || 150);
$('wkKm').onchange = () => { state.wkKm = Number($('wkKm').value); save(); };
$('wkGo').onclick = findWeekend;
