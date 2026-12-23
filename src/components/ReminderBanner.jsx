import React, { useMemo, useState } from "react";
import { usePlanner } from "../lib/planner/PlannerContext.jsx";
import { reminderSummary, hideUntilTomorrow } from "../lib/planner/reminders.js";
import { fmtMoney } from "../lib/planner/format.js";
import { todayKey, frShort } from "../lib/planner/dates.js";
import RelanceModal from "./RelanceModal.jsx";

const CLE = "salleplan.rappel.masque";

// Le rappel des paiements : visible dès l'ouverture, sur toutes les pages, et
// qu'on peut mettre de côté jusqu'au lendemain. Il ne parle que de deux choses :
// l'argent qui n'est pas rentré, et le contrôle des paiements de la période échue.
export default function ReminderBanner() {
  const P = usePlanner();
  const [masque, setMasque] = useState(() => { try { return localStorage.getItem(CLE) || null; } catch (e) { return null; } });
  const [relances, setRelances] = useState(false);

  const r = useMemo(() => reminderSummary({
    invoices: P.db.Invoice, year: P.year, today: todayKey(),
    hiddenUntil: masque, controlDoneFor: (P.org && P.org.controlDoneFor) || null,
  }), [P.db.Invoice, P.year, masque, P.org]);

  const plusTard = () => {
    const d = hideUntilTomorrow();
    try { localStorage.setItem(CLE, d); } catch (e) { /* navigation privée */ }
    setMasque(d);
  };

  if (!r.show) return null;
  const n = r.late.length;
  return (
    <>
      <div className="banner banner-amber" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "0 0 10px" }}>
        <span style={{ flex: "1 1 320px" }}>
          {n > 0 && <><b>{n} relevé{n > 1 ? "s" : ""} de frais en retard</b> — {fmtMoney(r.total)} en attente{r.late[0] ? `, le plus ancien depuis ${r.late[0].daysLate} jours` : ""}.{" "}</>}
          {r.controle && <>Le contrôle des paiements <b>{r.controle.label}</b> est à faire (période terminée le {frShort(r.controle.to)}).</>}
        </span>
        {n > 0 && <button className="btn btn-primary" onClick={() => setRelances(true)}>Voir les retards</button>}
        {r.controle && <button className="btn" onClick={() => P.requestBilling({ control: r.controle.from })}>Contrôle des paiements</button>}
        <button className="link" onClick={plusTard}>Plus tard</button>
      </div>
      {relances && <RelanceModal onClose={() => setRelances(false)} late={r.late} />}
    </>
  );
}
