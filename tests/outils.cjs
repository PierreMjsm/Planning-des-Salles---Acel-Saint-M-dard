// Outils communs aux tests : lancement du navigateur, jeu de données, petites aides.
const path = require('path');
const PW = process.env.PLAYWRIGHT_DIR || '/opt/npm-tools/node_modules/playwright';
const { chromium } = require(PW);

let ko = 0, total = 0;
const out = (nom, ok, detail = '') => { total++; if (!ok) ko++; console.log(ok ? 'OK  ' : 'FAIL', nom, detail); };
const bilan = (fichier) => { console.log(`\n${fichier} : ${total - ko}/${total} ${ko ? '— ' + ko + ' ÉCHEC(S)' : 'tout vert'}`); return ko; };

const jour = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
/** Le dernier <jour de semaine> révolu (0 = dimanche). */
const dernier = (jsDay) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() - jsDay + 7) % 7 || 7)); return d.toISOString().slice(0, 10); };

/** Ouvre l'application, profil choisi, planning affiché. */
async function ouvrir(base, { viewport = { width: 1600, height: 950 }, profil = 'Katell' } = {}) {
  const navigateur = await chromium.launch({ args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
  const page = await (await navigateur.newContext({ viewport })).newPage();
  page.setDefaultTimeout(9000);
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message.split('\n')[0]));
  await page.goto(base + '/index.html');
  await page.click(`button:has-text("${profil}")`, { timeout: 1500 }).catch(() => {});
  await page.waitForSelector('.grid-table');
  return { navigateur, page, erreurs };
}

/** Remplace les données et recharge. `faire` reçoit les salles et associations de l'année. */
async function semer(page, faire) {
  const infos = await page.evaluate((src) => {
    const rooms = JSON.parse(localStorage.getItem('salleplan.db.Room'));
    const assocs = JSON.parse(localStorage.getItem('salleplan.db.Association')).filter((a) => a.schoolYear === 2026);
    const set = (nom, valeur) => localStorage.setItem('salleplan.db.' + nom, JSON.stringify(valeur));
    set('Booking', []); set('RecurringBooking', []); set('Stage', []); set('Invoice', []);
    const f = new Function('rooms', 'assocs', 'set', 'return (' + src + ')(rooms, assocs, set);');
    return f(rooms, assocs, set) || null;
  }, faire.toString());
  await page.reload();
  await page.waitForSelector('.grid-table');
  return infos;
}

const lire = (nom) => (page) => page.evaluate((n) => JSON.parse(localStorage.getItem('salleplan.db.' + n) || '[]'), nom);
const texte = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');

module.exports = { chromium, out, bilan, jour, dernier, ouvrir, semer, lire, texte };
