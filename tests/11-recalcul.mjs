// Les montants, recalculés à part et comparés à ceux du logiciel.
//
// On n'utilise pas l'écran : on appelle directement les fonctions de calcul du logiciel,
// et on refait le même calcul avec une formule écrite indépendamment. Mille tirages au
// sort : si les deux formules divergent une seule fois, on l'apprend.
const R = "../src/lib/planner/";
const { applicableRate } = await import(R + "occurrences.js");
const { buildStatement } = await import(R + "statements.js");

let vert = 0, rouge = 0;
const out = (titre, ok, detail = "") => { ok ? vert++ : rouge++; console.log(`${ok ? "OK  " : "FAIL"} ${titre}${detail ? " " + detail : ""}`); };

// ───────── la formule écrite à part, d'après les règles convenues avec Pierre
const estWeekend = (iso) => [0, 6].includes(new Date(iso + "T12:00:00Z").getUTCDay());
const rempli = (v) => v !== null && v !== undefined && v !== "";
function tarifALaMain(salle, asso, date) {
  if (!salle) return 0;
  // Un tarif convenu avec l'association remplace tout le reste, quel que soit le jour.
  if (asso && rempli(asso.hourlyRate)) return Math.round(Number(asso.hourlyRate) * 100) / 100;
  let t = Number(salle.rate) || 0;
  if (estWeekend(date) && rempli(salle.rateWeekend)) t = Number(salle.rateWeekend);
  else if (asso && asso.isExternal && rempli(salle.rateExternal)) t = Number(salle.rateExternal);
  const coef = Number(asso && asso.rateCoef) || 100;
  return Math.round((t * coef) / 100 * 100) / 100;
}
const heuresALaMain = (d, f) => {
  const [a, b] = d.split(":").map(Number), [c, e] = f.split(":").map(Number);
  return (c * 60 + e - a * 60 - b) / 60;
};

// ───────── mille tirages au sort sur le tarif appliqué
{
  // Générateur à graine fixe : les mêmes 1 000 tirages à chaque exécution.
  let graine = 20261222;
  const alea = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
  const hasard = (n) => Math.floor(alea() * n);
  const sou = () => Math.round(alea() * 6000) / 100;             // 0 à 60 €, aux centimes
  let ecarts = [];
  for (let i = 0; i < 1000; i++) {
    const salle = { id: "r", name: "S", rate: sou(),
      rateWeekend: alea() < 0.4 ? sou() : (alea() < 0.5 ? null : ""),
      rateExternal: alea() < 0.3 ? sou() : null };
    const asso = alea() < 0.85 ? {
      id: "a", name: "A",
      hourlyRate: alea() < 0.3 ? sou() : (alea() < 0.5 ? null : ""),
      rateCoef: alea() < 0.3 ? [50, 80, 100, 120][hasard(4)] : 100,
      isExternal: alea() < 0.3,
    } : null;
    const jour = `2026-${String(1 + hasard(12)).padStart(2, "0")}-${String(1 + hasard(28)).padStart(2, "0")}`;
    const duLogiciel = applicableRate(salle, asso, jour);
    const aLaMain = tarifALaMain(salle, asso, jour);
    if (Math.abs(duLogiciel - aLaMain) > 0.005) ecarts.push({ jour, salle, asso, duLogiciel, aLaMain });
  }
  out("le tarif appliqué est le même des deux côtés, sur 1 000 tirages",
    ecarts.length === 0, ecarts.length ? `${ecarts.length} écart(s), premier : ${JSON.stringify(ecarts[0]).slice(0, 180)}` : "");
}

// ───────── le total d'un relevé d'association, séance par séance
{
  const salles = [
    { id: "r1", name: "Daubenton", rate: 26.2, rateWeekend: 40, rateExternal: null },
    { id: "r2", name: "Monge", rate: 18, rateWeekend: null, rateExternal: 55 },
    { id: "r3", name: "Buffon", rate: 31.5, rateWeekend: null, rateExternal: null },
  ];
  const cas = [
    { nom: "tarif de la salle, en semaine", asso: { id: "a", name: "Rythme" } },
    { nom: "tarif convenu avec l'association", asso: { id: "a", name: "Suzuki", hourlyRate: 15 } },
    { nom: "coefficient de 80 %", asso: { id: "a", name: "Tango", rateCoef: 80 } },
    { nom: "association extérieure", asso: { id: "a", name: "Opsi Opla", isExternal: true } },
  ];
  const creneaux = [["09:00", "10:30"], ["18:00", "20:00"], ["14:00", "17:45"], ["19:30", "22:00"]];
  for (const c of cas) {
    const sessions = [];
    for (let i = 0; i < 8; i++) {
      const jour = i % 2 ? "2026-10-10" : "2026-10-05";    // samedi / lundi
      const [d, f] = creneaux[i % 4];
      const salle = salles[i % 3];
      sessions.push({ id: "s" + i, date: jour, start: d, end: f, roomId: salle.id, room: salle,
        associationId: c.asso.id, status: "confirme", paymentStatus: "unpaid" });
    }
    const st = buildStatement({ kind: "hourly", assoc: c.asso, sessions, rooms: salles,
      from: "2026-09-01", to: "2026-10-31", issuedAt: "2026-10-31", membership: false, floors: [] });
    const aLaMain = Math.round(sessions.reduce((somme, s) =>
      somme + heuresALaMain(s.start, s.end) * tarifALaMain(salles.find((x) => x.id === s.roomId), c.asso, s.date), 0) * 100) / 100;
    out(`relevé « ${c.nom} »`, Math.abs(Number(st.total) - aLaMain) < 0.02,
      `logiciel ${Number(st.total).toFixed(2)} € / à part ${aLaMain.toFixed(2)} €`);
  }
}

// ───────── le prix fixe d'une copropriété ne dépend pas du nombre d'heures
{
  const salle = { id: "r1", name: "Daubenton", rate: 26.2, copropPrice: 375 };
  const copro = (debut, fin) => buildStatement({ kind: "fixed", assoc: { id: "", name: "Résidence du Parc" },
    sessions: [{ id: "s", date: "2026-10-05", start: debut, end: fin, roomId: "r1", room: salle,
      associationId: "", status: "confirme", paymentStatus: "unpaid" }],
    rooms: [salle], from: "2026-10-01", to: "2026-10-31", issuedAt: "2026-10-31", fixedPrice: 375, floors: [] });
  const court = copro("19:00", "21:00");
  const long = copro("08:00", "23:00");
  out("une copropriété paie le même prix fixe, 2 h ou 15 h",
    Number(court.total) === Number(long.total) && Number(court.total) === 375,
    `2 h → ${court.total} € / 15 h → ${long.total} €`);
}

// ───────── un stage BAFA : jours × prix par étage
{
  const salles = [{ id: "r1", name: "Teilhard", rate: 20 }, { id: "r2", name: "Pascal", rate: 20 }];
  const sessions = [];
  for (let j = 1; j <= 8; j++) sessions.push({ id: "s" + j, date: `2026-10-${String(10 + j).padStart(2, "0")}`,
    start: "09:00", end: "18:00", roomId: "r1", room: salles[0],
    associationId: "afocal", status: "confirme", paymentStatus: "unpaid", stageId: "st1" });
  const jours = sessions.map((x) => x.date);
  const stage = { id: "st1", kind: "base", label: "Base 8 jours", dayPrice: 300,
    associationId: "afocal", status: "confirme", paymentStatus: "unpaid",
    floorName: "2e étage", dates: jours };
  const st = buildStatement({ kind: "stage", assoc: { id: "afocal", name: "AFOCAL BAFA" }, sessions, rooms: salles,
    stages: [stage], from: "2026-10-01", to: "2026-10-31", issuedAt: "2026-10-31",
    floors: [{ name: "2e étage", statementLabel: "2e étage (Teilhard, Pascal)" }] });
  out("un stage BAFA de 8 jours à 300 € l'étage fait 2 400 €",
    Math.abs(Number(st.total) - 2400) < 0.02, `logiciel ${Number(st.total).toFixed(2)} €`);
}

console.log(`\n11-recalcul : ${vert}/${vert + rouge}` + (rouge ? ` — ${rouge} ÉCHEC(S)` : " tout vert"));
process.exit(rouge ? 1 : 0);
