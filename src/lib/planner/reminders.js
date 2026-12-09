import { todayKey, addDays } from "./dates.js";
import { periodsFor } from "./billing.js";

// Ce qui mérite d'être signalé à l'ouverture : l'argent qui n'est pas rentré,
// et la période de contrôle qui vient de se terminer. Rien d'autre : un bandeau
// qui parle tous les jours finit par ne plus être lu.

const reste = (i) => Math.round((Number(i.total || 0) - Number(i.amountPaid || 0)) * 100) / 100;
const jours = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

/** Relevés non réglés dont l'échéance est passée, du plus ancien au plus récent. */
export function lateInvoices(invoices, today = todayKey()) {
  return (invoices || [])
    .filter((i) => reste(i) > 0.005 && i.dueDate && i.dueDate < today)
    .map((i) => ({
      invoice: i, number: i.number, name: i.associationName, rest: reste(i),
      daysLate: jours(i.dueDate, today),
      reminders: Number(i.reminders || 0),
      lastReminderAt: i.lastReminderAt || null,
      // relancé il y a moins de 15 jours : on laisse le temps de répondre
      quiet: !!(i.lastReminderAt && jours(i.lastReminderAt.slice(0, 10), today) < 15),
    }))
    .sort((a, b) => b.daysLate - a.daysLate);
}

/**
 * La période de contrôle qui vient de se terminer, si elle s'est terminée
 * il y a moins de `fenetre` jours : c'est le moment de pointer les paiements.
 */
export function justEndedPeriod(year, today = todayKey(), fenetre = 21) {
  const finies = [...periodsFor("bimonthly", year - 1), ...periodsFor("bimonthly", year)]
    .filter((p) => p.to < today && jours(p.to, today) <= fenetre)
    .sort((a, b) => b.to.localeCompare(a.to));
  return finies[0] || null;
}

/** Tout le rappel en une fois. `hidden` = date jusqu'à laquelle l'utilisateur l'a mis de côté. */
export function reminderSummary({ invoices, year, today = todayKey(), hiddenUntil = null, controlDoneFor = null }) {
  const late = lateInvoices(invoices, today);
  const aRelancer = late.filter((l) => !l.quiet);
  const periode = justEndedPeriod(year, today);
  const controle = periode && controlDoneFor !== periode.from ? periode : null;
  const total = Math.round(late.reduce((t, l) => t + l.rest, 0) * 100) / 100;
  const show = (late.length > 0 || !!controle) && !(hiddenUntil && hiddenUntil >= today);
  return { late, aRelancer, controle, total, show };
}

/** Jusqu'à quand masquer le bandeau quand on clique « Plus tard » : demain. */
export const hideUntilTomorrow = (today = todayKey()) => addDays(today, 1);

/**
 * Le texte de la relance, au même endroit pour les deux boutons qui relancent
 * (le registre et la fenêtre des retards), et testable sans ouvrir de messagerie.
 * `fr` = { money, shortDate } pour rester indépendant du formatage.
 */
export function relanceMail({ invoice, rest, reminders = 0, org, fr }) {
  const periode = `du ${fr.shortDate(invoice.periodStart)} au ${fr.shortDate(invoice.periodEnd)}`;
  const suite = reminders >= 1 ? "\n\nCe message fait suite à notre précédent rappel." : "";
  const sign = `\n\nCordialement,\n${(org && org.signatory) || ""}\n${(org && org.name) || ""}`;
  return {
    subject: `Relance – relevé de frais ${invoice.number}`,
    body: `Bonjour,\n\nSauf erreur de notre part, le relevé de frais ${invoice.number} (${periode}) d'un montant restant dû de ${fr.money(rest)} n'a pas encore été réglé.${suite}\n\nMerci de nous adresser votre règlement.${sign}`,
  };
}
