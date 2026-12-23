// Le tarif par association et les bulles explicatives : ce que l'utilisateur doit
// pouvoir comprendre sans moi.
const { out, bilan } = require('./outils.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_DIR || '/opt/npm-tools/node_modules/playwright');


(async () => {
  const b = await chromium.launch({ args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
  const p = await (await b.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
  p.setDefaultTimeout(9000); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
  await p.goto(process.argv[2] + '/index.html');
  await p.click('button:has-text("Katell")', { timeout: 1500 }).catch(() => {});
  await p.waitForSelector('.grid-table');

  const seed = await p.evaluate(() => {
    const d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    const rooms = JSON.parse(localStorage.getItem('salleplan.db.Room'));
    rooms[0].rate = 30; rooms[0].rateWeekend = 40; rooms[0].rateExternal = 50;
    localStorage.setItem('salleplan.db.Room', JSON.stringify(rooms));
    const as = JSON.parse(localStorage.getItem('salleplan.db.Association'));
    const mine = as.filter((a) => a.schoolYear === 2026);
    // samedi prochain, pour une séance de 4 h
    const sam = (() => { const x = new Date(); x.setDate(x.getDate() - ((x.getDay() + 1) % 7) - 7); return x.toISOString().slice(0, 10); })();
    const lun = (() => { const x = new Date(); x.setDate(x.getDate() - ((x.getDay() + 6) % 7) - 7); return x.toISOString().slice(0, 10); })();
    localStorage.setItem('salleplan.db.Booking', JSON.stringify([
      { id: 'l1', schoolYear: 2026, associationId: mine[0].id, roomId: rooms[0].id, startDate: lun, endDate: lun, start: '18:00', end: '20:00', status: 'confirme', paymentStatus: 'unpaid' },
      { id: 's1', schoolYear: 2026, associationId: mine[0].id, roomId: rooms[0].id, startDate: sam, endDate: sam, start: '14:00', end: '18:00', status: 'confirme', paymentStatus: 'unpaid' },
      // une demande en attente, pour vérifier les pastilles de statut
      { id: 'att', schoolYear: 2026, associationId: mine[1].id, roomId: rooms[1].id, startDate: lun, endDate: lun, start: '10:00', end: '11:00', status: 'a_confirmer', paymentStatus: 'unpaid' },
    ]));
    localStorage.setItem('salleplan.db.RecurringBooking', '[]'); localStorage.setItem('salleplan.db.Stage', '[]'); localStorage.setItem('salleplan.db.Invoice', '[]');
    return { salle: rooms[0].name, asso: mine[0].name, lun, sam };
  });
  await p.reload(); await p.waitForSelector('.grid-table');

  // --- 1. le réglage existe et le coefficient a disparu
  await p.click('button[title*="Réglages"], button:has-text("Réglages")');
  await p.waitForSelector('.modal');
  await p.click('.modal .seg button:text-is("Associations")');
  await p.waitForTimeout(400);
  const reg = await p.locator('.modal').innerText();
  out('le champ « Tarif €/h » remplace le coefficient', /Tarif €\/h/.test(reg) && !/Coef %/.test(reg));
  const bulle = await p.locator('.modal span[title*="Prix convenu"]').first().getAttribute('title');
  out('il porte une bulle explicative', /par heure/.test(bulle || ''), (bulle || '').slice(0, 80));

  // --- 2. le tableau « ce que paiera X » apparaît
  const ligne = p.locator('.modal div').filter({ hasText: seed.asso }).first();
  await p.locator('.modal input[value="' + seed.asso + '"]').locator('xpath=../..').locator('button:has-text("Relevé de frais")').click();
  await p.waitForTimeout(500);
  const panneau = (await p.locator('.modal').innerText()).replace(/\s+/g, ' ');
  out('le logiciel montre ce que paiera l\'association', new RegExp('Ce que paiera ' + seed.asso).test(panneau), (panneau.match(/Ce que paiera[^|]{0,80}/) || [''])[0]);
  out('et il distingue la semaine du week-end', /30,00 € en semaine/.test(panneau) && /40,00 € le week-end/.test(panneau), (panneau.match(new RegExp(seed.salle + '[^A-Z]{0,60}')) || [''])[0]);

  // --- 3. on pose un tarif préférentiel : il remplace tout
  const champ = p.locator('.modal input[value="' + seed.asso + '"]').locator('xpath=../..').locator('xpath=.//span[contains(@title,"Prix convenu")]/following-sibling::*[self::input or .//input][1]')
    .locator('xpath=self::input | .//input');
  await champ.fill('18');
  await champ.blur();
  await p.waitForTimeout(600);
  const apres = (await p.locator('.modal').innerText()).replace(/\s+/g, ' ');
  out('le tarif préférentiel s\'applique en semaine', /18,00 € en semaine/.test(apres), (apres.match(new RegExp(seed.salle + '[^A-Z]{0,60}')) || [''])[0]);
  out('et il tient aussi le week-end', /même tarif le week-end/.test(apres));
  out('il est enregistré', await p.evaluate(() => (JSON.parse(localStorage.getItem('salleplan.db.Association')) || []).filter((a) => a.schoolYear === 2026)[0].hourlyRate) == 18);

  // --- 4. le relevé suit le tarif préférentiel
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await p.click('button:has-text("Relevés de frais")'); await p.waitForTimeout(600);
  await p.click('button[role=tab]:has-text("Nouveau relevé")'); await p.waitForTimeout(500);
  const sel = p.locator('.app-main select').first();
  await sel.selectOption({ label: seed.asso }).catch(async () => { await sel.selectOption({ index: 1 }); });
  await p.waitForTimeout(800);
  const apercu = (await p.locator('.app-main').innerText()).replace(/\s+/g, ' ');
  // 2 h le lundi + 4 h le samedi = 6 h × 18 € = 108 €
  out('le relevé applique 18 €/h, soit 108 € pour 6 heures', /108,00/.test(apercu), (apercu.match(/Total[^|]{0,40}/) || [''])[0] || apercu.slice(-120));

  // --- 5. les bulles des onglets et des pastilles
  const t1 = await p.locator('button[role=tab]:has-text("À facturer")').getAttribute('title');
  out('l\'onglet « À facturer » s\'explique', /Étape 1/.test(t1 || ''), (t1 || '').slice(0, 70));
  const t3 = await p.locator('button[role=tab]:has-text("Contrôle des paiements")').getAttribute('title');
  out('l\'onglet « Contrôle des paiements » s\'explique', /Étape 3/.test(t3 || ''), (t3 || '').slice(0, 70));
  out('une phrase explique l\'onglet affiché', /Un relevé fait à la main/.test((await p.locator('.app-main p.help').nth(1).innerText()) || ''), (await p.locator('.app-main p.help').nth(1).innerText().catch(() => '')).slice(0, 70));

  await p.click('button:has-text("À traiter")'); await p.waitForTimeout(600);
  const tt = await p.locator('.seg button:has-text("À encaisser")').getAttribute('title');
  out('« À encaisser » annonce le contrôle par période', /par période de deux mois/.test(tt || ''), (tt || '').slice(0, 80));
  await p.click('.seg button:has-text("À valider")'); await p.waitForTimeout(500);
  const badge = p.locator('.tag[title]').first();
  out('les pastilles de statut s\'expliquent', /Validée|En attente|Non payé|Payé|Gratuit/.test(await badge.getAttribute('title') || ''), (await badge.getAttribute('title') || '').slice(0, 70));

  // --- 6. chaque page porte sa phrase
  for (const [page, mot] of [['Planning', 'calendrier'], ['Relevés de frais', 'argent'], ['Tableau de bord', 'chiffres']]) {
    await p.click('button:has-text("' + page + '")'); await p.waitForTimeout(400);
    const l = await p.locator('.app-main p.help').first().innerText();
    out('la page ' + page + ' se présente', new RegExp(mot, 'i').test(l), l.slice(0, 70));
  }
  console.log('erreurs JavaScript :', errs.join(' | ') || 'aucune');
  // Aucun élément cliquable du planning ne doit rester sans bulle : c'est ainsi que
  // les neuf boutons du haut (Réglages, Aujourd'hui, les quatre vues, Filtres, Actions,
  // + Réserver) ont été retrouvés nus.
  const nus = await p.evaluate(() => {
    const vus = [...document.querySelectorAll('button, select, [role=tab], .glisser-curseur, .glisser-piste, .nav-pill')]
      .filter((e) => e.offsetParent !== null);
    const sans = vus.filter((e) => !e.title && !e.getAttribute('aria-label') && !e.closest('[title]'));
    return { total: vus.length, noms: sans.map((e) => (e.textContent || e.className || e.tagName).trim().slice(0, 24)) };
  });
  out('chaque élément cliquable du planning porte une bulle', nus.noms.length === 0,
    `${nus.total - nus.noms.length}/${nus.total}` + (nus.noms.length ? ' — sans bulle : ' + nus.noms.join(' · ') : ''));

  await b.close();
  process.exit(bilan('04-aide') === 0 && errs.length === 0 ? 0 : 1);
})();
