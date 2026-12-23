// Le chemin de l'argent : facturer, encaisser, et que le planning, le registre et le
// contrôle des paiements disent tous la même chose. Plus l'annulation, qui doit
// pouvoir revenir en arrière sans rien effacer d'autre.
const { out, bilan, ouvrir, semer, texte } = require('./outils.cjs');

(async () => {
  const { navigateur, page, erreurs } = await ouvrir(process.argv[2]);

  const d = await semer(page, (rooms, assocs, set) => {
    const j = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    rooms[0].copropPrice = 480;
    set('Room', rooms);
    set('Booking', [
      { id: 'c1', schoolYear: 2026, associationId: '', customName: 'Copropriété ESSAI', payerKind: 'copro', roomId: rooms[0].id, startDate: j(-4), endDate: j(-4), start: '09:00', end: '18:00', status: 'confirme', paymentStatus: 'unpaid' },
    ]);
    return { salle: rooms[0].name, jour: j(-4) };
  });

  // --- 1. depuis le planning, le lien mène à « À facturer »
  await page.fill('input[aria-label="Rechercher partout"]', 'ESSAI');
  await page.waitForTimeout(600);
  await page.click('.card button:has-text("ESSAI")');
  await page.waitForTimeout(800);
  out('la recherche globale trouve la réservation', await page.locator('.modal').count() === 1);
  out('le lien « Facturer » est présent', await page.locator('.modal button:has-text("Facturer")').count() >= 1);
  await page.click('.modal button:has-text("Facturer")');
  await page.waitForTimeout(900);
  out('il ouvre l’onglet « À facturer »', await page.locator('[role=tab][aria-selected=true]:has-text("À facturer")').count() === 1);

  // --- 2. création du relevé
  const montant = await page.locator('tr', { hasText: 'ESSAI' }).first().locator('input').first().inputValue();
  out('le montant proposé est le prix fixe de la salle', montant === '480', montant);
  await page.click('tr:has-text("ESSAI") button:has-text("Créer le relevé")');
  await page.waitForTimeout(1200);
  await page.click('.print-toolbar button:has-text("Fermer")').catch(() => {});
  await page.waitForTimeout(500);
  const factures = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Invoice') || '[]'));
  out('le relevé est créé', factures.length === 1, String(factures.length));
  out('il porte un numéro', !!(factures[0] || {}).number, (factures[0] || {}).number);
  out('il vaut 480 €', (factures[0] || {}).total === 480, String((factures[0] || {}).total));
  out('il n’est pas encore encaissé', !((factures[0] || {}).amountPaid > 0));
  out('il couvre la séance', ((factures[0] || {}).sourceIds || []).length === 1);

  // --- 3. marquer payé dans le planning propose d'encaisser le relevé
  await page.click('button:has-text("Planning")'); await page.waitForTimeout(500);
  await page.fill('input[aria-label="Rechercher partout"]', 'ESSAI');
  await page.waitForTimeout(600);
  await page.click('.card button:has-text("ESSAI")');
  await page.waitForTimeout(700);
  out('le lien affiche maintenant le numéro du relevé', await page.locator('.modal button:has-text("Relevé ' + factures[0].number + '")').count() === 1);
  await page.click('.modal button:has-text("Plus")'); await page.waitForTimeout(300);
  await page.click('.pop button:has-text("Marquer payé")'); await page.waitForTimeout(700);
  const dialogue = page.locator('.overlay .modal').filter({ hasText: 'reste à encaisser' });
  out('le logiciel propose d’encaisser le relevé', await dialogue.count() === 1);
  await dialogue.locator('button:has-text("Confirmer")').click();
  await page.waitForTimeout(900);

  const apres = await page.evaluate(() => ({
    facture: JSON.parse(localStorage.getItem('salleplan.db.Invoice') || '[]')[0],
    resa: JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]').find((b) => b.id === 'c1'),
  }));
  out('le relevé est encaissé', apres.facture.amountPaid >= apres.facture.total, `${apres.facture.amountPaid} / ${apres.facture.total}`);
  out('la réservation est payée dans le planning', apres.resa.paymentStatus === 'paid', apres.resa.paymentStatus);

  // --- 4. l'annulation revient en arrière
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const avantZ = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Invoice') || '[]').length);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(900);
  const apresZ = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Invoice') || '[]').length);
  out('Ctrl+Z ne fait pas disparaître le relevé', apresZ === avantZ, `${avantZ} → ${apresZ}`);

  // --- 5. le contrôle des paiements dit la même chose, des deux côtés
  for (const [page_, onglet] of [['Relevés de frais', 'Contrôle des paiements'], ['À traiter', 'À encaisser']]) {
    await page.click(`button:has-text("${page_}")`); await page.waitForTimeout(600);
    await page.click(`.seg button:has-text("${onglet}"), button[role=tab]:has-text("${onglet}")`).catch(() => {});
    await page.waitForTimeout(800);
    // on avance jusqu'à la période de la séance
    let vu = false;
    for (let i = 0; i < 7; i++) {
      if (/ESSAI/.test(await texte(page.locator('.app-main')))) { vu = true; break; }
      const suivant = page.locator('button[aria-label="Période suivante"]');
      if (await suivant.count() === 0) break;
      await suivant.click(); await page.waitForTimeout(400);
    }
    out(`${page_} › ${onglet} : la copropriété y figure`, vu);
    if (vu) out(`${page_} › ${onglet} : elle est marquée réglée`, /ESSAI.{0,120}régl/i.test(await texte(page.locator('.app-main'))));
  }

  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();
  process.exit(bilan('03-paiements') === 0 && erreurs.length === 0 ? 0 : 1);
})();
