import React, { useState } from "react";
import { Modal } from "./ui.jsx";
import { usePlanner } from "../lib/planner/PlannerContext.jsx";
import { fmtMoney } from "../lib/planner/format.js";
import { frShort } from "../lib/planner/dates.js";
import { relanceMail } from "../lib/planner/reminders.js";

const mailTo = (to, subject, body) => { window.location.href = `mailto:${encodeURIComponent(to || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; };

// Les relevés en retard, du plus ancien au plus récent, avec le brouillon de relance
// prêt à relire. Un brouillon à la fois : ouvrir dix fenêtres d'Outlook d'un coup ne
// rend service à personne, et chaque relance mérite un regard avant de partir.
export default function RelanceModal({ onClose, late }) {
  const P = usePlanner();
  const [fait, setFait] = useState({});

  const destinataire = (i) => {
    const a = P.associations.find((x) => x.id === i.associationId);
    return (a && a.email) || i.email || "";
  };
  const brouillon = (l) => {
    const i = l.invoice;
    const m = relanceMail({ invoice: i, rest: l.rest, reminders: l.reminders, org: P.org, fr: { money: fmtMoney, shortDate: frShort } });
    P.patchInvoice(i.id, { lastReminderAt: new Date().toISOString(), reminders: l.reminders + 1 });
    setFait({ ...fait, [i.id]: true });
    mailTo(destinataire(i), m.subject, m.body);
  };
  const voirReleve = (l) => { P.requestBilling({ invoiceId: l.invoice.id }); onClose(); };

  const total = Math.round(late.reduce((t, l) => t + l.rest, 0) * 100) / 100;
  const sansEmail = late.filter((l) => !destinataire(l.invoice)).length;

  return (
    <Modal title="Relevés de frais en retard" onClose={onClose} width={880}>
      <p className="help" style={{ marginBottom: 10 }}>
        {late.length} relevé{late.length > 1 ? "s" : ""} non réglé{late.length > 1 ? "s" : ""} au-delà de l'échéance, {fmtMoney(total)} en attente.
        « Relancer » ouvre un brouillon dans votre messagerie : vous le relisez avant d'envoyer, et le relevé est
        marqué comme relancé. Une relance envoyée il y a moins de quinze jours est signalée, pour laisser le temps de répondre.
        {sansEmail > 0 && <> {sansEmail} n'{sansEmail > 1 ? "ont" : "a"} pas d'adresse e-mail : à renseigner dans Réglages › Associations.</>}
      </p>
      <div style={{ maxHeight: "56vh", overflow: "auto" }}>
        <table className="table"><tbody>
          {late.map((l) => (
            <tr key={l.invoice.id} style={fait[l.invoice.id] ? { opacity: 0.55 } : undefined}>
              <td>
                <b>{l.name}</b><br />
                <span className="help">{l.number} · échéance dépassée de {l.daysLate} jour{l.daysLate > 1 ? "s" : ""}</span>
              </td>
              <td style={{ whiteSpace: "nowrap" }}><b>{fmtMoney(l.rest)}</b></td>
              <td>
                {l.reminders > 0
                  ? <span className={l.quiet ? "tag" : "tag tag-amber"}>{l.reminders} relance{l.reminders > 1 ? "s" : ""}{l.lastReminderAt ? ` · ${frShort(l.lastReminderAt.slice(0, 10))}` : ""}</span>
                  : <span className="tag tag-red">Jamais relancé</span>}
              </td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                <button className="link" onClick={() => voirReleve(l)}>Voir le relevé</button>
                <button className={l.quiet && !fait[l.invoice.id] ? "link" : "btn btn-primary"} onClick={() => brouillon(l)} disabled={!destinataire(l.invoice)}
                  title={destinataire(l.invoice) ? (l.quiet ? "Déjà relancé il y a moins de quinze jours" : "") : "Aucune adresse e-mail pour ce destinataire"}>
                  {fait[l.invoice.id] ? "Relancer à nouveau" : "Relancer"}
                </button>
              </td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <div className="row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
