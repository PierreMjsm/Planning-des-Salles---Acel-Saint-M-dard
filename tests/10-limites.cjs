// Saisies limites et pannes : ce qu'un utilisateur finit toujours par faire.
// Champs vides, doublons, accents, dates impossibles, montants à virgule ou négatifs,
// double-clic, fichier de données abîmé, absent ou énorme, sauvegarde et restauration.
const { ouvrir, out, bilan, texte, chromium } = require('./outils.cjs');

// Une épreuve qui se casse ne doit pas emporter les autres : c'est un audit.
async function essai(libelle, fn) {
  try { await fn(); }
  catch (e) { out(libelle, false, 'le test lui-même s’est interrompu : ' + String(e.message || e).split('\n')[0].slice(0, 90)); }
}

const compte = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]').length);

const ouvrirFormulaire = async (page) => {
  await page.click('button:has-text("+ Réserver")'); await page.waitForTimeout(400);
  const e = page.locator('.pop button').first();
  if (await e.count()) { await e.click(); await page.waitForTimeout(600); }
  return page.locator('.modal').first();
};
const remplirHeures = async (form, d, f) => {
  const h = form.locator('input[placeholder="HH:MM"]');
  await h.nth(0).fill(d); await h.nth(0).blur();
  await h.nth(1).fill(f); await h.nth(1).blur();
};
const enregistrer = (form) => form.locator('button.btn-primary').last().click();

(async () => {
  const base = process.argv[2];
  const { navigateur, page, erreurs } = await ouvrir(base, { viewport: { width: 1500, height: 900 }, profil: 'Pierre' });
  await page.waitForTimeout(1400);

  // ───────── enregistrer sans rien remplir
  await essai('épreuve « formulaire vide »', async () => {
    const avant = await compte(page);
    const form = await ouvrirFormulaire(page);
    await enregistrer(form); await page.waitForTimeout(700);
    const msg = await texte(page.locator('.modal')).catch(() => '');
    out('un formulaire vide est refusé, avec une explication',
      await compte(page) === avant && /choisis|indiquez|obligatoire|nom|salle|horaire|manque/i.test(msg),
      (msg.match(/[^|]{0,70}(choisis|indiquez|obligatoire|manque)[^|]{0,30}/i) || [''])[0].trim() || 'aucun message');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  });

  // ───────── une date impossible
  await essai('épreuve « date impossible »', async () => {
    const avant = await compte(page);
    const form = await ouvrirFormulaire(page);
    await form.locator('input[placeholder^="Ex. Copropriété"]').fill('Date impossible');
    // Le champ est un vrai sélecteur de date : taper « 31/02 » y est impossible.
    // On force donc la valeur comme le ferait un collage, pour voir si le logiciel filtre.
    const d = form.locator('input[type=date]').first();
    const refuseParLeChamp = await d.evaluate((el) => {
      const poser = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      poser.call(el, '2027-02-31');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value === '';
    });
    await page.waitForTimeout(300);
    await remplirHeures(form, '10:00', '12:00');
    await enregistrer(form); await page.waitForTimeout(800);
    const mauvaise = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]')
      .some((b) => String(b.startDate).includes('02-31') || String(b.startDate) === 'Invalid Date' || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.startDate || '2000-01-01'))));
    out('le 31 février n’entre pas dans les données', !mauvaise,
      (refuseParLeChamp ? 'le champ date le refuse lui-même ; ' : '') + 'réservations ' + avant + ' → ' + await compte(page));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  });

  // ───────── une heure de fin avant l'heure de début
  await essai('épreuve « heures inversées »', async () => {
    const avant = await compte(page);
    const form = await ouvrirFormulaire(page);
    await form.locator('input[placeholder^="Ex. Copropriété"]').fill('Heures inversées');
    await remplirHeures(form, '20:00', '18:00');
    await page.waitForTimeout(400);
    const msg = await texte(form);
    await enregistrer(form); await page.waitForTimeout(700);
    const enregistree = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]')
      .find((b) => b.customName === 'Heures inversées'));
    out('une fin avant le début est refusée ou corrigée',
      !enregistree || enregistree.end > enregistree.start,
      enregistree ? `enregistrée ${enregistree.start}–${enregistree.end}` : 'refusée : ' + (msg.match(/[^|]{0,60}(après|avant|horaire)[^|]{0,20}/i) || [''])[0].trim());
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  });

  // ───────── accents, apostrophes et nom très long
  await essai('épreuve « accents et nom long »', async () => {
    const long = 'Copropriété de l’Hôtel-Dieu ' + 'é'.repeat(260);
    const form = await ouvrirFormulaire(page);
    await form.locator('input[placeholder^="Ex. Copropriété"]').fill(long);
    await remplirHeures(form, '14:00', '16:00');
    await enregistrer(form); await page.waitForTimeout(900);
    const b = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]').slice(-1)[0]);
    out('les accents et apostrophes sont gardés tels quels', b && /Copropriété de l’Hôtel-Dieu/.test(b.customName || ''), (b && (b.customName || '').slice(0, 40)) || '');
    const casse = await page.evaluate(() => {
      const t = document.querySelector('.grid-table');
      return t ? t.scrollWidth <= document.querySelector('.planner-scroll').scrollWidth + 4 : true;
    });
    out('un nom très long ne casse pas la mise en page', casse);
  });

  // ───────── double-clic sur Enregistrer
  await essai('épreuve « double-clic »', async () => {
    const avant = await compte(page);
    const form = await ouvrirFormulaire(page);
    await form.locator('input[placeholder^="Ex. Copropriété"]').fill('Double clic');
    await remplirHeures(form, '09:00', '10:00');
    const b = form.locator('button.btn-primary').last();
    await b.click({ clickCount: 2, delay: 40 }).catch(() => {});
    await page.waitForTimeout(1200);
    const n = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Booking') || '[]').filter((x) => x.customName === 'Double clic').length);
    out('un double-clic n’enregistre qu’une seule fois', n <= 1, n + ' réservation(s) créée(s)');
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    out('et le compte des réservations suit', await compte(page) === avant + n);
  });

  // ───────── montants : virgule et valeur négative
  await essai('épreuve « montants »', async () => {
    await page.click('button:has-text("Réglages")'); await page.waitForTimeout(800);
    const prix = page.locator('.modal input[placeholder="Tarif"]').first();
    const dejala = await prix.count();
    if (dejala) {
      await prix.fill('26,20'); await prix.blur(); await page.waitForTimeout(500);
      const v1 = await page.evaluate(() => Number(JSON.parse(localStorage.getItem('salleplan.db.Room'))[0].rate));
      out('un prix écrit avec une virgule donne bien 26,20', Math.abs(Number(v1) - 26.2) < 0.001, 'enregistré : ' + v1);
      await prix.fill('-15'); await prix.blur(); await page.waitForTimeout(500);
      const v2 = await page.evaluate(() => Number(JSON.parse(localStorage.getItem('salleplan.db.Room'))[0].rate));
      out('un prix négatif est refusé ou ramené à zéro', v2 >= 0, 'enregistré : ' + v2);
      await prix.fill('1 000'); await prix.blur(); await page.waitForTimeout(500);
      const v3 = await page.evaluate(() => JSON.parse(localStorage.getItem('salleplan.db.Room'))[0].rate);
      out('un prix écrit « 1 000 » vaut bien mille euros', Math.abs(Number(v3) - 1000) < 0.001, 'enregistré : ' + JSON.stringify(v3));
      // un refus doit se voir, pas se deviner
      await prix.fill('-15'); await prix.blur(); await page.waitForTimeout(500);
      const refus = await texte(page.locator('.modal'));
      out('le refus d’un montant négatif est expliqué à l’écran', /négatif/i.test(refus),
        (refus.match(/[^|]{0,40}négatif[^|]{0,30}/i) || [''])[0].trim() || 'aucun message');
      await prix.fill('abc'); await prix.blur(); await page.waitForTimeout(500);
      const refus2 = await texte(page.locator('.modal'));
      out('une saisie qui n’est pas un nombre est signalée', /n'est pas un nombre|pas un nombre/i.test(refus2),
        (refus2.match(/[^|]{0,30}pas un nombre[^|]{0,10}/i) || [''])[0].trim() || 'aucun message');
    }
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  });

  console.log('erreurs JavaScript :', erreurs.join(' | ') || 'aucune');
  await navigateur.close();

  // ───────── le fichier du dossier partagé : abîmé, tronqué, énorme, absent
  const PONT = (contenu) => `
    window.__fichier = ${JSON.stringify(contenu)};
    window.salleplanFS = {
      isElectron: true,
      getConfig: async () => ({ dataDir: 'C:/Drive', localDir: 'C:/Drive', shared: true }),
      readData: async () => (window.__fichier === null ? { ok: true, exists: false } : window.__fichier),
      writeData: async (p) => ({ ok: true, rev: 1, savedAt: new Date().toISOString() }),
      stat: async () => ({ ok: true, exists: window.__fichier !== null, rev: 1 }),
      presence: async () => ({ ok: true, others: [] }), backup: async () => ({ ok: true }),
      canArchive: async () => false,
    };`;

  const cas = [
    ['un fichier de données vide', { ok: true, exists: true, data: null, rev: 1 }],
    ['un fichier abîmé (texte au lieu de données)', { ok: true, exists: true, data: 'ceci n\'est pas un planning', rev: 1 }],
    ['une table de salles absente', { ok: true, exists: true, data: { Booking: [{ id: 'x', schoolYear: 2026, roomId: 'r1', startDate: '2026-09-01', endDate: '2026-09-01', start: '09:00', end: '10:00', status: 'confirme' }], Room: null, Association: [] }, rev: 1 }],
    // Une seule fiche abîmée ne doit pas emporter le logiciel entier.
    ['une réservation sans date de début', { ok: true, exists: true, data: { Booking: [{ id: 'x', roomId: 'r1' }], Room: [{ id: 'r1', name: 'Salle', rate: 10 }], Association: [] }, rev: 1 }],
    ['une réservation avec une date illisible', { ok: true, exists: true, data: { Booking: [{ id: 'x', roomId: 'r1', startDate: 'bientôt', endDate: 'bientôt', start: '09:00', end: '10:00' }], Room: [{ id: 'r1', name: 'Salle', rate: 10 }], Association: [] }, rev: 1 }],
    ['un fichier absent', null],
    ['une lecture en erreur', { ok: false, error: 'EBUSY' }],
  ];
  for (const [libelle, contenu] of cas) {
    const nav = await chromium.launch({ args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
    const p = await (await nav.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
    await p.addInitScript(PONT(contenu));
    await p.goto(base + '/index.html');
    await p.click('button:has-text("Pierre")', { timeout: 3000 }).catch(() => {});
    const ouvert = await p.waitForSelector('.grid-table', { timeout: 8000 }).then(() => true).catch(() => false);
    out(`${libelle} : le logiciel s’ouvre quand même`, ouvert && errs.length === 0, errs.join(' | ') || (ouvert ? '' : 'écran vide'));
    await nav.close();
  }

  // ───────── un très gros fichier (dix ans de planning)
  {
    const gros = { Booking: [], Room: [], Association: [] };
    for (let i = 1; i <= 12; i++) gros.Room.push({ id: 'r' + i, name: 'Salle ' + i, rate: 26.2, capacity: 20, order: i });
    for (let i = 0; i < 30000; i++) gros.Booking.push({ id: 'b' + i, schoolYear: 2026, customName: 'Essai ' + i, payerKind: 'copro',
      roomId: 'r' + (1 + (i % 12)), startDate: '2026-09-01', endDate: '2026-09-01', start: '09:00', end: '10:00', status: 'confirme', paymentStatus: 'unpaid' });
    const nav = await chromium.launch({ args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
    const p = await (await nav.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
    await p.addInitScript(PONT({ ok: true, exists: true, data: gros, rev: 1 }));
    const debut = Date.now();
    await p.goto(base + '/index.html');
    await p.click('button:has-text("Pierre")', { timeout: 3000 }).catch(() => {});
    const ouvert = await p.waitForSelector('.grid-table', { timeout: 60000 }).then(() => true).catch(() => false);
    const duree = Date.now() - debut;
    out('30 000 réservations : le logiciel s’ouvre', ouvert && errs.length === 0, `${(duree / 1000).toFixed(1)} s` + (errs.length ? ' — ' + errs[0] : ''));
    out('et il s’ouvre en moins de quinze secondes', duree < 15000, `${(duree / 1000).toFixed(1)} s`);
    await nav.close();
  }


  // ───────── un relevé à 0 € doit prévenir, et nommer les salles sans tarif
  {
    const nav = await chromium.launch({ args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
    const p = await (await nav.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
    p.setDefaultTimeout(9000);
    await p.goto(base + '/index.html');
    await p.click('button:has-text("Pierre")', { timeout: 3000 }).catch(() => {});
    await p.waitForSelector('.grid-table');
    await p.evaluate(() => {
      const salles = JSON.parse(localStorage.getItem('salleplan.db.Room'));
      const assos = JSON.parse(localStorage.getItem('salleplan.db.Association'));
      salles[0].rate = 0; salles[0].rateWeekend = null; salles[0].rateExternal = null;
      localStorage.setItem('salleplan.db.Room', JSON.stringify(salles));
      localStorage.setItem('salleplan.db.Booking', JSON.stringify([{ id: 'z', schoolYear: 2026,
        associationId: assos[5].id, roomId: salles[0].id, startDate: '2026-10-05', endDate: '2026-10-05',
        start: '18:00', end: '20:00', status: 'confirme', paymentStatus: 'unpaid' }]));
    });
    await p.reload(); await p.waitForSelector('.grid-table'); await p.waitForTimeout(1200);
    await p.click('button:has-text("Relevés de frais")'); await p.waitForTimeout(700);
    await p.click('button[role=tab]:has-text("À facturer")'); await p.waitForTimeout(900);
    await p.locator('tbody tr').first().locator('button:has-text("Préparer le relevé")').click();
    await p.waitForTimeout(1800);
    const vu = await texte(p.locator('.app-main'));
    out('un relevé à 0 € est signalé avant la création', /relevé est à 0/i.test(vu),
      (vu.match(/[^|]{0,20}relevé est à 0[^|]{0,110}/i) || [''])[0].trim() || 'aucun avertissement');
    out('et l’avertissement nomme la salle sans tarif', /Aucun tarif n'est renseigné pour/.test(vu),
      (vu.match(/Aucun tarif n'est renseigné pour[^|]{0,60}/) || [''])[0]);
    await nav.close();
  }

  process.exit(bilan('10-limites') === 0 ? 0 : 1);
})();
