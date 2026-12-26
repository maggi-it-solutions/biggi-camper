// Abbezahlt: Restschuld eines zinsfreien Darlehens. Betraege stehen nur auf dem Tablet, nie im Code
const euro = c => num(c / 100, c % 100 ? 2 : 0) + ' €';
function drawLoan() {
  const l = state.loan, s = l && loanState(l, day(new Date())), done = s && !s.left;
  const pct = s && num(Math.floor(s.part * 1000) / 10, 1) + ' %', bar = s && `<div class="meter"><i style="width:${s.part * 100}%"></i></div>`;
  $('loanTile').innerHTML = !s ? 'Einrichten' : done ? '<b class="ok">Alles abbezahlt</b>' : `<b>noch ${euro(s.left)}</b> <span class="sub">${pct}</span>${bar}`;
  const row = (name, v) => `<div class="row"><span class="sub" style="width:150px">${name}</span><b>${v}</b></div>`;
  $('loanInfo').innerHTML = '<h2>Noch offen</h2>' + (!s ? '<div class="sub">Trag Betrag, Monatsrate und das Datum der ersten Rate ein. Den Rest rechnet BIGGI.</div>'
    : `<div class="big${done ? ' ok' : ''}">${euro(s.left)}</div>${bar}<div class="sub">${euro(s.paid)} von ${euro(l.sum)} abbezahlt (${pct})</div>`
      + row('Raten', s.n + ' von ' + s.count) + (s.next ? row('Nächste Rate', euro(s.next.sum) + ' am ' + deDate(s.next.date)) : '')
      + row(done ? 'Fertig seit' : 'Fertig am', deDate(s.end)) + (!done && s.last !== l.rate ? row('Letzte Rate', euro(s.last)) : ''));
  $('loanDel').hidden = !l;
}
function loanForm() {
  const l = state.loan, plain = c => String(c / 100).replace('.', ',');
  $('loanSum').value = l ? plain(l.sum) : ''; $('loanRate').value = l ? plain(l.rate) : ''; $('loanFirst').value = l ? l.first : '';
}
$('loanSave').onclick = () => {
  const l = { sum: parseEuro($('loanSum').value), rate: parseEuro($('loanRate').value), first: $('loanFirst').value };
  if (!l.sum || !l.rate || !l.first) { app.message('Bitte Betrag, Monatsrate und Datum der ersten Rate eintragen'); return; }
  if (l.sum / l.rate > 1200) { app.message('Bei dieser Rate dauert es über 100 Jahre. Bitte Betrag und Rate prüfen.'); return; }
  state.loan = l; save(); drawLoan(); loanForm(); app.message('Gespeichert');
};
$('loanDel').onclick = () => { if (confirm('Die Angaben zum Abbezahlen löschen?')) { delete state.loan; save(); drawLoan(); loanForm(); } };
setInterval(drawLoan, 60000);                           // neuer Tag, neue Rate
