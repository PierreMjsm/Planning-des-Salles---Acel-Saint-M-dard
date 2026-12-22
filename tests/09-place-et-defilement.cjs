// La place prise par le planning dans la fenêtre, et la barre pour aller de gauche à droite.
// Deux défauts constatés sur le poste de Pierre, qu'on ne veut plus revoir :
//   — le tableau débordait sous la fenêtre dès que la taille du texte dépassait 100 % ;
//   — la barre de défilement du système ne faisait que deux pixels de haut.
const { ouvrir, out, bilan, chromium } = require('./outils.cjs');

const mesurer = (page) => page.evaluate(() => {
  const g = document.querySelector('.planner-scroll.grid-fill');
  const r = g.getBoundingClientRect();
  const curseur = document.querySelector('.glisser-curseur');
  const c = curseur && curseur.getBoundingClientRect();
  return {
    haut: Math.round(r.top), hauteur: Math.round(r.height), largeur: Math.round(r.width),
    bas: Math.round(window.innerHeight - r.bottom), fenetre: window.innerWidth,
    pageDefile: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    zoom: Number(getComputedStyle(document.documentElement).zoom) || 1,
    curseur: c ? { largeur: Math.round(c.width), hauteur: Math.round(c.height) } : null,
  };
});

(async () => {
  const base = process.argv[2];

  // ───────── la place prise, selon la taille de la fenêtre
  for (const vp of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }]) {
    const { navigateur, page, erreurs } = await ouvrir(base, { viewport: vp, profil: 'Pierre' });
    await page.waitForTimeout(1500);
    const m = await mesurer(page);
    const nom = `${vp.width}×${vp.height}`;
    out(`${nom} : le planning descend jusqu’en bas`, m.bas >= 0 && m.bas <= 80, `${m.bas} px sous le tableau`);
    out(`${nom} : la page elle-même ne défile pas`, m.pageDefile <= 4, `${m.pageDefile} px`);
    out(`${nom} : le tableau prend toute la largeur`, m.largeur >= m.fenetre - 40, `${m.largeur} px sur ${m.fenetre}`);
    out(`${nom} : aucune erreur JavaScript`, erreurs.length === 0, erreurs.join(' | '));
    await navigateur.close();
  }

  // ───────── la place prise, selon la taille du texte
  {
    const { navigateur, page } = await ouvrir(base, { viewport: { width: 1600, height: 900 }, profil: 'Pierre' });
    for (const z of [120, 140, 80]) {
      await page.evaluate((zz) => localStorage.setItem('salleplan.ui.zoom', String(zz)), z);
      await page.reload(); await page.waitForSelector('.grid-table'); await page.waitForTimeout(1400);
      const m = await mesurer(page);
      out(`texte à ${z} % : le tableau ne déborde pas sous la fenêtre`, m.bas >= 0 && m.bas <= 110, `${m.bas} px sous le tableau`);
      out(`texte à ${z} % : la page ne défile pas`, m.pageDefile <= 4, `${m.pageDefile} px`);
    }
    await navigateur.close();
  }

  // ───────── la barre pour aller de gauche à droite
  {
    const { navigateur, page } = await ouvrir(base, { viewport: { width: 1600, height: 900 }, profil: 'Pierre' });
    await page.waitForTimeout(1600);
    const m = await mesurer(page);
    out('une barre de défilement est dessinée sous le planning', !!m.curseur);
    out('elle est assez haute pour être attrapée', m.curseur && m.curseur.hauteur >= 16, m.curseur && m.curseur.hauteur + ' px de haut');
    out('et son curseur est assez large', m.curseur && m.curseur.largeur >= 60, m.curseur && m.curseur.largeur + ' px de large');

    const avant = await page.evaluate(() => document.querySelector('.planner-scroll.grid-fill').scrollLeft);
    const b = await page.locator('.glisser-curseur').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 250, b.y + b.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const apres = await page.evaluate(() => document.querySelector('.planner-scroll.grid-fill').scrollLeft);
    out('la tirer fait défiler le planning', apres > avant + 500, `${Math.round(avant)} → ${Math.round(apres)}`);

    // les flèches de part et d'autre
    const avant2 = apres;
    await page.locator('.glisser-fleche').first().click();
    await page.waitForTimeout(600);
    const apres2 = await page.evaluate(() => document.querySelector('.planner-scroll.grid-fill').scrollLeft);
    out('la flèche de gauche recule d’un écran', apres2 < avant2 - 200, `${Math.round(avant2)} → ${Math.round(apres2)}`);
    await navigateur.close();
  }

  process.exit(bilan('09-place-et-defilement') === 0 ? 0 : 1);
})();
