// Les montants. C'est ici qu'une erreur coûte de l'argent : chaque cas est vérifié
// au centime, depuis la réservation jusqu'au total imprimé sur le relevé.
const { out, bilan, jour, dernier, ouvrir, semer, texte } = require('./outils.cjs');

(async () => {
  const { navigateur, page, erreurs } = await ouvrir(process.argv[2]);

  const d = await semer(page, (rooms, assocs, set) => {
    rooms[0].rate = 30; rooms[0].rateWeekend = 40; rooms[0].copropPrice = 480;
    rooms[1].rate = 26.2; rooms[1].copropPrice = 375;
    set('Room', rooms);
    const lundi = (() => { const x = new Date(); x.setDate(x.getDate() - ((x.getDay() - 1 + 7) % 7 || 7)); return x.toISOString().slice(0, 10); })();
    const samedi = (() => { const x = new Date(); x.setDate(x.getDate() - ((x.getDay() - 6 + 7) % 7 || 7)); return x.toISOString().slice(0, 10); })();
    set('Booking', [
      // association, 2 h en semaine à 30 €/h = 60 €
      { id: 'a1', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[0].id, startDate: lundi, endDate: lundi, start: '18:00', end: '20:00', status: 'confirme', paymentStatus: 'unpaid' },
      // association, 3 h le samedi au tarif week-end 40 €/h = 120 €
      { id: 'a2', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[0].id, startDate: samedi, endDate: samedi, start: '14:00', end: '17:00', status: 'confirme', paymentStatus: 'unpaid' },
      // séance refusée : ne doit jamais être facturée
      { id: 'a3', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[0].id, startDate: lundi, endDate: lundi, start: '09:00', end: '12:00', status: 'annule', paymentStatus: 'unpaid' },
      // séance gratuite : ne doit jamais être facturée
      { id: 'a4', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[1].id, startDate: lundi, endDate: lundi, start: '20:30', end: '22:30', status: 'confirme', paymentStatus: 'exempt' },
      // copropriété : prix fixe de la salle, quelle que soit la durée
      { id: 'c1', schoolYear: 2026, associationId: '', customName: 'Copropriété 7 DAUBENTON', payerKind: 'copro', roomId: rooms[1].id, startDate: samedi, endDate: samedi, start: '09:00', end: '18:00', status: 'confirme', paymentStatus: 'unpaid' },
      // particulier : heures × tarif horaire de la salle (4 h × 26,20 = 104,80)
      { id: 'p1', schoolYear: 2026, associationId: '', customName: 'ANNIV Famille OLIVIE', payerKind: 'particulier', roomId: rooms[1].id, startDate: samedi, endDate: samedi, start: '14:00', end: '18:00', status: 'confirme', paymentStatus: 'unpaid' },
    ]);
    return { asso: assocs[0].name, salle0: rooms[0].name, salle1: rooms[1].name, lundi, samedi };
  });

  // --- le relevé d'une association
  await page.click('button:has-text("Relevés de frais")'); await page.waitForTimeout(600);
  await page.click('button[role=tab]:has-text("Nouveau relevé")'); await page.waitForTimeout(400);
  const sel = page.locator('.app-main select').first();
  await sel.selectOption({ label: d.asso }).catch(() => sel.selectOption({ index: 1 }));
  await page.waitForTimeout(900);
  const t = await texte(page.locator('.app-main'));
  out('la semaine est au prix de la salle (2 h × 30 €)', /60,00/.test(t), (t.match(/60,00[^|]{0,20}/) || [''])[0]);
  out('le samedi est au tarif week-end (3 h × 40 €)', /120,00/.test(t), (t.match(/120,00[^|]{0,20}/) || [''])[0]);
  out('total 180,00 €', /180,00/.test(t), (t.match(/TOTAL[^A-Z]{0,30}/) || [''])[0]);
  out('la séance refusée n’est pas comptée', !/09:00.{0,6}12:00/.test(t));
  out('la séance gratuite n’est pas comptée', !new RegExp(d.salle1).test(t) || !/20:30/.test(t));
  out('5 heures facturées, pas 10', /\b5\b/.test((t.match(/heure[^0-9]{0,12}\d+/i) || [''])[0] + t.slice(0, 0)) || /Total d'heure 5/.test(t), (t.match(/Total d'heure[^A-Z]{0,8}/) || [''])[0]);

  // --- copropriété et particulier, dans « À facturer »
  await page.click('button[role=tab]:has-text("À facturer")'); await page.waitForTimeout(700);
  const f = await texte(page.locator('.app-main'));
  // les montants proposés sont dans des champs : il faut lire leur valeur, pas le texte
  const montant = (nom) => page.locator('tr', { hasText: nom }).first().locator('input').first().inputValue();
  out('la copropriété est au prix fixe de SA salle (375 €)', (await montant('DAUBENTON')) === '375', await montant('DAUBENTON'));
  out('le particulier est aux heures (4 h × 26,20 = 104,80 €)', (await montant('OLIVIE')) === '104.8', await montant('OLIVIE'));
  out('et il est bien marqué « au tarif de la salle »', /Particulier · 4 h au tarif de la salle/.test(f));
  out('la copropriété ne dépend pas de la durée (9 h, toujours 375 €)', (await montant('DAUBENTON')) === '375');

  // --- un tarif préférentiel écrase tout
  await page.click('button[title*="Réglages"], button:has-text("Réglages")');
  await page.waitForSelector('.modal');
  await page.click('.modal .seg button:text-is("Associations")'); await page.waitForTimeout(400);
  const champ = page.locator('.modal input[value="' + d.asso + '"]').locator('xpath=../..')
    .locator('xpath=.//span[contains(@title,"Prix convenu")]/following-sibling::*[self::input or .//input][1]')
    .locator('xpath=self::input | .//input');
  await champ.fill('18'); await champ.blur(); await page.waitForTimeout(500);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await page.click('button[role=tab]:has-text("Nouveau relevé")'); await page.waitForTimeout(800);
  const t2 = await texte(page.locator('.app-main'));
  out('le tarif préférentiel remplace semaine ET week-end (5 h × 18 = 90 €)', /90,00/.test(t2), (t2.match(/TOTAL[^A-Z]{0,30}/) || [''])[0]);

  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();
  process.exit(bilan('01-facturation') === 0 && erreurs.length === 0 ? 0 : 1);
})();
