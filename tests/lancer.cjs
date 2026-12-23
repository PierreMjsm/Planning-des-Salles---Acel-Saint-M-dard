// Lance tous les tests sur le logiciel réellement compilé.
//
//   npm run test            (compile avec Vite, puis joue tout)
//   npm run test -- --vite  (ne recompile pas : réutilise le dossier dist)
//
// Les tests ouvrent le logiciel dans un vrai navigateur, servi en http comme il le
// sera dans l'application : c'est le même code que celui de l'installateur.
const { execFileSync, spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..');
const dist = path.join(racine, 'dist');
const PORT = Number(process.env.PORT_TEST || 8799);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };

// Compile avec Vite, comme l'installateur. Si Vite n'est pas installé (poste sans
// « npm install », machine sans réseau), on se rabat sur esbuild : le code testé est
// le même, seul l'outil d'assemblage change.
function compiler() {
  try {
    console.log('Compilation (vite build)…');
    execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build'], { cwd: racine, stdio: 'inherit' });
    return;
  } catch (e) {
    console.log('Vite indisponible, assemblage de secours avec esbuild…');
  }
  const esbuild = ['/opt/npm-tools/node_modules/.bin/esbuild', path.join(racine, 'node_modules/.bin/esbuild')]
    .find((p) => fs.existsSync(p));
  if (!esbuild) {
    console.error('Ni Vite ni esbuild : lancez « npm install » avant les tests.');
    process.exit(1);
  }
  const version = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8')).version;
  fs.mkdirSync(dist, { recursive: true });
  execFileSync(esbuild, [
    path.join(racine, 'src/main.jsx'), '--bundle', `--outfile=${path.join(dist, 'app.js')}`,
    '--jsx=automatic', '--loader:.js=jsx', '--loader:.ttf=file', '--loader:.css=css',
    '--define:process.env.NODE_ENV="development"', `--define:__APP_VERSION__="${version}"`,
    '--log-level=warning',
  ], { cwd: racine, stdio: 'inherit' });
  fs.writeFileSync(path.join(dist, 'index.html'),
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">'
    + '<title>Planning des salles</title><link rel="stylesheet" href="/app.css">'
    + '</head><body><div id="root"></div><script src="/app.js"></script></body></html>');
}

function servir() {
  const serveur = http.createServer((req, res) => {
    const demande = decodeURIComponent((req.url || '/').split('?')[0]);
    let cible = path.join(dist, demande === '/' ? 'index.html' : demande);
    if (!path.resolve(cible).startsWith(path.resolve(dist))) { res.writeHead(403).end(); return; }
    if (!fs.existsSync(cible) || fs.statSync(cible).isDirectory()) cible = path.join(dist, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(cible)] || 'application/octet-stream' });
    fs.createReadStream(cible).pipe(res);
  });
  return new Promise((ok) => serveur.listen(PORT, '127.0.0.1', () => ok(serveur)));
}

(async () => {
  if (!process.argv.includes('--vite')) compiler();
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('Pas de dossier dist : lancez « npm run build » d’abord.');
    process.exit(1);
  }
  const serveur = await servir();
  const base = `http://127.0.0.1:${PORT}`;
  const fichiers = fs.readdirSync(__dirname).filter((f) => /^\d\d-.*\.(cjs|mjs)$/.test(f)).sort();
  // Attention : il faut lancer les tests SANS bloquer ce processus, sinon le serveur
  // ci-dessus n'accepte plus aucune connexion et toutes les pages restent blanches.
  const jouer = (fichier) => new Promise((fini) => {
    const enfant = spawn(process.execPath, [path.join(__dirname, fichier), base], { stdio: 'inherit' });
    enfant.on('close', (code) => fini(code));
  });
  let echecs = 0;
  for (const f of fichiers) {
    console.log(`\n────── ${f} ──────`);
    if (await jouer(f) !== 0) echecs++;
  }
  serveur.close();
  console.log(`\n══════ ${fichiers.length - echecs}/${fichiers.length} fichier(s) de tests au vert ══════`);
  process.exit(echecs === 0 ? 0 : 1);
})();
