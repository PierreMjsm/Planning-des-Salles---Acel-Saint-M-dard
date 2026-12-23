// Tous les écrans s'ouvrent. C'est le test qui aurait évité la page Organisation
// inutilisable pendant trois versions : un import manquant ne se voit qu'à l'ouverture.
const { out, bilan, ouvrir, semer, texte } = require('./outils.cjs');

const ONGLETS_REGLAGES = ['Salles', 'Associations', 'Fermetures', 'Vacances', 'Stages', 'Récurrences',
  'Modèles', 'Équipe', 'Sauvegardes', 'Archives', 'Import', 'Nettoyage', 'Organisation'];
const PAGES = ['Planning', 'À traiter', 'Relevés de frais', 'Tableau de bord', 'Historique', 'Dossier'];

(async () => {
  const { navigateur, page, erreurs } = await ouvrir(process.argv[2]);

  await semer(page, (rooms, assocs, set) => {
    const j = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    set('Booking', [
      { id: 'b1', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[0].id, startDate: j(-2), endDate: j(-2), start: '18:00', end: '20:00', status: 'confirme', paymentStatus: 'unpaid' },
      { id: 'b2', schoolYear: 2026, associationId: assocs[1].id, roomId: rooms[1].id, startDate: j(1), endDate: j(1), start: '10:00', end: '12:00', status: 'a_confirmer', paymentStatus: 'unpaid' },
    ]);
    return {};
  });

  // --- les six pages
  for (const nom of PAGES) {
    const avant = erreurs.length;
    await page.click(`button:has-text("${nom}")`);
    await page.waitForTimeout(500);
    const corps = await texte(page.locator('.app-main'));
    out(`page ${nom}`, erreurs.length === avant && corps.length > 40, erreurs.slice(avant).join(' | ') || (corps.length <= 40 ? 'page vide' : ''));
    out(`page ${nom} : sa phrase d'explication`, (await texte(page.locator('.app-main p.help').first())).length > 20);
  }

  // --- les trois onglets d'« À traiter »
  await page.click('button:has-text("À traiter")'); await page.waitForTimeout(400);
  for (const o of ['À valider', 'À encaisser', 'Conflits']) {
    const avant = erreurs.length;
    await page.click(`.seg button:has-text("${o}")`);
    await page.waitForTimeout(500);
    out(`À traiter › ${o}`, erreurs.length === avant && (await texte(page.locator('.app-main'))).length > 60, erreurs.slice(avant).join(' | '));
  }
  out('« À encaisser » affiche bien le contrôle par période', /période|Septembre|Novembre|Janvier|Mars|Mai|Juillet/i.test(await texte(page.locator('.app-main'))));

  // --- les quatre onglets des relevés
  await page.click('button:has-text("Relevés de frais")'); await page.waitForTimeout(400);
  for (const o of ['À facturer', 'Nouveau relevé', 'Registre et suivi', 'Contrôle des paiements']) {
    const avant = erreurs.length;
    await page.click(`button[role=tab]:has-text("${o}")`);
    await page.waitForTimeout(600);
    out(`Relevés › ${o}`, erreurs.length === avant && (await texte(page.locator('.app-main'))).length > 60, erreurs.slice(avant).join(' | '));
  }

  // --- les treize onglets des réglages
  await page.click('button[title*="Réglages"], button:has-text("Réglages")');
  await page.waitForSelector('.modal');
  for (const o of ONGLETS_REGLAGES) {
    const avant = erreurs.length;
    await page.click(`.modal .seg button:text-is("${o}")`);
    await page.waitForTimeout(350);
    const corps = await texte(page.locator('.modal'));
    const vide = corps.replace(ONGLETS_REGLAGES.join(' '), '').replace(/Réglages/g, '').trim().length < 20;
    out(`Réglages › ${o}`, erreurs.length === avant && !vide, erreurs.slice(avant).join(' | ') || (vide ? 'panneau vide' : ''));
  }
  out('les réglages de l’écran du hall sont là', /Écran d'affichage du hall/.test(await texte(page.locator('.modal'))));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // --- l'écran du hall s'ouvre et se ferme
  await page.click('button:has-text("Planning")'); await page.waitForTimeout(400);
  await page.click('button:has-text("Actions")'); await page.waitForTimeout(300);
  await page.click("button:has-text(\"Écran d'affichage\")"); await page.waitForTimeout(1000);
  out('l’écran du hall s’ouvre', await page.locator('.display').count() === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  out('et se referme', await page.locator('.display').count() === 0);

  // --- la fiche du jour s'imprime
  await page.click('button:has-text("Actions")'); await page.waitForTimeout(300);
  await page.click('button:has-text("Fiche du jour")'); await page.waitForTimeout(900);
  out('la fiche du jour s’affiche', await page.locator('.print-layer, .sheet-page').count() >= 1);
  await page.click('.print-toolbar button:has-text("Fermer")').catch(() => {});

  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();
  process.exit(bilan('02-ecrans') === 0 && erreurs.length === 0 ? 0 : 1);
})();
