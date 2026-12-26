// Wetter auf der Uebersicht. Der letzte Stand bleibt gespeichert und ist auch ohne Internet sichtbar.
let weather = load('weather', null), weatherTry = 0, weatherNote = '';
const HOUR = 3600000;

function weatherPlace(done) {                           // Tablet-Standort, sonst letzter Stopp, sonst Zuhause
  const stops = [].concat(...state.trips.map(t => t.stops)).filter(p => p.lat != null).sort((a, b) => b.t - a.t);
  quickLocate((p, old) => {
    const near = stops.find(s => meters(s, p) < 2000);
    done(p, near && near.place || (state.home && meters(state.home, p) < 2000 ? 'Zuhause' : old ? 'Letzter Standort' : 'Aktueller Standort'));
  }, why => {
    if (stops[0]) done(stops[0], (stops[0].place || 'Letzter Stopp') + ' (letzter Stopp)');
    else if (state.home) done(state.home, 'Zuhause');
    else { weatherNote = why; drawWeather(); }
  });
}
function updateWeather(force) {
  const now = Date.now();
  if (!force && (weather && now - weather.t < HOUR || now - weatherTry < 5 * 60000)) return;
  weatherTry = now; weatherNote = 'Wird aktualisiert…'; drawWeather();
  weatherPlace(async (p, place) => {
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(2)}&longitude=${p.lon.toFixed(2)}&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m&hourly=precipitation,precipitation_probability,wind_gusts_10m,weather_code&forecast_hours=24&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=5&timezone=auto&timeformat=unixtime`);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json(), h = j.hourly, d = j.daily, c = j.current;
      weather = {
        t: Date.now(), place, offset: j.utc_offset_seconds,
        temp: c.temperature_2m, code: c.weather_code, wind: c.wind_speed_10m, gust: c.wind_gusts_10m,
        hourly: h.time.map((t, i) => ({ t, rain: h.precipitation[i], prob: h.precipitation_probability[i], gust: h.wind_gusts_10m[i], code: h.weather_code[i] })),
        daily: d.time.map((t, i) => ({ t, code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], prob: d.precipitation_probability_max[i] }))
      };
      try { localStorage.setItem('weather', JSON.stringify(weather)); } catch (e) {}
      weatherNote = '';
    } catch (e) { weatherNote = 'Kein Internet'; }
    drawWeather();
  });
}
function drawWeather() {
  const w = weather, refresh = '<button id="wxBtn">Aktualisieren</button>';
  if (!w) { $('weather').innerHTML = `<h2>Wetter</h2><div class="row"><span>${esc(weatherNote || 'Noch keine Daten')}</span>${refresh}</div>`; return; }
  const today = day(new Date()), local = t => new Date((t + w.offset) * 1000);
  const days = w.daily.filter(d => local(d.t).toISOString().slice(0, 10) >= today), old = Date.now() - w.t > 24 * HOUR;
  const stand = new Date(w.t).toLocaleString('de-DE', Object.assign({ hour: '2-digit', minute: '2-digit' }, day(new Date(w.t)) === today ? {} : { day: '2-digit', month: '2-digit' }));
  const name = (d, i) => i === 0 && local(d.t).toISOString().slice(0, 10) === today ? 'Heute' : local(d.t).toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'UTC' });
  const hints = old ? [] : weatherHints(w, Date.now() / 1000);
  $('weather').innerHTML = `<div class="wxhead"><h2>Wetter · ${esc(w.place)}</h2><span class="sub">Stand ${stand}${weatherNote ? ' · ' + esc(weatherNote) : ''} · Open-Meteo.com (CC BY 4.0)</span>${refresh}</div>
    <div class="wx"><div class="big">${num(w.temp)} °C</div>
      <div>${weatherText(w.code)}<div class="sub">Wind ${num(w.wind)}, Böen ${num(w.gust)} km/h</div></div>
      <div class="days">${days.map((d, i) => `<div><b>${name(d, i)}</b><div>${num(d.max)}° / ${num(d.min)}°</div><div class="sub">${weatherText(d.code)}</div><div class="sub">Regen ${num(d.prob || 0)} %</div></div>`).join('')}</div></div>
    ${hints.length ? `<div class="hints">${hints.map(h => `<div class="hint">${h}</div>`).join('')}</div>` : ''}`;
}
$('weather').onclick = e => { if (e.target.id === 'wxBtn') updateWeather(true); };
window.addEventListener('online', () => { weatherTry = 0; updateWeather(); });
setInterval(() => { updateWeather(); drawWeather(); }, 60000);
drawWeather(); updateWeather();
