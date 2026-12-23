import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePlanner } from "../lib/planner/PlannerContext.jsx";
import { Modal, Field, NumInput, DateInput } from "../components/ui.jsx";
import { PrintLayer } from "../components/DailySheet.jsx";
import StatementView from "../components/StatementView.jsx";
import PayControl from "../components/PayControl.jsx";
import RequalifyModal from "../components/RequalifyModal.jsx";
import { relanceMail } from "../lib/planner/reminders.js";
import { buildStatement, buildCoproStatement, KINDS } from "../lib/planner/statements.js";
import { FREQ_SHORT, coproPrice, coproName, periodsFor, payerKindOf } from "../lib/planner/billing.js";
import { round2, durationHours, applicableRate } from "../lib/planner/occurrences.js";
import { yearBounds, todayKey, frShort, schoolYearOf } from "../lib/planner/dates.js";
import { fmtMoney } from "../lib/planner/format.js";
import { PAYMENT_METHODS, bafaOrganism } from "../lib/planner/constants.js";
import { download, invoicesCsv } from "../lib/planner/exports.js";
import { canArchive, archivePdf, revealFile, getArchiveDir, chooseArchiveDir, openArchiveDir, archiveImage } from "../lib/planner/sync.js";

const safeName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
import { addMonths, monthBounds } from "../lib/planner/dates.js";

function PaymentModal({ inv, onClose }) {
  const P = usePlanner();
  const rest = round2(inv.total - inv.amountPaid);
  const [amount, setAmount] = useState(String(rest));
  const [method, setMethod] = useState("virement");
  const [date, setDate] = useState(todayKey());
  const [ref, setRef] = useState("");
  const submit = () => { const a = Number(String(amount).replace(",", ".")); if (!(a > 0)) return P.notify("Montant invalide", "error"); P.addInvoicePayment(inv.id, { amount: a, method, date, reference: ref }); onClose(); if (a >= rest - 0.005) setTimeout(() => P.ask("Le relevé est entièrement réglé. Marquer aussi les séances de la période comme payées ?", () => P.markPeriodPaid(inv)), 50); };
  return (
    <Modal title={`Règlement · ${inv.number}`} subtitle={`Reste dû : ${fmtMoney(rest)}`} onClose={onClose} width={460}>
      <Field label="Montant (€)"><NumInput decimal value={amount} onChange={setAmount} /></Field>
      <Field label="Mode de paiement"><select className="planner-field" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></Field>
      <Field label="Date"><DateInput value={date} onChange={setDate} /></Field>
      <Field label="Référence"><input className="planner-field" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button className="btn" onClick={onClose}>Annuler</button><button className="btn btn-primary" onClick={submit}>Enregistrer le règlement</button></div>
    </Modal>
  );
}

const mailTo = (to, subject, body) => { window.location.href = `mailto:${encodeURIComponent(to || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; };

function BatchModal({ onClose, onDone, initial }) {
  const P = usePlanner();
  // par défaut : la dernière période de deux mois terminée (sept.-oct., nov.-déc., …)
  const prev = (() => {
    const t = todayKey(); const y = schoolYearOf(t);
    const done = [...periodsFor("bimonthly", y - 1), ...periodsFor("bimonthly", y)].filter((p) => p.to < t);
    const last = done[done.length - 1];
    return last ? { start: last.from, end: last.to } : monthBounds(addMonths(t, -1));
  })();
  const [from, setFrom] = useState((initial && initial.from) || prev.start);
  const [to, setTo] = useState((initial && initial.to) || prev.end);
  const [issued, setIssued] = useState(todayKey());
  const [sel, setSel] = useState({});
  const cands = useMemo(() => {
    const sessions = P.allSessions(from, to);
    const out = [];
    for (const a of P.associations) {
      const kinds = (a.billingMode ? [a.billingMode] : ["hourly", "stage"]).filter((k) => !(initial && initial.kind) || k === initial.kind);
      for (const kind of kinds) {
        const hadAdhesion = P.invoices.some((i) => i.associationId === a.id && i.extras && i.extras.length);
        const st = buildStatement({ kind, assoc: a, sessions, rooms: P.rooms, stages: P.db.Stage, floors: P.floors, from, to, fixedPrice: a.fixedPrice || (P.org.fixedPrices || [])[0] || 0, withAdhesion: kind === "hourly" && !!a.billAdhesion && !hadAdhesion, org: P.org, issuedAt: issued });
        if (!st.rows.length) continue;
        // déjà facturé : au moins une ligne tombe dans la période d'un relevé existant du même modèle
        const dup = st.rows.some((r) => P.db.Invoice.some((i) => i.associationId === a.id && (i.kind || "hourly") === kind && i.periodStart <= (r.date || r.from) && i.periodEnd >= (r.date || r.from)));
        const warn = [];
        if (kind === "hourly" && st.rows.some((r) => !r.rate)) warn.push("tarif à 0 €");
        if (st.total <= 0) warn.push("montant nul");
        const pending = kind === "stage" ? 0 : sessions.filter((x) => x.associationId === a.id && !x.stageId && x.status === "a_confirmer").length;
        if (pending) warn.push(`${pending} séance(s) à valider non comptée(s)`);
        out.push({ key: a.id + kind, st, dup, warn });
      }
    }
    return out;
  }, [from, to, issued, P.allSessions, P.associations, P.invoices, P.db.Invoice, P.db.Stage]);
  React.useEffect(() => { setSel(Object.fromEntries(cands.filter((c) => !c.dup && c.st.total > 0).map((c) => [c.key, true]))); }, [cands.length, from, to]);
  const chosen = cands.filter((c) => sel[c.key]);
  const go = () => { const recs = P.saveInvoicesBatch(chosen.map((c) => ({ ...c.st, issuedAt: issued }))); onDone(recs); };
  return (
    <Modal title="Générer les relevés de la période" subtitle="Un relevé par association ayant des séances validées" onClose={onClose} width={680}>
      <div className="row"><Field label="Du"><DateInput value={from} onChange={setFrom} /></Field><Field label="Au"><DateInput value={to} onChange={setTo} /></Field><Field label="Date des relevés"><DateInput value={issued} onChange={setIssued} /></Field></div>
      {cands.length === 0 ? <p className="help">Aucune association n'a de séance validée et facturable sur cette période.</p> : (
        <table className="table"><tbody>{cands.map((c) => <tr key={c.key}><td style={{ width: 28 }}><input type="checkbox" checked={!!sel[c.key]} onChange={(e) => setSel({ ...sel, [c.key]: e.target.checked })} /></td><td><b>{c.st.associationName}</b><br /><span className="help">{KINDS[c.st.kind].split(" (")[0]} · {c.st.rows.length} ligne(s){c.dup ? " · déjà facturé sur cette période" : ""}</span>{c.warn.length > 0 && <div style={{ fontSize: 12, color: "#B7791F" }}>⚠ {c.warn.join(" · ")}</div>}</td><td style={{ textAlign: "right" }}><b>{fmtMoney(c.st.total)}</b></td></tr>)}</tbody></table>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
        <span className="help">{chosen.length} relevé(s) · {fmtMoney(chosen.reduce((t, c) => t + c.st.total, 0))}</span>
        <span><button className="btn" onClick={onClose}>Annuler</button> <button className="btn btn-primary" disabled={!chosen.length} onClick={go}>Créer et imprimer</button></span>
      </div>
    </Modal>
  );
}

function Suivi({ invoices, onSent, onPay, onOpen }) {
  const groups = useMemo(() => {
    const m = new Map();
    [...invoices].sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1)).forEach((i) => { const k = i.associationName || "—"; if (!m.has(k)) m.set(k, []); m.get(k).push(i); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr"));
  }, [invoices]);
  const toSend = invoices.filter((i) => !i.sentAt).length;
  const unpaid = invoices.filter((i) => (i.amountPaid || 0) < i.total);
  if (invoices.length === 0) return <p className="help">Aucun relevé cette année.</p>;
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <span className={"tag " + (toSend ? "tag-amber" : "tag-green")}>{toSend} à envoyer</span>
        <span className={"tag " + (unpaid.length ? "tag-red" : "tag-green")}>{unpaid.length} à encaisser · {fmtMoney(round2(unpaid.reduce((t, i) => t + (i.total - (i.amountPaid || 0)), 0)))}</span>
      </div>
      <table className="table"><thead><tr><th>Destinataire / période</th><th>Réf.</th><th style={{ textAlign: "right" }}>Montant</th><th style={{ textAlign: "center" }}>Envoyé</th><th style={{ textAlign: "center" }}>Payé</th><th style={{ textAlign: "right" }}>Reste</th></tr></thead>
        {groups.map(([name, list]) => {
          const rest = round2(list.reduce((t, i) => t + (i.total - (i.amountPaid || 0)), 0));
          return (
            <tbody key={name}>
              <tr className="group-row"><td colSpan={5}><b>{name}</b></td><td style={{ textAlign: "right" }}><b style={{ color: rest > 0 ? "#B3402F" : "#2F7D5B" }}>{rest > 0 ? fmtMoney(rest) : "Tout est payé ✓"}</b></td></tr>
              {list.map((i) => {
                const paid = (i.amountPaid || 0) >= i.total;
                return (
                  <tr key={i.id}>
                    <td style={{ paddingLeft: 22 }}>{frShort(i.periodStart)} → {frShort(i.periodEnd)}</td>
                    <td><button className="link" onClick={() => onOpen(i)}>{i.number}</button></td>
                    <td style={{ textAlign: "right" }}>{fmtMoney(i.total)}</td>
                    <td style={{ textAlign: "center" }}><input type="checkbox" aria-label={`Envoyé : ${i.number}`} checked={!!i.sentAt} onChange={(e) => onSent(i, e.target.checked)} title={i.sentAt ? "Envoyé le " + frShort(i.sentAt.slice(0, 10)) : "Pas encore envoyé"} /></td>
                    <td style={{ textAlign: "center" }}><input type="checkbox" aria-label={`Payé : ${i.number}`} checked={paid} disabled={paid} onChange={() => onPay(i)} title={paid ? "Payé" : "Enregistrer le règlement"} /></td>
                    <td style={{ textAlign: "right" }}>{paid ? "—" : fmtMoney(round2(i.total - (i.amountPaid || 0)))}{!paid && i.dueDate && i.dueDate < todayKey() ? <div style={{ fontSize: 11, color: "#A32D2D" }}>en retard</div> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

export default function Facturation() {
  const P = usePlanner();
  const b = yearBounds(P.year);
  const [assocId, setAssoc] = useState("");
  const [kind, setKind] = useState("hourly");
  const [from, setFrom] = useState(b.start);
  const [to, setTo] = useState(b.end);
  const [issued, setIssued] = useState(todayKey());
  const [adhesion, setAdhesion] = useState(false);
  const [fixed, setFixed] = useState("");
  const [print, setPrint] = useState(null);
  const [archDir, setArchDir] = useState("");
  useEffect(() => { getArchiveDir().then(setArchDir).catch(() => {}); }, []);
  const [pay, setPay] = useState(null);
  const [filter, setFilter] = useState("all");
  const [batch, setBatch] = useState(false);
  // plusieurs associations à facturer pour la même période : on propose de tout préparer d'un coup
  const dueGroups = useMemo(() => { const m = new Map(); P.dueItems.filter((it) => it.type === "period" && it.kind === "hourly").forEach((it) => { const k = it.period.from + "|" + it.period.to; if (!m.has(k)) m.set(k, { from: it.period.from, to: it.period.to, label: it.label, n: 0 }); m.get(k).n++; }); return [...m.values()].filter((g) => g.n > 1); }, [P.dueItems]);
  const [batchPrint, setBatchPrint] = useState(null);
  const [view, setView] = useState("registre");
  const [tab, setTab] = useState(() => (P.dueItems.length ? "due" : "list"));
  const [coproAmt, setCoproAmt] = useState({});
  const prefill = React.useRef(null);
  const formRef = React.useRef(null);
  const assoc = P.associations.find((x) => x.id === assocId);

  // Raccourci venu du planning : on ouvre le bon onglet et on surligne la ligne concernée
  const [focusKey, setFocusKey] = useState(null);
  const [requal, setRequal] = useState(false);
  const [controlStart, setControlStart] = useState(null);
  useEffect(() => {
    const r = P.billingReq;
    if (!r) return;
    P.clearBillingReq();
    if (r.control) { setTab("control"); setControlStart(r.control); return; }
    // « Préparer » demandé depuis « À traiter » : on ouvre le formulaire pré-rempli
    if (r.prepare) {
      const a = P.associations.find((x) => x.id === r.prepare.assocId);
      if (!a) return P.notify("Réservation à nom libre : passez par « À facturer »", "error");
      prefill.current = { kind: a.billingMode || (P.stages.some((st) => st.associationId === a.id) ? "stage" : "hourly"), from: r.prepare.from, to: r.prepare.to };
      if (assocId === a.id) { setFrom(r.prepare.from); setTo(r.prepare.to); prefill.current = null; } else setAssoc(a.id);
      setTab("new");
      return;
    }
    if (r.invoiceId) {
      const inv = P.db.Invoice.find((i) => i.id === r.invoiceId);
      if (!inv) return P.notify("Ce relevé n'est plus dans le registre", "error");
      // un relevé d'une autre année scolaire : on bascule d'année pour qu'il soit visible
      if (inv.schoolYear && inv.schoolYear !== P.year) P.setYear(inv.schoolYear);
      setFilter("all"); setView("registre"); setTab("list"); setFocusKey("inv|" + inv.id);
      return;
    }
    const it = P.dueItems.find((x) => (x.type === "copro"
      ? x.session.id === r.sessionId
      : r.associationId && x.assoc.id === r.associationId && (x.kind === "stage") === !!r.stage && x.period.from <= r.date && r.date <= x.period.to));
    if (it) { setTab("due"); setFocusKey(it.key); return; }
    setTab("due");
    P.notify("Rien à facturer pour cette réservation : elle est peut-être déjà facturée, gratuite, ou encore à valider");
  }, [P.billingReq]);
  // La liste peut compter cinquante lignes : on amène la ligne surlignée à l'écran,
  // sinon le raccourci dépose l'utilisateur en haut de page sans rien lui montrer.
  const focusRow = useRef(null);
  useEffect(() => {
    if (!focusKey) return;
    const t0 = setTimeout(() => { try { focusRow.current && focusRow.current.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { /* vieux navigateur */ } }, 120);
    const t = setTimeout(() => setFocusKey(null), 12000);
    return () => { clearTimeout(t0); clearTimeout(t); };
  }, [focusKey]);
  const surligne = (k) => (focusKey === k ? { outline: "2px solid var(--primary)", outlineOffset: -2, background: "#FFF8E1" } : undefined);
  const refSi = (k) => (focusKey === k ? focusRow : null);

  useEffect(() => { setFrom(b.start); setTo(b.end); setAssoc(""); }, [P.year]);
  useEffect(() => {
    if (!assoc) return;
    const hasStage = P.stages.some((s) => s.associationId === assoc.id);
    setKind(assoc.billingMode || (hasStage ? "stage" : "hourly"));
    setAdhesion(!!assoc.billAdhesion && !P.invoices.some((i) => i.associationId === assoc.id && i.extras && i.extras.length));
    setFixed(String(assoc.fixedPrice || (P.org.fixedPrices && P.org.fixedPrices[0]) || ""));
    if (prefill.current) { const pf = prefill.current; prefill.current = null; setKind(pf.kind); setFrom(pf.from); setTo(pf.to); }
  }, [assocId]);

  const st = useMemo(() => {
    if (!assoc) return null;
    return buildStatement({ kind, assoc, sessions: P.allSessions(from, to), rooms: P.rooms, stages: P.db.Stage, floors: P.floors, from, to, fixedPrice: Number(String(fixed).replace(",", ".")) || 0, withAdhesion: adhesion, org: P.org, issuedAt: issued });
  }, [assoc, kind, from, to, fixed, adhesion, issued, P.allSessions, P.rooms, P.db.Stage, P.floors, P.org]);
  const empty = st && st.rows.length === 0;
  const checks = useMemo(() => {
    if (!assoc || !st || st.rows.length === 0) return [];
    const out = []; const add = (level, text, fix) => out.push({ level, text, fix });
    // Organismes BAFA : on connaît leur raison sociale et leur adresse, un clic suffit
    const known = bafaOrganism(assoc.name);
    const fixKnown = known && (!assoc.address || !assoc.billingName)
      ? { label: `Utiliser les coordonnées de ${known.billingName}`, run: () => P.updateAssociation(assoc.id, { billingName: assoc.billingName || known.billingName, address: assoc.address || known.address }) }
      : null;
    const mine = P.allSessions(from, to).filter((x) => x.associationId === assoc.id && !x.stageId);
    const pending = mine.filter((x) => x.status === "a_confirmer").length;
    const unit = kind === "stage" ? "stage(s)" : "séance(s)";
    add("ok", `${st.rows.length} ${unit} validée(s) incluse(s)${kind === "hourly" ? ` · ${Number(st.totalHours).toLocaleString("fr-FR")} h` : ""} · total ${fmtMoney(st.total)}`);
    if (kind !== "stage" && pending) add("warn", `${pending} séance(s) encore « à valider » sur cette période : elles ne sont pas comptées. Validez-les dans « À traiter » si elles ont eu lieu.`);
    // Un relevé à zéro vient presque toujours d'un tarif de salle laissé vide : on le dit
    // avant la création, en nommant les salles concernées, plutôt qu'après l'envoi.
    if (Number(st.total) === 0) {
      const sansTarif = [...new Set(st.rows.map((r) => r.room).filter(Boolean))]
        .filter((nom) => { const s = P.db.Room.find((x) => x.name === nom); return !s || !Number(s.rate); });
      add("warn", `Ce relevé est à 0 €.` + (sansTarif.length
        ? ` Aucun tarif n'est renseigné pour : ${sansTarif.join(", ")}. Réglages › Salles pour le compléter.`
        : ` Vérifiez le tarif de l'association et celui des salles avant de l'envoyer.`));
    }
    const dated = (r) => r.date || r.from;
    const dup = st.rows.filter((r) => P.db.Invoice.some((i) => i.associationId === assoc.id && (i.kind || "hourly") === kind && i.periodStart <= dated(r) && i.periodEnd >= dated(r))).length;
    if (dup) add("bad", `${dup} ${unit} déjà comprise(s) dans un relevé existant : risque de double facturation.`);
    if (kind === "hourly") { const free = st.rows.filter((r) => !r.rate).length; if (free) add("warn", `${free} séance(s) à 0 € / heure : vérifiez le tarif de la salle (Réglages › Salles).`); }
    if (kind === "hourly" && !adhesion && !P.db.Invoice.some((i) => i.associationId === assoc.id && i.schoolYear === P.year && i.extras && i.extras.length)) add("info", "L'adhésion n'est pas ajoutée (cochez la case si elle est due cette année).");
    if (st.total <= 0) add("bad", "Le montant total est nul.");
    add(assoc.email ? "ok" : "warn", assoc.email ? `E-mail de l'association : ${assoc.email}` : "Pas d'adresse e-mail pour cette association : l'envoi par e-mail sera à compléter (Réglages › Associations).");
    if (kind !== "fixed") add(assoc.address ? "ok" : "warn", assoc.address ? "Adresse présente sur le relevé" : "Pas d'adresse pour cette association : elle n'apparaîtra pas sur le relevé.", fixKnown);
    if (kind === "stage" && known && !assoc.billingName) add("info", `Le document portera « ${assoc.name} » comme destinataire.`, fixKnown);
    add(P.org.signImage ? "ok" : "warn", P.org.signImage ? "Signature présente" : "Signature non importée (Réglages › Organisation).");
    if (kind !== "fixed") add(P.org.ribImage ? "ok" : "warn", P.org.ribImage ? "RIB présent en bas de page" : "RIB non importé (Réglages › Organisation) : il n'apparaîtra pas en bas de page.");
    return out;
  }, [assoc, st, kind, from, to, adhesion, P.allSessions, P.db.Invoice, P.org.signImage, P.org.ribImage, P.year]);
  // À facturer : prépare le formulaire pour une période, ou crée directement le relevé d'une copropriété
  const prepare = (it) => {
    if (P.year !== schoolYearOf(todayKey())) P.setYear(schoolYearOf(todayKey()));
    prefill.current = { kind: it.kind, from: it.period.from, to: it.period.to };
    if (assocId === it.assoc.id) { setKind(it.kind); setFrom(it.period.from); setTo(it.period.to); prefill.current = null; } else setAssoc(it.assoc.id);
    setTab("new");
  };
  // Copropriété : prix fixe de la salle. Particulier : heures × tarif de la salle.
  const coproOf = (it) => {
    const room = P.rooms.find((r) => r.id === it.session.roomId);
    // réservation cochée sur plusieurs salles : une seule ligne, toutes les salles nommées
    const rooms = (it.sessions || [it.session]).map((x) => P.rooms.find((r) => r.id === x.roomId)).filter(Boolean);
    const part = payerKindOf(it.session) === "particulier";
    const hours = part ? durationHours(it.session.start, it.session.end) : 0;
    const suggested = part ? round2(hours * applicableRate(room, null, it.session.date)) : coproPrice(room, P.org);
    const amt = coproAmt[it.key] ?? String(suggested || "");
    return { room, rooms, amt, part, hours, price: Number(String(amt).replace(",", ".")) || 0 };
  };
  const createCopro = (it) => {
    const { room, rooms, price, part, hours } = coproOf(it);
    if (!(price > 0)) return P.notify(part ? "Indiquez le montant (ou réglez le tarif horaire de la salle dans Réglages › Salles)" : "Indiquez le montant (ou réglez le prix copropriété de la salle dans Réglages › Salles)", "error");
    const rec = P.saveInvoice(buildCoproStatement({ session: it.session, room, rooms, sessions: it.sessions, price, issuedAt: todayKey(), kind: part ? "hourly" : "fixed", hours: part ? hours : 0, name: part ? String(it.session.customName).trim() : undefined }));
    setPrint({ ...rec });
  };
  const skipCopro = (it) => P.ask(`Ne pas faire de relevé pour « ${it.label} » du ${frShort(it.session.date)} ?`, () => P.exemptSessions(it.sessions || [it.session], "Réservation sans relevé"));
  const coproItems = P.dueItems.filter((it) => it.type === "copro");
  const skipAllCopro = () => P.ask(`Écarter les ${coproItems.length} réservations à nom libre de la liste ? Aucun relevé de frais ne sera proposé pour elles (annulable avec ↶).`, () => P.exemptSessions(coproItems.flatMap((it) => it.sessions || [it.session]), `${coproItems.length} réservations sans relevé`));
  const create = () => {
    // le PDF part tout seul dans le dossier d'archivage ; l'aperçu reste ouvert pour imprimer ou envoyer
    const go = () => { const rec = P.saveInvoice(st); setPrint({ ...rec, __auto: canArchive() ? "save" : undefined }); };
    const bad = checks.filter((c) => c.level === "bad");
    if (bad.length) P.ask(`Le contrôle signale un problème : ${bad.map((c) => c.text).join(" ")} Créer le relevé quand même ?`, go); else go();
  };
  const status = (i) => (i.amountPaid >= i.total ? "Payé" : i.amountPaid > 0 ? "Partiellement payé" : "À régler");
  const mail = (i, relance, withFile) => {
    const a = P.associations.find((x) => x.id === i.associationId);
    const rest = fmtMoney(round2(i.total - i.amountPaid));
    const period = `du ${frShort(i.periodStart)} au ${frShort(i.periodEnd)}`;
    const sign = `\n\nCordialement,\n${P.org.signatory}\n${P.org.name}`;
    if (relance) P.patchInvoice(i.id, { lastReminderAt: new Date().toISOString(), reminders: (i.reminders || 0) + 1 });
    if (relance) { const m = relanceMail({ invoice: i, rest: round2(i.total - i.amountPaid), reminders: Number(i.reminders || 0), org: P.org, fr: { money: fmtMoney, shortDate: frShort } }); mailTo((a && a.email) || i.email, m.subject, m.body); }
    else if (i.coproBooking) mailTo(i.email || "", `Relevé de frais – mise à disposition de salle – ${P.org.name}`, `Bonjour,\n\nVeuillez trouver ci-joint le relevé de frais pour la mise à disposition de salle du ${frShort(i.periodStart)} (${i.associationName}), d'un montant de ${fmtMoney(i.total)}.\n\nNotre RIB est joint à ce message pour le règlement par virement.${sign}`);
    else mailTo((a && a.email) || i.email, `Relevé de frais ${i.number} – ${P.org.name}`, `Bonjour,\n\nVeuillez trouver ci-joint le relevé de frais (${period}) d'un montant de ${fmtMoney(i.total)}. Nos coordonnées bancaires figurent en bas du relevé.${sign}`);
  };
  // Dossier de rangement : une année civile, puis le type de document
  const archiveFolder = (i) => {
    const type = i.kind === "stage" ? "Stages BAFA" : i.kind === "fixed" || i.coproBooking ? "Copropriétés" : "Associations";
    return `${(i.issuedAt || todayKey()).slice(0, 4)}/${type}`;
  };
  // Archive le PDF dans le dossier d'archivage (sans boîte de dialogue) et garde la trace dans le relevé
  const archive = async (i, quiet) => {
    if (!canArchive()) { if (!quiet) P.notify("L'enregistrement PDF automatique n'est disponible que dans le logiciel installé", "error"); return null; }
    const r = await archivePdf(`${i.number}_${safeName(i.associationName)}`, archiveFolder(i));
    if (!r || !r.ok) { P.notify("PDF non enregistré : " + ((r && r.error) || "erreur"), "error"); return null; }
    P.patchInvoice(i.id, { archivedPath: r.path, archivedAt: new Date().toISOString() });
    if (!quiet) P.notify("PDF archivé : " + r.path);
    return r.path;
  };
  // Archive le PDF, affiche le fichier dans son dossier (pour le joindre) et ouvre le message pré-rempli
  const send = async (i) => {
    let file = i.archivedPath;
    if (canArchive()) { file = (await archive(i, true)) || file; if (i.coproBooking && P.org.ribImage) await archiveImage("RIB ACEL Saint-Medard", P.org.ribImage, archiveFolder(i)); if (file) await revealFile(file); }
    P.patchInvoice(i.id, { sentAt: new Date().toISOString() });
    mail(i, false, !!file);
  };
  useEffect(() => {
    if (!print || !print.__auto) return;
    const t = setTimeout(async () => {
      const { __auto, ...inv } = print;
      if (__auto === "save") { const f = await archive(inv, true); if (f) P.notify("PDF archivé : " + f); return; }   // l'aperçu reste ouvert
      if (__auto === "pdf") await archive(inv); else await send(inv);
      setPrint(null);
    }, 450);
    return () => clearTimeout(t);
  }, [print]);
  const chooseDir = async () => { const r = await chooseArchiveDir(); if (r && r.ok) setArchDir(r.dir); };
  // Retour vers le planning : la réservation d'origine, sinon le début de la période
  const auPlanning = (i) => {
    const sid = (i.sourceIds || [])[0];
    const bk = sid ? P.db.Booking.find((x) => x.id === String(sid).split(":")[1]) : null;
    P.requestOpenDay((sid && String(sid).split(":")[2]) || (bk && bk.startDate) || i.periodStart, bk ? bk.roomId : "");
  };
  const rows = P.invoices.filter((i) => filter === "all" || (filter === "unpaid" ? i.amountPaid < i.total : i.amountPaid >= i.total)).sort((a, c) => (filter === "unpaid" ? (a.dueDate || "") < (c.dueDate || "") ? -1 : 1 : 0));
  // contrôle de la numérotation : doublons et numéros manquants
  const numCheck = (() => {
    const nums = P.invoices.map((i) => (String(i.number).match(/-(\d+)$/) || [])[1]).filter(Boolean).map(Number).sort((a, c) => a - c);
    const dup = nums.filter((n, k) => k && n === nums[k - 1]);
    const gaps = []; for (let k = 1; k < nums.length; k++) for (let n = nums[k - 1] + 1; n < nums[k]; n++) gaps.push(n);
    return { dup: [...new Set(dup)], gaps };
  })();
  const paymentsCsv = () => { const rowsP = [["Date", "Numero", "Association", "Mode", "Montant", "Note"]]; P.invoices.forEach((i) => (i.payments || []).forEach((p) => rowsP.push([p.date, i.number, i.associationName, p.method, String(p.amount).replace(".", ","), p.note || ""]))); return rowsP.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n"); };
  const totalBilled = P.invoices.reduce((s, i) => s + i.total, 0), totalPaid = P.invoices.reduce((s, i) => s + i.amountPaid, 0);
  return (
    <div>
      <div className="seg page-tabs" role="tablist" aria-label="Relevés de frais" style={{ marginBottom: 12 }}>
        <button role="tab" title="Étape 1 : ce qui attend un relevé de frais. Le bouton prépare le document, il ne l’envoie pas." aria-selected={tab === "due"} className={tab === "due" ? "on" : ""} onClick={() => setTab("due")}>À facturer{P.dueCount > 0 ? ` (${P.dueCount})` : ""}</button>
        <button role="tab" title="Faire un relevé à la main, quand il ne vient pas de la liste : une période inhabituelle, un rattrapage." aria-selected={tab === "new"} className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}>Nouveau relevé</button>
        <button role="tab" title="Étape 2 : tous les relevés émis. Imprimer, envoyer, relancer, et enregistrer le règlement quand l’argent arrive." aria-selected={tab === "list"} className={tab === "list" ? "on" : ""} onClick={() => setTab("list")}>Registre et suivi{P.invoices.length > 0 ? ` (${P.invoices.length})` : ""}</button>
        <button role="tab" title="Étape 3, tous les deux mois : tous ceux qui sont venus sur la période, pour cocher qui a payé." aria-selected={tab === "control"} className={tab === "control" ? "on" : ""} onClick={() => setTab("control")}>Contrôle des paiements</button>
      </div>
      <p className="help" style={{ marginTop: -4, marginBottom: 10 }}>
        {tab === "due" && "Étape 1 — préparer. Ce qui attend un relevé : les associations dont la période est terminée, et les copropriétés et particuliers dès leur saisie."}
        {tab === "new" && "Un relevé fait à la main, pour les cas qui ne viennent pas de la liste : une période inhabituelle, un rattrapage."}
        {tab === "list" && "Étape 2 — envoyer et encaisser. Tous les relevés émis : imprimer, envoyer, relancer, et enregistrer le règlement quand l’argent arrive."}
        {tab === "control" && "Étape 3 — vérifier, tous les deux mois. Tous ceux qui sont venus sur la période, pour cocher qui a payé sans oublier la petite association venue une fois."}
      </p>
      {tab === "control" && <PayControl startPeriod={controlStart} onPrepare={(row, f, t) => {
        const a = P.associations.find((x) => x.id === row.assocId);
        if (!a) return P.notify("Réservation à nom libre : passez par « À facturer »", "error");
        prefill.current = { kind: a.billingMode || (P.stages.some((st) => st.associationId === a.id) ? "stage" : "hourly"), from: f, to: t };
        if (assocId === a.id) { setFrom(f); setTo(t); prefill.current = null; } else setAssoc(a.id);
        setTab("new");
      }} />}
      {tab === "due" && <div className="card" style={{ marginBottom: 14 }}>
        <h2 className="serif" style={{ marginBottom: 4 }}>À facturer {P.dueCount > 0 && <span className="count">{P.dueCount}</span>}{P.dueItems.length > P.dueCount && <span className="help" style={{ fontSize: 13, marginLeft: 8 }}>+ {P.dueItems.length - P.dueCount} à venir</span>}</h2>
        <p className="help" style={{ marginBottom: 8 }}>Les relevés à préparer : fin de période atteinte (ou à moins de 6 jours), séances non encore facturées. La périodicité se règle par association (Réglages › Associations › Relevé de frais). Les copropriétés et les particuliers apparaissent dès que la réservation est saisie, même pour une date à venir.</p>
        {(dueGroups.length > 0 || coproItems.length >= 3) && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>{dueGroups.map((g) => <button key={g.from + g.to} className="btn" onClick={() => setBatch({ from: g.from, to: g.to, kind: "hourly" })}>Préparer les {g.n} relevés « {g.label} » en une fois</button>)}{coproItems.length >= 3 && <button className="btn" onClick={() => setRequal(true)}>Requalifier les noms libres…</button>}{coproItems.length >= 3 && <button className="btn" onClick={skipAllCopro}>Écarter les {coproItems.length} réservations à nom libre…</button>}</div>}
        {P.dueItems.length === 0 ? <p className="help">Rien à facturer pour le moment. ✓</p> : (
          <table className="table"><tbody>
            {P.dueItems.map((it) => it.type === "period" ? (
              <tr key={it.key} ref={refSi(it.key)} style={surligne(it.key)}>
                <td><b>{it.assoc.name}</b><br /><span className="help">{KINDS[it.kind].split(" (")[0]} · {FREQ_SHORT[it.freq] || ""}</span></td>
                <td>{it.label}<br /><span className="help">{frShort(it.period.from)} → {frShort(it.period.to)}</span></td>
                <td>{it.count} {it.kind === "stage" ? "jour(s) de stage" : "séance(s)"}</td>
                <td>{it.status === "overdue" ? <span className="tag tag-red">À facturer</span> : <span className="tag tag-amber">Fin de période proche</span>}</td>
                <td style={{ textAlign: "right" }}><button className="btn btn-primary" onClick={() => prepare(it)}>Préparer le relevé</button></td>
              </tr>
            ) : (() => { const c = coproOf(it); return (
              <tr key={it.key} ref={refSi(it.key)} style={surligne(it.key)}>
                <td><b>{it.label}</b><br /><span className="help">{c.part ? `Particulier · ${c.hours} h au tarif de la salle` : "Copropriété · prix fixe de la salle"}</span></td>
                <td>{frShort(it.session.date)}<br /><span className="help">{c.rooms.length ? c.rooms.map((r) => r.name).join(" · ") : "?"} · {it.session.start}–{it.session.end}</span></td>
                <td><span className="help">Montant (€)</span> <input className="planner-field" style={{ width: 84 }} inputMode="decimal" value={c.amt} onChange={(e) => setCoproAmt({ ...coproAmt, [it.key]: e.target.value.replace(/[^0-9.,]/g, "") })} />{c.rooms.length > 1 && <><br /><span className="help">{c.rooms.length} salles : vérifiez le montant</span></>}</td>
                <td>{it.status === "overdue" ? <span className="tag tag-red">À facturer</span> : <span className="tag tag-amber">À venir</span>}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}><button className="btn btn-primary" onClick={() => createCopro(it)}>Créer le relevé</button> <button className="link" onClick={() => skipCopro(it)}>Pas de relevé</button></td>
              </tr>); })())}
          </tbody></table>
        )}
      </div>}
      {tab === "new" && <div className="card" style={{ marginBottom: 14 }} ref={formRef}>
        <h2 className="serif" style={{ marginBottom: 8 }}>Nouveau relevé de frais</h2>
        <div className="row">
          <Field label="Association / copropriété"><select className="planner-field" value={assocId} onChange={(e) => setAssoc(e.target.value)}><option value="">— Choisir —</option>{P.associations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Modèle"><select className="planner-field" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        <div className="row">
          <Field label="Du"><DateInput value={from} onChange={setFrom} /></Field>
          <Field label="Au"><DateInput value={to} onChange={setTo} /></Field>
          <Field label="Date du relevé"><DateInput value={issued} onChange={setIssued} /></Field>
          {kind === "fixed" && <Field label="Prix fixe par réservation (€)" help="Selon la taille de la copropriété"><input className="planner-field" list="fixed-prices" inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value.replace(/[^0-9.,]/g, ""))} /><datalist id="fixed-prices">{(P.org.fixedPrices || []).map((p) => <option key={p} value={p} />)}</datalist></Field>}
        </div>
        {kind === "hourly" && <label style={{ fontSize: 13, display: "block", marginBottom: 8 }}><input type="checkbox" checked={adhesion} onChange={(e) => setAdhesion(e.target.checked)} /> Ajouter l'adhésion ({fmtMoney(P.org.adhesionAmount)})</label>}
        {assoc && empty && <div className="banner banner-amber">Aucune séance validée et facturable sur cette période pour ce modèle. {kind === "stage" ? "Vérifiez qu'un stage validé existe pour cette association." : "Les séances en attente, refusées ou gratuites ne sont pas comptées."}</div>}
        {assoc && !empty && (
          <>
            <div className="checklist" aria-label="Contrôle avant création">
              <b style={{ fontSize: 13 }}>Contrôle avant création</b>
              {checks.map((c, k) => <div key={k} className={"check check-" + c.level}><span aria-hidden="true">{{ ok: "✓", warn: "⚠", bad: "✗", info: "ℹ" }[c.level]}</span><span>{c.text}{c.fix && <> <button className="link" onClick={c.fix.run}>{c.fix.label}</button></>}</span></div>)}
            </div>
            <p className="help" style={{ margin: "4px 0 6px" }}>Aperçu du relevé :</p>
            <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "auto", maxHeight: 480, background: "#fff" }}><StatementView st={st} /></div>
            <div style={{ textAlign: "right", marginTop: 10 }}><button className="btn btn-primary" onClick={create}>Enregistrer et imprimer</button></div>
          </>
        )}
        {!assoc && <p className="help">Choisissez une association pour voir l'aperçu et le contrôle. Pour une copropriété saisie en nom libre dans le planning, passez par l'onglet « À facturer ».</p>}
      </div>}
      {tab === "list" && <div className="card">
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
          <h2 className="serif" style={{ marginRight: "auto" }}>Relevés de frais {b.start.slice(0, 4)}-{b.end.slice(0, 4)}</h2>
          <div className="seg" role="group" aria-label="Affichage des relevés"><button className={view === "registre" ? "on" : ""} onClick={() => setView("registre")}>Registre</button><button className={view === "suivi" ? "on" : ""} onClick={() => setView("suivi")}>Suivi (check-list)</button></div>
          <span className="help">Total {fmtMoney(totalBilled)} · Encaissé {fmtMoney(totalPaid)} · Reste {fmtMoney(round2(totalBilled - totalPaid))}</span>
          <select className="planner-field" style={{ width: 140 }} value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">Tous</option><option value="unpaid">À encaisser</option><option value="paid">Payés</option></select>
          <button className="btn" onClick={() => setBatch(true)}>Générer les relevés d'une période</button>
          <button className="btn" onClick={() => download(`encaissements-${P.year}.csv`, "text/csv", "\ufeff" + paymentsCsv())}>Export compta (règlements)</button><button className="btn" onClick={() => download(`releves-de-frais-${P.year}.csv`, "text/csv", invoicesCsv(rows))}>Exporter CSV</button>
        </div>
        {(numCheck.dup.length > 0 || numCheck.gaps.length > 0) && <div className="banner banner-amber" style={{ marginBottom: 8 }}>Numérotation : {numCheck.dup.length > 0 && <>numéro(s) en double ({numCheck.dup.join(", ")}). </>}{numCheck.gaps.length > 0 && <>numéro(s) manquant(s) ({numCheck.gaps.slice(0, 8).join(", ")}{numCheck.gaps.length > 8 ? "…" : ""}) — probablement des relevés supprimés.</>}</div>}
        {canArchive() && <div className="help" style={{ marginBottom: 8 }}>Dossier d'archivage des PDF : <b>{archDir}</b> <button className="link" onClick={chooseDir}>Changer</button><button className="link" onClick={openArchiveDir}>Ouvrir</button><div>Chaque relevé créé y est déposé automatiquement, rangé par année puis par type : Associations, Copropriétés, Stages BAFA. Pour les retrouver sur les deux postes, choisissez un dossier du Drive partagé.</div></div>}
        {view === "suivi" && <Suivi invoices={P.invoices} onSent={(i, v) => P.patchInvoice(i.id, { sentAt: v ? new Date().toISOString() : null })} onPay={setPay} onOpen={setPrint} />}
        {view === "registre" && (rows.length === 0 ? <p className="help">Aucun relevé de frais.</p> : (
          <table className="table"><thead><tr><th>Réf.</th><th>Destinataire</th><th>Modèle</th><th>Période</th><th style={{ textAlign: "right" }}>Total</th><th style={{ textAlign: "right" }}>Réglé</th><th>Statut</th><th></th></tr></thead>
            <tbody>{rows.map((i) => <tr key={i.id} ref={refSi("inv|" + i.id)} style={surligne("inv|" + i.id)}><td>{i.number}</td><td>{i.associationName}</td><td className="help">{KINDS[i.kind] ? KINDS[i.kind].split(" (")[0] : "—"}</td><td>{frShort(i.periodStart)} → {frShort(i.periodEnd)}</td><td style={{ textAlign: "right" }}>{fmtMoney(i.total)}</td><td style={{ textAlign: "right" }}>{fmtMoney(i.amountPaid)}</td>
              <td><span className={"tag " + (i.amountPaid >= i.total ? "tag-green" : i.amountPaid > 0 ? "tag-amber" : "tag-red")}>{status(i)}</span>{i.lastReminderAt && <div className="help" style={{ fontSize: 11 }}>relancé {i.reminders > 1 ? i.reminders + " fois, " : ""}le {frShort(i.lastReminderAt.slice(0, 10))}</div>}{i.amountPaid < i.total && i.dueDate && i.dueDate < todayKey() && <div style={{ fontSize: 11, color: "#A32D2D", fontWeight: 600 }}>en retard de {Math.round((Date.parse(todayKey()) - Date.parse(i.dueDate)) / 86400000)} j</div>}{(i.sentAt || i.archivedAt) && <div className="help" style={{ fontSize: 11 }} title={i.archivedPath || ""}>{i.archivedAt ? "📁 archivé" : ""}{i.archivedAt && i.sentAt ? " · " : ""}{i.sentAt ? "✉ envoyé " + frShort(i.sentAt.slice(0, 10)) : ""}</div>}</td>
              <td style={{ whiteSpace: "nowrap" }}><button className="link" onClick={() => auPlanning(i)} title="Ouvrir la réservation dans le planning">Au planning</button><button className="link" onClick={() => setPrint(i)}>Imprimer</button>{canArchive() && <button className="link" onClick={() => setPrint({ ...i, __auto: "pdf" })}>PDF</button>}<button className="link" onClick={() => (canArchive() ? setPrint({ ...i, __auto: "mail" }) : mail(i, false))}>E-mail</button>{i.amountPaid < i.total && <button className="link" onClick={() => mail(i, true)}>Relance</button>}{i.amountPaid < i.total && <button className="link" onClick={() => setPay(i)}>Règlement</button>}<button className="link link-danger" onClick={() => P.ask("Supprimer ce relevé de frais ?", () => P.deleteInvoice(i.id))}>Supprimer</button></td></tr>)}</tbody></table>
        ))}
      </div>}
      {print && <PrintLayer onClose={() => setPrint(null)} title={`Relevé de frais ${print.number}`} pdfName={`releve-de-frais-${print.number}`} extra={(!print.__auto || print.__auto === "save") && <>{canArchive() && <button className="btn btn-primary" onClick={() => archive(print)}>Archiver le PDF</button>}<button className="btn" onClick={() => send(print)}>Envoyer par e-mail</button></>}><StatementView st={print} /></PrintLayer>}
      {batch && <BatchModal initial={batch === true ? null : batch} onClose={() => setBatch(false)} onDone={(recs) => { setBatch(false); setBatchPrint(recs); }} />}
      {batchPrint && <PrintLayer onClose={() => setBatchPrint(null)} title={`${batchPrint.length} relevé(s) de frais`} pdfName="releves-de-frais">{batchPrint.map((r, i) => <div key={r.id} className={i < batchPrint.length - 1 ? "sheet-break" : ""}><StatementView st={r} /></div>)}</PrintLayer>}
      {pay && <PaymentModal inv={pay} onClose={() => setPay(null)} />}
      {requal && <RequalifyModal onClose={() => setRequal(false)} />}
    </div>
  );
}
