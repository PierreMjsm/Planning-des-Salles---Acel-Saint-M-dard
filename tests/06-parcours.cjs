// Les gestes du quotidien, dans un vrai navigateur : créer une série, annuler une
// séance, bloquer un chevauchement, revenir en arrière, et ce que montre l'écran du hall.
const { out, bilan, ouvrir, semer, texte } = require('./outils.cjs');

(async () => {
  const { navigateur, page, erreurs } = await ouvrir(process.argv[2]);

  const d = await semer(page, (rooms, assocs, set) => {
    const j = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    const h = new Date().getHours(); const pad = (n) => String(n).padStart(2, '0');
    rooms[0].accessInfo = 'Au fond du couloir';
    set('Room', rooms);
    set('Booking', [
      // en cours maintenant, pour l'écran du hall
      { id: 'now', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[0].id, startDate: j(0), endDate: j(0),
        start: pad(Math.max(0, h - 1)) + ':00', end: pad(Math.min(23, h + 2)) + ':00', status: 'confirme', paymentStatus: 'unpaid',
        internalNote: 'NOTEINTERNE', contact: '0612345678' },
      // refusée : ne doit jamais apparaître dans le hall
      { id: 'ref', schoolYear: 2026, associationId: assocs[1].id, roomId: rooms[1].id, startDate: j(0), endDate: j(0),
        start: '08:00', end: '09:00', status: 'annule', paymentStatus: 'unpaid' },
      // à supprimer puis à récupérer avec Ctrl+Z
      { id: 'sup', schoolYear: 2026, associationId: assocs[2].id, roomId: rooms[2].id, startDate: j(3), endDate: j(3),
        start: '10:00', end: '12:00', status: 'confirme', paymentStatus: 'unpaid' },
    ]);
    return { a0: assocs[0].name, a1: assocs[1].name, a2: assocs[2].name, salle0: rooms[0].name, salle2: rooms[2].name, dans3: j(3), auj: j(0) };
  });

  // ───────── l'écran du hall, avec de vraies données
  await page.click('button:has-text("Actions")'); await page.waitForTimeout(300);
  await page.click("button:has-text(\"Écran d'affichage\")"); await page.waitForTimeout(1200);
  const hall = await texte(page.locator('.display'));
  out('le hall montre l’activité en cours', new RegExp(d.a0).test(hall), hall.slice(0, 90));
  out('et le chemin pour y aller', /Au fond du couloir/.test(hall));
  out('aucune note interne ne s’affiche', !/NOTEINTERNE/.test(hall));
  out('aucun contact ne s’affiche', !/0612345678/.test(hall));
  out('une réservation refusée n’apparaît pas', !new RegExp(d.a1).test(hall));
  out('le titre est celui de la maison, pas de l’association qui facture', /Maison des Jeunes/.test(hall) && !/ACEL/.test(hall), hall.split('\n')[0]);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);

  // ───────── un chevauchement est refusé, pour de vrai
  const avantConflit = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking')).length);
  await page.click('button:has-text("+ Réserver")'); await page.waitForTimeout(400);
  const menu = page.locator('.pop button').first();
  if (await menu.count()) { await menu.click(); await page.waitForTimeout(600); }
  const form = page.locator('.modal').first();
  out('le formulaire de réservation s’ouvre', await form.count() === 1);
  // même salle, même jour, même heure que la séance en cours
  const cible = await page.evaluate(() => {
    const b = JSON.parse(localStorage.getItem('salleplan.db.Booking')).find((x) => x.id === 'now');
    const r = JSON.parse(localStorage.getItem('salleplan.db.Room')).find((x) => x.id === b.roomId);
    return { salle: r.name, date: b.startDate, debut: b.start, fin: b.end };
  });
  const choisir = async (etiquette, valeur) => {
    const sel = form.locator('select').filter({ hasText: valeur }).first();
    if (await sel.count()) await sel.selectOption({ label: valeur });
  };
  await choisir('salle', cible.salle);
  for (const [sel, val] of [['input[type=date]', cible.date]]) {
    const champ = form.locator(sel).first();
    if (await champ.count()) { await champ.fill(val); await champ.blur(); }
  }
  const heures = form.locator('input[placeholder="HH:MM"]');
  if (await heures.count() >= 2) {
    await heures.nth(0).fill(cible.debut); await heures.nth(0).blur();
    await heures.nth(1).fill(cible.fin); await heures.nth(1).blur();
  }
  await page.waitForTimeout(700);
  const alerte = await texte(form);
  out('le logiciel annonce le chevauchement avant même d’enregistrer', /déjà prise/i.test(alerte), (alerte.match(/Salle déjà prise[^|]{0,90}/) || [''])[0]);
  await form.locator('.modal-foot button.btn-primary, button.btn-primary').last().click();
  await page.waitForTimeout(900);
  out('et il refuse d’enregistrer', await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking')).length) === avantConflit,
    'avant ' + avantConflit + ', après ' + (await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking')).length)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);

  // ───────── supprimer puis annuler
  await page.fill('input[aria-label="Rechercher partout"]', d.a2);
  await page.waitForTimeout(700);
  const trouve = await page.locator('.card button').filter({ hasText: d.a2 }).count();
  out('la recherche trouve la réservation à supprimer', trouve >= 1, String(trouve));
  if (trouve) {
    await page.locator('.card button').filter({ hasText: d.a2 }).first().click();
    await page.waitForTimeout(800);
    await page.click('.modal button:has-text("Supprimer")');
    await page.waitForTimeout(400);
    const conf = page.locator('.overlay .modal').filter({ hasText: 'Supprimer' });
    if (await conf.count()) await conf.locator('button:has-text("Confirmer")').click();
    await page.waitForTimeout(800);
    const reste = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking')).some((x) => x.id === 'sup'));
    out('la réservation est supprimée', reste === false);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(900);
    const revenue = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking')).some((x) => x.id === 'sup'));
    out('Ctrl+Z la fait revenir', revenue === true);
  }

  // ───────── une série hebdomadaire, créée depuis les réglages
  await page.click('button[title*="Réglages"], button:has-text("Réglages")');
  await page.waitForSelector('.modal');
  await page.click('.modal .seg button:text-is("Récurrences")'); await page.waitForTimeout(500);
  out('la page des récurrences s’ouvre', (await texte(page.locator('.modal'))).length > 60);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  await page.evaluate(() => {
    const rooms = JSON.parse(localStorage.getItem('salleplan.db.Room'));
    const as = JSON.parse(localStorage.getItem('salleplan.db.Association')).filter((a) => a.schoolYear === 2026);
    const lundi = (() => { const x = new Date(); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); return x.toISOString().slice(0, 10); })();
    const fin = (() => { const x = new Date(lundi); x.setDate(x.getDate() + 28); return x.toISOString().slice(0, 10); })();
    localStorage.setItem('salleplan.db.RecurringBooking', JSON.stringify([{
      id: 'serie', schoolYear: 2026, associationId: as[0].id, roomId: rooms[3].id, frequency: 'weekly', weekday: 0,
      startDate: lundi, endDate: fin, start: '18:00', end: '20:00', status: 'confirme', paymentStatus: 'unpaid',
    }]));
    window.__lundi = lundi;
  });
  await page.reload(); await page.waitForSelector('.grid-table'); await page.waitForTimeout(600);
  const nbSeances = await page.evaluate(() => {
    const el = document.querySelectorAll('.grid-table');
    return document.body.innerText.split('\n').filter((l) => /18:00/.test(l)).length;
  });
  out('la série se répète dans le planning', nbSeances >= 2, nbSeances + ' créneaux à 18:00 visibles');

  // ───────── la semaine type montre bien la série
  await page.click('button:has-text("Planning")'); await page.waitForTimeout(400);
  await page.click('.seg button:text-is("Semaine type")'); await page.waitForTimeout(900);
  const st = await texte(page.locator('.app-main'));
  out('la vue « Semaine type » s’ouvre', /Semaine type/.test(await texte(page.locator('.tb-title'))), await texte(page.locator('.tb-title')));
  out('et la série hebdomadaire y figure', /18h|18:00/.test(st), (st.match(/18[h:]00[^|]{0,40}/) || [''])[0] || st.slice(0, 80));

  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();
  process.exit(bilan('06-parcours') === 0 && erreurs.length === 0 ? 0 : 1);
})();
