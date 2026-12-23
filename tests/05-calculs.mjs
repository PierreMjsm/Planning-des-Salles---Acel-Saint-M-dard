// Les calculs purs, sans navigateur : dates, périodes, séries, conventions, mails,
// semaine type, locataires, rappels, et ce qui part sur l'écran du hall.
// Ce fichier est rapide : il peut se jouer à chaque sauvegarde.
import { strict as A } from "node:assert";

const R = "../src/lib/planner/";
const { todayKey, addDays, addMonths, schoolYearOf, yearBounds, isWeekend, eachDay, frShort, weekdayIndex } = await import(R + "dates.js");
const { holidaysOf, holidayName, easterKey } = await import(R + "holidays.js");
const { periodsFor, freqOf, payerKindOf, isFreeName, isParticulier, coproName, coproPrice, coversSession } = await import(R + "billing.js");
const { sessionsInRange, billable, groupActivities, conflictPairs, tightPairs, durationHours, toMin, freeSlots } = await import(R + "occurrences.js");
const { buildStatement, floorsLabel, monthsLabel } = await import(R + "statements.js");
const { conventionDefaults, tariffTable, conventionTracking, seasonLabel } = await import(R + "convention.js");
const { parseMail, findTimes, findDates } = await import(R + "mailparse.js");
const { tenantRows } = await import(R + "tenants.js");
const { weekGrid, hoursInOpen, occupancy, revenueByRoom } = await import(R + "typicalweek.js");
const { isNight, publicSnapshot } = await import(R + "displayshare.js");
const { lateInvoices, justEndedPeriod, reminderSummary, relanceMail } = await import(R + "reminders.js");
const { controlRows } = await import(R + "paycontrol.js");
const { diffDetail } = await import(R + "changelog.js");

let ko = 0, total = 0;
const out = (n, ok, x = "") => { total++; if (!ok) ko++; console.log(ok ? "OK  " : "FAIL", n, x); };
const essai = (n, f) => { try { f(); out(n, true); } catch (e) { out(n, false, e.message.split("\n")[0]); } };

// ───────── dates et année scolaire
essai("l'année scolaire va du 1er septembre au 31 août", () => {
  A.equal(schoolYearOf("2026-09-01"), 2026);
  A.equal(schoolYearOf("2026-08-31"), 2025);
  const b = yearBounds(2026);
  A.equal(b.start, "2026-09-01"); A.equal(b.end, "2027-08-31");
});
essai("le week-end est bien samedi et dimanche", () => {
  A.equal(isWeekend("2026-12-19"), true);   // samedi
  A.equal(isWeekend("2026-12-20"), true);   // dimanche
  A.equal(isWeekend("2026-12-21"), false);  // lundi
});
essai("addDays franchit les mois et les années", () => {
  A.equal(addDays("2026-12-31", 1), "2027-01-01");
  A.equal(addDays("2027-03-01", -1), "2027-02-28");
  A.equal(addMonths("2026-01-31", 1), "2026-02-28");
});
essai("eachDay rend toutes les dates, bornes comprises", () => {
  A.equal(eachDay("2026-12-19", "2026-12-21").length, 3);
});

// ───────── jours fériés
essai("Pâques et les fériés mobiles tombent juste", () => {
  A.equal(easterKey(2027), "2027-03-28");
  const f = holidaysOf(2027);
  A.ok(f["2027-01-01"], "1er janvier");
  A.ok(f["2027-05-01"], "1er mai");
  A.ok(f["2027-12-25"], "Noël");
  A.equal(holidayName("2027-03-29", f), "Lundi de Pâques");
});

// ───────── périodes de facturation
essai("les périodes de deux mois partent de septembre", () => {
  const p = periodsFor("bimonthly", 2026);
  A.equal(p.length, 6);
  A.equal(p[0].from, "2026-09-01"); A.equal(p[0].to, "2026-10-31");
  A.ok(/Septembre/i.test(p[0].label));
  A.equal(p[5].to, "2027-08-31");
});
essai("les périodes mensuelles en font douze", () => A.equal(periodsFor("monthly", 2026).length, 12));
essai("une association sans réglage est en deux mois, un stage BAFA au trimestre", () => {
  A.equal(freqOf({}, false), "bimonthly");
  A.notEqual(freqOf({}, true), "bimonthly");
  A.equal(freqOf({ billingFreq: "monthly" }, false), "monthly");
});

// ───────── qui paie quoi
essai("copropriété, particulier et nom libre se distinguent", () => {
  A.equal(payerKindOf({ customName: "Copropriété 33", payerKind: "copro" }), "copro");
  A.equal(payerKindOf({ customName: "ANNIV Famille X", payerKind: "particulier" }), "particulier");
  A.equal(isFreeName({ customName: "Truc", associationId: "" }), true);
  A.equal(isFreeName({ associationId: "a1" }), false);
  A.equal(isParticulier({ customName: "ANNIV X", associationId: "", payerKind: "particulier" }), true);
  A.equal(isParticulier({ associationId: "a1", payerKind: "particulier" }), false, "une association n'est jamais un particulier");
});
essai("le nom d'une copropriété perd son préfixe", () => {
  A.equal(coproName("Copropriété 7 DAUBENTON"), "7 DAUBENTON");
  A.equal(coproName("7 DAUBENTON"), "7 DAUBENTON");
});
essai("le prix copropriété vient de la salle, sinon de l'organisation", () => {
  A.equal(coproPrice({ copropPrice: 375 }, { fixedPrices: [480] }), 375);
  A.equal(coproPrice({}, { fixedPrices: [480] }), 480);
  A.equal(coproPrice({}, {}), 0);
});
essai("un relevé couvre une séance par source ou par période", () => {
  A.equal(coversSession({ sourceIds: ["booking:b1:2026-12-19"] }, { id: "booking:b1:2026-12-19" }), true);
  A.equal(coversSession({ sourceIds: ["booking:b2:2026-12-19"] }, { id: "booking:b1:2026-12-19" }), false);
  A.equal(coversSession({ associationId: "a1", periodStart: "2026-09-01", periodEnd: "2026-10-31", kind: "hourly" },
    { associationId: "a1", date: "2026-10-05" }), true);
  A.equal(coversSession({ associationId: "a1", periodStart: "2026-09-01", periodEnd: "2026-10-31", kind: "hourly" },
    { associationId: "a1", date: "2026-11-05" }), false);
});

// ───────── séries et occurrences
const SALLE = { id: "r1", name: "Daubenton", rate: 30 };
const ASSO = { id: "a1", name: "Chœur à Cœur", schoolYear: 2026 };
const serieLundi = {
  id: "s1", schoolYear: 2026, associationId: "a1", roomId: "r1", frequency: "weekly", weekday: 0,
  startDate: "2026-11-02", endDate: "2026-12-21", start: "18:00", end: "20:00", status: "confirme", paymentStatus: "unpaid",
};
essai("une série hebdomadaire tombe tous les lundis", () => {
  const s = sessionsInRange([], [serieLundi], "2026-11-01", "2026-11-30", []);
  A.equal(s.length, 5, "5 lundis en novembre 2026");
  A.ok(s.every((x) => new Date(x.date + "T12:00:00").getDay() === 1));
});
essai("une séance annulée individuellement disparaît", () => {
  const s = sessionsInRange([], [{ ...serieLundi, exceptions: ["2026-11-09"] }], "2026-11-01", "2026-11-30", []);
  A.equal(s.length, 4);
  A.ok(!s.some((x) => x.date === "2026-11-09"));
});
essai("les vacances peuvent exclure les séances d'une série", () => {
  const vac = [{ id: "v1", startDate: "2026-11-09", endDate: "2026-11-15" }];
  const avec = sessionsInRange([], [{ ...serieLundi, skipVacations: true }], "2026-11-01", "2026-11-30", vac);
  const sans = sessionsInRange([], [serieLundi], "2026-11-01", "2026-11-30", vac);
  A.equal(sans.length, 5, "sans l'option, rien n'est retiré");
  A.equal(avec.length, 4, "avec l'option, la semaine de vacances saute");
});
essai("une série s'arrête à sa date de fin", () => {
  A.equal(sessionsInRange([], [serieLundi], "2026-12-22", "2027-01-31", []).length, 0);
});
essai("une réservation sur plusieurs salles ne compte qu'une fois à facturer", () => {
  const b = { id: "b1", schoolYear: 2026, associationId: "a1", roomId: "r1", roomIds: ["r1", "r2"], startDate: "2026-12-07", endDate: "2026-12-07", start: "09:00", end: "12:00", status: "confirme", paymentStatus: "unpaid" };
  const s = sessionsInRange([b], [], "2026-12-01", "2026-12-31", []);
  A.equal(s.length, 2, "deux cases dans le planning");
  A.equal(billable(s).length, 1, "mais une seule occupation facturable");
  A.equal(groupActivities(s, [SALLE, { id: "r2", name: "Pascal" }], []).length, 1, "et une seule activité affichée");
});
essai("un stage sur plusieurs salles n'est affiché qu'une fois", () => {
  const brut = [
    { id: "x1", stageId: "S1", date: "2026-12-07", roomId: "r1", start: "09:00", end: "18:00", status: "confirme" },
    { id: "x2", stageId: "S1", date: "2026-12-07", roomId: "r2", start: "09:00", end: "18:00", status: "confirme" },
  ];
  const g = groupActivities(brut, [SALLE, { id: "r2", name: "Pascal" }], []);
  A.equal(g.length, 1);
  A.equal(g[0].rooms.length, 2, "ses deux salles sont nommées");
});

// ───────── chevauchements
essai("deux séances qui se chevauchent sont repérées", () => {
  const a = { id: "1", roomId: "r1", date: "2026-12-07", start: "18:00", end: "20:00", status: "confirme" };
  const b = { id: "2", roomId: "r1", date: "2026-12-07", start: "19:00", end: "21:00", status: "confirme" };
  const c = { id: "3", roomId: "r1", date: "2026-12-07", start: "20:00", end: "22:00", status: "confirme" };
  A.equal(conflictPairs([a, b], "same").length, 1, "19h dans 18h-20h : conflit");
  A.equal(conflictPairs([a, c], "same").length, 0, "20h pile après 20h : pas de conflit");
});
essai("un enchaînement trop serré est signalé sans être interdit", () => {
  const a = { id: "1", sourceId: "A", roomId: "r1", date: "2026-12-07", start: "18:00", end: "20:00", status: "confirme" };
  const b = { id: "2", sourceId: "B", roomId: "r1", date: "2026-12-07", start: "20:10", end: "22:00", status: "confirme" };
  A.equal(tightPairs([a, b], 30).length, 1, "10 min d'écart avec 30 min de battement");
  A.equal(tightPairs([a, b], 0).length, 0, "sans battement réglé, rien à signaler");
});
essai("les créneaux libres se calculent", () => {
  const libres = freeSlots([{ id: "x", status: "confirme", start: "10:00", end: "12:00" }], "08:00", "18:00").join(" ");
  A.ok(/08:00.12:00/.test(libres) === false, "le créneau occupé n'est pas libre");
  A.ok(/08:00.10:00/.test(libres), "avant : " + libres);
  A.ok(/12:00.18:00/.test(libres), "après : " + libres);
});
essai("la durée se compte en heures décimales", () => {
  A.equal(durationHours("18:00", "19:30"), 1.5);
  A.equal(durationHours("08:00", "18:00"), 10);
  A.equal(toMin("23:59"), 1439);
});

// ───────── relevé BAFA
essai("un stage BAFA se facture en jours × prix par étage", () => {
  const stages = [{ id: "S1", associationId: "a1", kind: "base", label: "Base", floorName: "3ème étage", dayPrice: 300,
    dates: ["2026-10-19", "2026-10-20", "2026-10-21"], status: "confirme", paymentStatus: "unpaid" }];
  const etages = [{ name: "3ème étage", statementLabel: "3ème étage" }, { name: "2ème étage", statementLabel: "2ème étage" }];
  const sess = stages[0].dates.map((d, i) => ({ id: "s" + i, kind: "booking", sourceId: "b" + i, stageId: "S1",
    associationId: "a1", roomId: "r1", date: d, start: "09:00", end: "18:00", status: "confirme", paymentStatus: "unpaid" }));
  const r = buildStatement({ kind: "stage", assoc: ASSO, sessions: sess, rooms: [SALLE], stages, floors: etages,
    from: "2026-09-01", to: "2026-10-31", org: { name: "ACEL" }, issuedAt: "2026-11-02" });
  A.equal(r.total, 900, "3 jours × 300 € = 900 €, trouvé " + r.total);
  A.equal(r.groups.length, 1, "un seul groupe de prix");
  A.equal(r.groups[0].days, 3);
  // un stage gratuit ou refusé ne doit rien produire
  const zero = buildStatement({ kind: "stage", assoc: ASSO, sessions: sess, rooms: [SALLE], floors: etages,
    stages: [{ ...stages[0], paymentStatus: "exempt" }], from: "2026-09-01", to: "2026-10-31", org: {}, issuedAt: "2026-11-02" });
  A.equal(zero.total, 0, "un stage exonéré ne se facture pas");
});
essai("les étages se nomment lisiblement", () => {
  A.ok(/3ème/.test(floorsLabel(["3ème étage"])));
  A.ok(/et/.test(floorsLabel(["2ème étage", "3ème étage"])));
});
essai("l'intitulé de période est lisible", () => A.ok(/Septembre/i.test(monthsLabel("2026-09-01", "2026-10-31"))));

// ───────── convention
essai("le tableau des tarifs suit le prix des salles", () => {
  const t = tariffTable([{ id: "r1", name: "Daubenton", rate: 26.2, conventionSection: "Rez de chaussée haut" },
    { id: "r2", name: "Pascal", rate: 30, conventionSection: "2ème étage" }], {});
  const plat = JSON.stringify(t);
  A.ok(plat.includes("26.2") || plat.includes("26,2"), "le prix de Daubenton y est");
  A.ok(plat.includes("30"), "celui de Pascal aussi");
});
essai("une salle mise hors tableau n'apparaît pas", () => {
  const t = tariffTable([{ id: "r1", name: "Daubenton", rate: 26.2, conventionSection: "Rez" },
    { id: "r2", name: "Cachée", rate: 30, conventionSection: "" }], {});
  A.ok(!JSON.stringify(t).includes("Cachée"));
});
essai("le suivi des conventions ne relance que les retardataires", () => {
  const assocs = [
    { id: "a1", name: "Rendue", conventionSentAt: "2026-09-05", conventionReceivedAt: "2026-09-20" },
    { id: "a2", name: "En retard", conventionSentAt: "2026-09-05" },
    { id: "a3", name: "Jamais envoyée" },
  ];
  const t = conventionTracking(assocs, "2026-09-30", "2026-10-15");
  const retard = t.filter((x) => x.late).map((x) => x.name);
  A.deepEqual(retard, ["En retard"], "ni la rendue, ni celle jamais envoyée");
});
essai("la saison se nomme toute seule", () => A.ok(/2026/.test(seasonLabel(2026))));

// ───────── lecture d'un mail
essai("un mail Outlook ordinaire est compris", () => {
  const m = parseMail("Bonjour,\nNous souhaitons réserver la salle Daubenton le mardi 15 décembre 2026 de 18h30 à 20h30 pour 12 personnes.\nMerci, Jean Martin — 06 12 34 56 78",
    { rooms: [SALLE], associations: [ASSO], today: "2026-12-01" });
  A.ok((m.dates || []).includes("2026-12-15") || m.date === "2026-12-15", "la date : " + JSON.stringify(m.dates || m.date));
  A.equal(m.start, "18:30"); A.equal(m.end, "20:30");
  A.equal(m.roomId, "r1");
  A.ok(String(m.participants) === "12");
});
essai("les horaires s'écrivent de plusieurs façons", () => {
  A.deepEqual(findTimes("de 9h à 12h"), { start: "09:00", end: "12:00" });
  A.deepEqual(findTimes("14:00-18:00"), { start: "14:00", end: "18:00" });
  A.deepEqual(findTimes("de 18h30 à 20h"), { start: "18:30", end: "20:00" });
  A.deepEqual(findTimes("aucun horaire ici"), { start: "", end: "" });
});
essai("les dates aussi", () => {
  A.ok(findDates("le 15/12/2026").includes("2026-12-15"));
  A.ok(findDates("le 15 décembre 2026").includes("2026-12-15"));
});

// ───────── associations locataires
essai("la liste des locataires compte les semaines de chaque série", () => {
  const sess = sessionsInRange([], [serieLundi], "2026-09-01", "2027-08-31", []);
  const r = tenantRows({ associations: [ASSO], recurring: [serieLundi], rooms: [SALLE], sessions: sess });
  A.equal(r.length, 1, JSON.stringify(r));
  A.equal(r[0].weeks, 8, "du 2 novembre au 21 décembre : 8 lundis, trouvé " + r[0].weeks);
  A.ok(/Daubenton/.test(JSON.stringify(r[0])));
});
essai("une association sans créneau est listée à part", () => {
  const r = tenantRows({ associations: [ASSO, { id: "a2", name: "Sans créneau", schoolYear: 2026 }],
    recurring: [serieLundi], rooms: [SALLE], sessions: sessionsInRange([], [serieLundi], "2026-09-01", "2027-08-31", []) });
  A.ok(JSON.stringify(r).includes("Sans créneau"));
});

// ───────── semaine type et occupation
essai("les heures hors amplitude ne comptent pas", () => {
  A.equal(hoursInOpen("07:00", "09:00", { start: "08:00", end: "23:00" }), 1);
  A.equal(hoursInOpen("22:00", "23:30", { start: "08:00", end: "23:00" }), 1);
  A.equal(hoursInOpen("18:00", "20:00", { start: "08:00", end: "23:00" }), 2);
});
essai("la semaine type place la série au bon jour", () => {
  const g = weekGrid({ recurring: [serieLundi], rooms: [SALLE], associations: [ASSO], filters: {} });
  A.equal(g.length, 1);
  A.equal(g[0].days[0].length, 1, "une séance le lundi");
  A.equal(g[0].days[2].length, 0, "rien le mercredi");
});

// ───────── écran du hall : rien de confidentiel ne sort
essai("l'écran du hall s'éteint la nuit, bornes comprises", () => {
  A.equal(isNight(23 * 60 + 30, "23:00", "08:00"), true);
  A.equal(isNight(2 * 60, "23:00", "08:00"), true, "après minuit");
  A.equal(isNight(12 * 60, "23:00", "08:00"), false);
  A.equal(isNight(12 * 60, "off", "08:00"), false, "désactivé");
});
essai("la page publique ne contient ni note, ni contact, ni montant", () => {
  const db = {
    Room: [{ id: "r1", name: "Daubenton", accessInfo: "Au fond", rate: 26.2, copropPrice: 375 }],
    Association: [{ id: "a1", name: "Chœur", colorIdx: 1, schoolYear: 2026, email: "secret@x.fr", address: "SECRET" }],
    Booking: [{ id: "b1", associationId: "a1", roomId: "r1", startDate: "2026-12-21", endDate: "2026-12-21",
      start: "18:00", end: "20:00", status: "confirme", paymentStatus: "unpaid",
      internalNote: "SECRET interne", contact: "0612345678" }],
    RecurringBooking: [], Vacation: [], DayNote: [],
    Invoice: [{ id: "i1", total: 9999 }], ActivityLog: [{ id: "l1", what: "SECRET" }],
    OrganisationSettings: [{ name: "ACEL Saint Médard", siret: "SECRET", displayTitle: "Maison des Jeunes" }],
  };
  const brut = JSON.stringify(publicSnapshot(db, "2026-12-21"));
  A.ok(!/SECRET/.test(brut), "aucune donnée marquée SECRET");
  A.ok(!/0612345678/.test(brut), "aucun contact");
  A.ok(!/9999/.test(brut), "aucun montant");
  A.ok(!/26\.2|375/.test(brut), "aucun tarif");
  A.ok(/Daubenton/.test(brut) && /Au fond/.test(brut), "la salle et son chemin y sont");
});

// ───────── rappels de paiement
const f = (o) => ({ total: 100, amountPaid: 0, periodStart: "2026-09-01", periodEnd: "2026-10-31", ...o });
essai("seuls les relevés échus et non réglés sont en retard", () => {
  const l = lateInvoices([
    f({ id: "a", number: "R1", dueDate: "2026-11-01", total: 480 }),
    f({ id: "b", number: "R2", dueDate: "2027-01-01" }),
    f({ id: "c", number: "R3", dueDate: "2026-11-01", total: 100, amountPaid: 100 }),
    f({ id: "d", number: "R4", dueDate: null }),
  ], "2026-12-21");
  A.deepEqual(l.map((x) => x.invoice.id), ["a"]);
  A.equal(l[0].rest, 480);
});
essai("un paiement partiel laisse le reste dû", () => {
  const l = lateInvoices([f({ id: "p", dueDate: "2026-11-01", total: 300, amountPaid: 120 })], "2026-12-21");
  A.equal(l[0].rest, 180);
});
essai("une relance récente laisse le temps de répondre", () => {
  const l = lateInvoices([
    f({ id: "r1", dueDate: "2026-11-01", reminders: 1, lastReminderAt: "2026-12-18T09:00:00Z" }),
    f({ id: "r2", dueDate: "2026-11-01", reminders: 1, lastReminderAt: "2026-10-01T09:00:00Z" }),
  ], "2026-12-21");
  A.equal(l.find((x) => x.invoice.id === "r1").quiet, true);
  A.equal(l.find((x) => x.invoice.id === "r2").quiet, false);
});
essai("le contrôle de la période échue est rappelé, puis se tait une fois fait", () => {
  const p = justEndedPeriod(2026, "2026-11-10");
  A.equal(p.to, "2026-10-31");
  A.equal(reminderSummary({ invoices: [], year: 2026, today: "2026-11-10" }).show, true);
  A.equal(reminderSummary({ invoices: [], year: 2026, today: "2026-11-10", controlDoneFor: p.from }).show, false);
});
essai("le bandeau se tait quand il est mis de côté, et revient le lendemain", () => {
  const inv = [f({ id: "a", dueDate: "2026-11-01" })];
  A.equal(reminderSummary({ invoices: inv, year: 2026, today: "2026-12-21", hiddenUntil: "2026-12-22" }).show, false);
  A.equal(reminderSummary({ invoices: inv, year: 2026, today: "2026-12-23", hiddenUntil: "2026-12-22" }).show, true);
});
essai("la relance nomme le relevé, le montant et la période", () => {
  const fr = { money: (n) => n.toFixed(2).replace(".", ",") + " €", shortDate: (k) => k.split("-").reverse().join("/") };
  const m = relanceMail({ invoice: f({ number: "REL-2026-012" }), rest: 480, reminders: 0,
    org: { signatory: "Katell Lauquet", name: "ACEL Saint Médard" }, fr });
  A.ok(m.subject.includes("REL-2026-012"));
  A.ok(m.body.includes("480,00 €"));
  A.ok(m.body.includes("Katell Lauquet"));
  A.ok(!/undefined|NaN|null/.test(m.body + m.subject));
  A.ok(!/précédent rappel/.test(m.body));
  A.ok(/précédent rappel/.test(relanceMail({ invoice: f({ number: "X" }), rest: 1, reminders: 2, org: {}, fr }).body));
});

// ───────── contrôle des paiements
essai("le contrôle liste aussi la réservation d'un seul jour", () => {
  const sess = [
    { id: "s1", kind: "series", sourceId: "s1", associationId: "a1", roomId: "r1", date: "2026-09-14", start: "18:00", end: "20:00", status: "confirme", paymentStatus: "unpaid" },
    { id: "s2", kind: "booking", sourceId: "b9", associationId: "", customName: "Copropriété ESSAI", payerKind: "copro", roomId: "r1", date: "2026-10-03", start: "09:00", end: "18:00", status: "confirme", paymentStatus: "unpaid" },
  ];
  const r = controlRows({ sessions: sess, associations: [ASSO], invoices: [], rooms: [SALLE], stages: [], from: "2026-09-01", to: "2026-10-31" });
  const noms = r.map((x) => x.name).join(" | ");
  A.ok(/Chœur/.test(noms), "l'association régulière");
  A.ok(/ESSAI/.test(noms), "et la copropriété venue une fois");
});

// ───────── journal des modifications
essai("l'historique dit ce qui a changé, en français", () => {
  const d = diffDetail({ start: "18:00", status: "a_confirmer" }, { start: "19:00", status: "confirme" }, (k, v) => String(v == null ? "" : v));
  A.ok(/18:00/.test(d) && /19:00/.test(d), "l'ancienne et la nouvelle valeur");
});

// ───────── une date abîmée ne doit plus faire tomber le logiciel (audit du 22/12)
{
  for (const mauvaise of [undefined, null, "", "bientôt", 42, {}, "2026", "26-09-01"]) {
    let crash = null;
    try { schoolYearOf(mauvaise); } catch (e) { crash = e.message; }
    out(`schoolYearOf(${JSON.stringify(mauvaise)}) ne s’arrête pas`, crash === null, crash || "");
  }
  A.equal(schoolYearOf("2026-10-05"), 2026);
  A.equal(schoolYearOf("2026-03-05"), 2025);
  out("et les dates valides donnent toujours la bonne année scolaire", true);
}

console.log(`\n05-calculs : ${total - ko}/${total} ${ko ? "— " + ko + " ÉCHEC(S)" : "tout vert"}`);
process.exit(ko === 0 ? 0 : 1);

