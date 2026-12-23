// Les deux postes et le dossier partagé.
//
// Le fichier du Drive vit ici, dans Node, et les deux pages y accèdent chacune par son
// pont : elles ont des stockages locaux séparés, comme deux vrais ordinateurs. On
// vérifie que ce que Katell enregistre arrive chez Pierre, et qu'une modification
// simultanée ne s'écrase pas en silence.
const { out, bilan, chromium, texte } = require('./outils.cjs');

// Le dossier partagé, tel que le voit le logiciel.
const dossier = {
  chemin: 'C:/Drive/Planning des salles',
  fichier: null,          // { data, rev, savedAt, savedBy }
  sauvegardes: [],
  pdfs: [],
};

const PONT = `
  window.salleplanFS = {
    isElectron: true,
    getConfig: async () => ({ dataDir: await window.__chemin(), localDir: await window.__chemin(), shared: true }),
    readData: async () => window.__lire(),
    writeData: async (p) => window.__ecrire(p),
    stat: async () => window.__stat(),
    presence: async () => ({ ok: true, others: [] }),
    backup: async (b) => window.__sauvegarde(b),
    canArchive: async () => true,
    getArchiveDir: async () => (await window.__chemin()) + '/Archives',
    archivePdf: async (nom, sous) => window.__pdf((sous || '') + '/' + nom + '.pdf'),
  };
`;

(async () => {
  const base = process.argv[2];
  const navigateur = await chromium.launch({ args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
  const erreurs = [];

  // Chaque poste a son propre contexte : son propre stockage, comme un autre ordinateur.
  const poste = async (profil) => {
    const ctx = await navigateur.newContext({ viewport: { width: 1400, height: 900 } });
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    p.on('pageerror', (e) => erreurs.push(profil + ' : ' + e.message.split('\n')[0]));
    await p.exposeFunction('__chemin', () => dossier.chemin);
    await p.exposeFunction('__lire', () => (dossier.fichier
      ? { ok: true, exists: true, ...JSON.parse(JSON.stringify(dossier.fichier)) }
      : { ok: true, exists: false }));
    await p.exposeFunction('__stat', () => ({ ok: true, exists: !!dossier.fichier, rev: dossier.fichier ? dossier.fichier.rev : 0, savedAt: dossier.fichier ? dossier.fichier.savedAt : '' }));
    await p.exposeFunction('__ecrire', (p2) => {
      const actuel = dossier.fichier ? dossier.fichier.rev : 0;
      // même règle que le vrai logiciel : on refuse d'écraser ce qu'on n'a pas lu
      if (!p2.force && (p2.baseRev || 0) !== actuel) return { ok: false, conflict: true, rev: actuel, savedBy: dossier.fichier && dossier.fichier.savedBy };
      dossier.fichier = { data: p2.data, rev: actuel + 1, savedAt: new Date().toISOString(), savedBy: p2.actor || '' };
      return { ok: true, rev: dossier.fichier.rev, savedAt: dossier.fichier.savedAt };
    });
    await p.exposeFunction('__sauvegarde', (b) => { dossier.sauvegardes.push(b); return { ok: true }; });
  await p.exposeFunction('__pdf', (n) => { dossier.pdfs.push(n); return { ok: true, path: dossier.chemin + '/Archives/' + n }; });
    await p.addInitScript(PONT);
    await p.goto(base + '/index.html');
    await p.click(`button:has-text("${profil}")`, { timeout: 2500 }).catch(() => {});
    await p.waitForSelector('.grid-table');
    await p.waitForTimeout(1500);
    return { ctx, page: p };
  };

  // ───────── Katell saisit une réservation
  const K = await poste('Katell');
  out('le poste de Katell reconnaît un dossier partagé', /Drive|partagé|☁/i.test(await texte(K.page.locator('body'))), dossier.chemin);
  out('le dossier partagé contient maintenant le planning', !!dossier.fichier, 'révision ' + (dossier.fichier ? dossier.fichier.rev : 0));

  // Katell saisit vraiment, par le formulaire : c'est le seul chemin qui prouve
  // que la chaîne écran → enregistrement → dossier partagé fonctionne.
  const nom = 'RESIDENCE SYNCHRO';
  const revAvant = dossier.fichier ? dossier.fichier.rev : 0;
  const jour = await K.page.evaluate(() => { const j = new Date(); j.setDate(j.getDate() + 5); return j.toISOString().slice(0, 10); });

  await K.page.click('button:has-text("+ Réserver")'); await K.page.waitForTimeout(400);
  const entree = K.page.locator('.pop button').first();
  if (await entree.count()) { await entree.click(); await K.page.waitForTimeout(600); }
  const form = K.page.locator('.modal').first();
  await form.locator('input[placeholder^="Ex. Copropriété"]').fill(nom);
  const dateK = form.locator('input[type=date]').first();
  await dateK.fill(jour); await dateK.blur();
  const hK = form.locator('input[placeholder="HH:MM"]');
  await hK.nth(0).fill('09:00'); await hK.nth(0).blur();
  await hK.nth(1).fill('12:00'); await hK.nth(1).blur();
  await K.page.waitForTimeout(400);
  await form.locator('button.btn-primary').last().click();
  await K.page.waitForTimeout(2800);

  out('la réservation de Katell est bien enregistrée chez elle',
    await K.page.evaluate((n) => JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]').some((b) => b.customName === n), nom));
  out('et elle part dans le dossier partagé',
    !!dossier.fichier && JSON.stringify(dossier.fichier.data).includes(nom),
    'révision ' + revAvant + ' → ' + (dossier.fichier ? dossier.fichier.rev : 0));

  // ───────── Pierre ouvre son poste : il n'a jamais vu cette réservation
  const P = await poste('Pierre');
  const chezPierre = await P.page.evaluate((n) =>
    JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]').some((b) => b.customName === n), nom);
  out('le poste de Pierre reçoit la réservation de Katell', chezPierre);
  out('et il la voit dans son planning', new RegExp(nom.slice(0, 7), 'i').test(await texte(P.page.locator('body'))));

  // ───────── une écriture concurrente ne s'écrase pas en silence
  const refus = await P.page.evaluate(() => window.__ecrire({ data: { Booking: [] }, baseRev: 0, actor: 'Test' }));
  out('écrire sans avoir lu la dernière version est refusé', refus.ok === false && refus.conflict === true, JSON.stringify(refus));
  out('et le planning partagé est intact', JSON.stringify(dossier.fichier.data).includes(nom));

  // ───────── la sauvegarde quotidienne
  out('une sauvegarde datée est déposée dans le dossier', dossier.sauvegardes.length >= 1, dossier.sauvegardes.length + ' sauvegarde(s)');

  // ───────── l'archivage des PDF
  await P.page.click('button:has-text("Relevés de frais")'); await P.page.waitForTimeout(600);
  await P.page.click('button[role=tab]:has-text("À facturer")'); await P.page.waitForTimeout(700);
  const ligne = P.page.locator('tr', { hasText: nom }).first();
  out('la copropriété de Katell attend un relevé chez Pierre', await ligne.count() === 1);
  if (await ligne.count()) {
    await ligne.locator('button:has-text("Créer le relevé")').click();
    await P.page.waitForTimeout(1800);
    // l'aperçu s'ouvre : c'est de là qu'on archive
    const archiver = P.page.locator('button:has-text("Archiver le PDF")').first();
    out('l’aperçu propose d’archiver le PDF', await archiver.count() === 1);
    if (await archiver.count()) { await archiver.click(); await P.page.waitForTimeout(1200); }
    out('le PDF est archivé par année puis par type',
      dossier.pdfs.some((x) => /20\d\d/.test(x) && /Copropri/i.test(x)),
      dossier.pdfs.join(' | ') || 'aucun PDF archivé');
  }

  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();
  process.exit(bilan('07-deux-postes') === 0 && erreurs.length === 0 ? 0 : 1);
})();
