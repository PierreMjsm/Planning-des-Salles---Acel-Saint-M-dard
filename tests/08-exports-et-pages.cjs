// Ce que le logiciel sort de lui-même (CSV, agenda, impressions) et les pages
// qu'aucun autre test n'ouvrait : tableau de bord, locataires, conventions, récurrences.
const { ouvrir, semer, out, bilan, texte } = require('./outils.cjs');

(async () => {
  const { navigateur, page, erreurs } = await ouvrir(process.argv[2], { profil: 'Pierre' });

  await semer(page, `(rooms, assocs, set) => {
    const j = new Date(); const iso = (d) => d.toISOString().slice(0, 10);
    const hier = new Date(j); hier.setDate(j.getDate() - 10);
    set('Booking', [
      { id: 'b1', schoolYear: 2026, associationId: assocs[0].id, roomId: rooms[0].id,
        startDate: iso(hier), endDate: iso(hier), start: '18:00', end: '20:00', status: 'confirme', paymentStatus: 'unpaid' },
      { id: 'b2', schoolYear: 2026, associationId: '', customName: 'Résidence du Parc', payerKind: 'copro',
        roomId: rooms[1].id, startDate: iso(j), endDate: iso(j), start: '14:00', end: '18:00', status: 'confirme', paymentStatus: 'unpaid' },
    ]);
    set('Association', assocs.map((a, i) => (i === 0
      // fiche remise mais jamais rendue : c'est elle qu'il faut relancer
      ? { ...a, isTenant: true, conventionSentAt: iso(hier), conventionReceivedAt: '', contactEmail: 'contact@exemple.fr' }
      : i === 1 ? { ...a, isTenant: true, conventionSentAt: iso(hier), conventionReceivedAt: iso(j) } : a)));
    const o = JSON.parse(localStorage.getItem('salleplan.db.OrganisationSettings') || '[]');
    const base = o[0] || { id: 'org' };
    set('OrganisationSettings', [{ ...base, convention: { ...(base.convention || {}), returnDeadline: iso(hier) } }]);
  }`);

  // ───────── les téléchargements
  const telecharges = [];
  page.on('download', (d) => telecharges.push(d.suggestedFilename()));

  // Les exports sont dans le menu « Actions » du planning : il faut l'ouvrir à chaque fois.
  const exporter = async (bouton) => {
    await page.click('button:has-text("Actions")'); await page.waitForTimeout(400);
    const b = page.locator(`.pop button:has-text("${bouton}")`).first();
    if (!(await b.count())) return false;
    const avant = telecharges.length;
    await b.click(); await page.waitForTimeout(1800);
    return telecharges.length > avant ? telecharges[telecharges.length - 1] : false;
  };

  await page.click('button:has-text("Planning")'); await page.waitForTimeout(500);
  const csv = await exporter('Excel (CSV)');
  out('l’export Excel du planning produit un fichier', !!csv, csv || 'aucun fichier');
  const ical = await exporter('Agenda (iCal)');
  out('l’agenda pour Outlook se télécharge', !!ical, ical || 'aucun fichier');

  // ───────── le tableau de bord
  await page.click('button:has-text("Tableau de bord")'); await page.waitForTimeout(900);
  const bord = await texte(page.locator('.app-main'));
  out('le tableau de bord s’ouvre sans erreur', bord.length > 80);
  out('il annonce ce qui attend un relevé', /facturer|relevé|impayé|encaisser/i.test(bord), (bord.match(/[^|]{0,50}(facturer|encaisser)[^|]{0,30}/i) || [''])[0].trim());
  out('il donne au moins un chiffre', /\d/.test(bord));

  // ───────── les locataires et leurs conventions
  const ongletLoc = page.locator('button[role=tab]:has-text("Associations locataires")').first();
  if (await ongletLoc.count()) {
    await ongletLoc.click(); await page.waitForTimeout(900);
    const loc = await texte(page.locator('.app-main'));
    out('la liste des locataires s’affiche', loc.length > 60);
    out('la liste nomme les associations locataires', /[A-Z]/.test(loc) && loc.length > 100);
    await page.click('button[role=tab]:has-text("Conventions")'); await page.waitForTimeout(900);
    const conv = await texte(page.locator('.app-main'));
    out('le suivi des conventions compte celles qui sont rendues',
      /rendue\(s\)/.test(conv), (conv.match(/\d+ \/ \d+ rendue\(s\)/) || [''])[0]);
    out('et il signale celle qui est en retard',
      /en retard sur le/.test(conv), (conv.match(/\d+ en retard sur le [^|]{0,14}/) || [''])[0]);
  }

  // ───────── l'historique : on fait une vraie saisie, puis on vérifie qu'elle y figure
  const marque = 'TRACE HISTORIQUE';
  await page.click('button:has-text("Planning")'); await page.waitForTimeout(500);
  await page.click('button:has-text("+ Réserver")'); await page.waitForTimeout(400);
  await page.locator('.pop button').first().click(); await page.waitForTimeout(700);
  const form = page.locator('.modal').first();
  await form.locator('input[placeholder^="Ex. Copropriété"]').fill(marque);
  const hh = form.locator('input[placeholder="HH:MM"]');
  await hh.nth(0).fill('09:00'); await hh.nth(0).blur();
  await hh.nth(1).fill('11:00'); await hh.nth(1).blur();
  await page.waitForTimeout(400);
  await form.locator('button.btn-primary').last().click();
  await page.waitForTimeout(1200);

  await page.click('button:has-text("Historique")'); await page.waitForTimeout(1000);
  const hist = await texte(page.locator('.app-main'));
  out('l’historique s’ouvre sans erreur', hist.length > 60);
  out('la saisie qu’on vient de faire y est inscrite', new RegExp(marque, 'i').test(hist),
    (hist.match(new RegExp('[^|]{0,70}' + marque + '[^|]{0,20}', 'i')) || [''])[0].trim());
  out('et l’historique l’attribue au bon poste', /Pierre/.test((hist.match(new RegExp('[^|]{0,40}' + marque, 'i')) || [''])[0]), (hist.match(new RegExp('[^|]{0,40}' + marque, 'i')) || [''])[0].trim());

  // ───────── le dossier : les documents remis aux associations
  await page.click('button:has-text("Dossier")'); await page.waitForTimeout(900);
  const dossier = await texte(page.locator('.app-main'));
  out('la page Dossier s’ouvre sans erreur', dossier.length > 60);
  out('elle mène aux documents à remettre', /convention|fiche|courrier|document|imprimer/i.test(dossier));

  // ───────── l'agenda (iCal) pour Outlook
  // ───────── les mises en page d'impression existent
  const impression = await page.evaluate(async () => {
    let n = 0;
    for (const f of [...document.styleSheets]) {
      try { for (const r of f.cssRules) if (r.conditionText && /print/.test(r.conditionText)) n++; }
      catch (e) { // feuille que le script ne peut pas lire : on la relit par le réseau
        if (f.href) { try { n += ((await (await fetch(f.href)).text()).match(/@media[^{]*print/g) || []).length; } catch (e2) { /* hors ligne */ } }
      }
    }
    return n;
  });
  out('des règles d’impression sont prévues', impression > 0, impression + ' bloc(s) @media print');

  console.log('fichiers produits :', telecharges.join(', ') || 'aucun');
  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();
  process.exit(bilan('08-exports-et-pages') === 0 && erreurs.length === 0 ? 0 : 1);
})();
