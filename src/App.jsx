import React, { useState } from "react";
import { PlannerProvider, usePlanner } from "./lib/planner/PlannerContext.jsx";
import { ACTORS } from "./lib/planner/actor.js";
import { yearLabel } from "./lib/planner/dates.js";
import Planning from "./pages/Planning.jsx";
import Facturation from "./pages/Facturation.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Historique from "./pages/Historique.jsx";
import Dossier from "./pages/Dossier.jsx";
import Traiter, { useTodoCounts } from "./pages/Traiter.jsx";
import SettingsModal from "./components/SettingsModal.jsx";
import GlobalSearch from "./components/GlobalSearch.jsx";
import ReminderBanner from "./components/ReminderBanner.jsx";
import { Modal } from "./components/ui.jsx";

function ActorGate() {
  const P = usePlanner();
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div className="card" style={{ textAlign: "center", padding: 32, maxWidth: 380 }}>
        <h1 className="serif" style={{ marginBottom: 6 }}>Planning des salles</h1>
        <p className="help" style={{ marginBottom: 18 }}>Qui utilise le planning ? Vos modifications seront signées dans l'historique.</p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>{ACTORS.map((a) => <button key={a} className="btn btn-primary" style={{ height: 46, minWidth: 120, fontSize: 15 }} onClick={() => P.setActor(a)}>{a}</button>)}</div>
      </div>
    </div>
  );
}

const SHORTCUTS = [["N", "Nouvelle réservation"], ["T", "Aujourd'hui"], ["← / →", "Période précédente / suivante"], ["1 2 3", "Vues Salles, Mois, Jour"], ["Ctrl + K", "Rechercher partout : association, réservation, relevé"], ["/", "Rechercher dans le planning"], ["Ctrl + Z", "Annuler — à répéter pour remonter jusqu'à 20 actions"], ["?", "Afficher cette aide"]];

function SyncChip() {
  const P = usePlanner(); const s = P.sync;
  if (!s.enabled) return null;
  const txt = { saved: "Enregistré", saving: "Enregistrement…", conflict: "Conflit de données", error: "Erreur d'enregistrement", local: "" }[s.status] || "";
  const bad = s.status === "conflict" || s.status === "error";
  return <span title={(s.shared ? "Dossier partagé : " : "Dossier : ") + s.dir + (s.error ? "\n" + s.error : "")} style={{ fontSize: 12, padding: "4px 10px", borderRadius: 999, background: bad ? "#FCEBEB" : "#E3EFE9", color: bad ? "#791F1F" : "#085041" }}>{s.shared ? "☁ " : "💾 "}{txt}{s.others && s.others.length > 0 && <b style={{ marginLeft: 8 }}>· {s.others.join(", ")} {s.others.length > 1 ? "sont connectés" : "est connecté(e)"}</b>}</span>;
}

function SharedHint() {
  const P = usePlanner(); const s = P.sync;
  const [hide, setHide] = useState(() => { try { return window.localStorage.getItem("salleplan.ui.sharedHint") === "1"; } catch (e) { return false; } });
  if (!s.enabled || s.shared || hide) return null;
  const pick = async () => { const r = await P.chooseFolder(); if (r.canceled) return; if (r.exists) P.ask(`Ce dossier contient déjà un planning${r.savedBy ? ` (dernière modification par ${r.savedBy})` : ""}. L'utiliser sur cet ordinateur ? (« Annuler » = rester sur le dossier précédent)`, () => P.adoptFolder(true), () => P.revertFolder(r.prevDir)); else P.ask("Ce dossier ne contient pas encore de planning. Y enregistrer les données de cet ordinateur ?", () => P.adoptFolder(false), () => P.revertFolder(r.prevDir)); };
  const close = () => { try { window.localStorage.setItem("salleplan.ui.sharedHint", "1"); } catch (e) { /* ignoré */ } setHide(true); };
  return (
    <div className="banner banner-amber no-print" style={{ margin: "10px 16px 0" }}>
      <b>Ce logiciel utilise pour l'instant des données propres à cet ordinateur.</b> Si votre planning est déjà enregistré dans un dossier partagé (Drive, OneDrive…), choisissez ce dossier pour retrouver les mêmes informations que sur l'autre ordinateur.{" "}
      <button className="btn btn-primary" onClick={pick}>Choisir le dossier partagé…</button> <button className="link" onClick={close}>Plus tard</button>
    </div>
  );
}

// Rappel d'archivage : réapparaît tous les 30 jours tant qu'une vieille année est là
const ARCH_SNOOZE = "salleplan.archive.snooze";
function ArchiveBanner({ onOpen }) {
  const P = usePlanner();
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem(ARCH_SNOOZE) || 0) > Date.now(); } catch (e) { return false; } });
  if (hidden || P.archivable.length === 0) return null;
  const n = P.archivable.length, total = P.archivable.reduce((t, g) => t + g.total, 0);
  const later = () => { try { localStorage.setItem(ARCH_SNOOZE, String(Date.now() + 30 * 864e5)); } catch (e) { /* ignoré */ } setHidden(true); };
  return (
    <div className="banner banner-amber no-print" style={{ margin: "10px 16px 0" }}>
      <b>📦 Pensez à archiver</b> — {n === 1 ? `l'année ${yearLabel(P.archivable[0].year)} a` : `${n} années ont`} plus de {P.keepYears} ans ({total} éléments). Les archiver les range dans le dossier « archives » et garde le planning rapide. Rien n'est perdu.{" "}
      <button className="link" onClick={onOpen}>Archiver maintenant</button>
      <button className="link" onClick={later}>Plus tard</button>
    </div>
  );
}

// Choisir une année scolaire au-delà de celles proposées (le logiciel n'a pas de limite)
function YearPicker({ onClose }) {
  const P = usePlanner();
  const [v, setV] = useState(String(P.year + 1));
  const n = Number(v);
  const ok = Number.isInteger(n) && n >= 2000 && n <= 2199;
  const go = () => { if (ok) { P.setYear(n); onClose(); } };
  return (
    <Modal title="Aller à une autre année scolaire" onClose={onClose} width={420}>
      <p className="help">Saisissez l'année de septembre. Par exemple 2035 pour l'année scolaire 2035-2036.</p>
      <input className="planner-field" type="number" min="2000" max="2199" value={v} autoFocus onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} aria-label="Année de septembre" />
      <p className="help" style={{ marginTop: 6 }}>{ok ? yearLabel(n) : "Entrez une année entre 2000 et 2199."}</p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button className="btn" onClick={onClose}>Annuler</button><button className="btn btn-primary" disabled={!ok} onClick={go}>Afficher {ok ? yearLabel(n) : ""}</button></div>
    </Modal>
  );
}

function ConflictBanner() {
  const P = usePlanner(); const s = P.sync;
  if (!s.enabled || s.status !== "conflict") return null;
  return (
    <div className="banner banner-red no-print" style={{ margin: "10px 16px 0" }}>
      <b>Les données ont été modifiées sur un autre poste{s.remoteBy ? ` (${s.remoteBy})` : ""}</b> pendant que vous travailliez. Que faire ?{" "}
      <button className="link" onClick={() => P.ask("Recharger les données partagées ? Vos dernières modifications non enregistrées seront perdues.", () => P.reloadRemote())}>Recharger les données de l'autre poste</button>
      <button className="link link-danger" onClick={() => P.ask("Écraser les données partagées par celles de cet ordinateur ?", () => P.overwriteRemote())}>Garder mes données (écraser)</button>
    </div>
  );
}

function CopiesBanner() {
  const P = usePlanner(); const s = P.sync;
  if (!s.enabled || !s.copies || s.copies.length === 0) return null;
  return (
    <div className="banner banner-amber no-print" style={{ margin: "10px 16px 0" }}>
      <b>Le dossier partagé contient {s.copies.length} copie(s) « en conflit » du fichier de données</b> ({s.copies.slice(0, 2).join(", ")}{s.copies.length > 2 ? "…" : ""}). Cela arrive quand les deux ordinateurs enregistrent au même moment : le service de synchronisation garde les deux versions. Vérifiez que le planning affiché est complet, puis supprimez ces copies. <button className="link" onClick={() => P.openFolder()}>Ouvrir le dossier</button>
    </div>
  );
}

// Chaque page porte une phrase qui dit à quoi elle sert : elle s'affiche au survol
// dans le menu, et en haut de la page elle-même.
const PAGES = [
  ["planning", "Planning", "📅", Planning, "Le calendrier des salles : on y enregistre les réservations, on y voit qui occupe quoi."],
  ["traiter", "À traiter", "✅", Traiter, "Ce qui bloque le planning : les demandes en attente de validation, et les créneaux qui se chevauchent. Rien à voir avec la facturation."],
  ["facturation", "Relevés de frais", "🧾", Facturation, "Tout l'argent : préparer les relevés, les imprimer ou les envoyer, puis cocher qui a payé."],
  ["dashboard", "Tableau de bord", "📊", Dashboard, "Les chiffres de l'année, la liste des associations locataires et les conventions."],
  ["historique", "Historique", "🕘", Historique, "Qui a modifié quoi, et quand. Signé Katell ou Pierre."],
  ["dossier", "Dossier", "📖", Dossier, "Le mode d'emploi complet du logiciel."],
];

function Shell() {
  const P = usePlanner();
  const [page, setPage] = useState("planning");
  const [settings, setSettings] = useState(false);
  const [help, setHelp] = useState(false);
  const [more, setMore] = useState(false);
  // La phrase d'explication en haut de chaque page : utile au début, de la place perdue ensuite.
  // Le choix est gardé d'une fois sur l'autre.
  const [aide, setAideEtat] = useState(() => {
    try { return localStorage.getItem("salleplan.aidePage") !== "non"; } catch (e) { return true; }
  });
  const setAide = (v) => { setAideEtat(v); try { localStorage.setItem("salleplan.aidePage", v ? "oui" : "non"); } catch (e) { /* ignoré */ } };
  const [pickYear, setPickYear] = useState(false);
  React.useEffect(() => { if (!more) return; const h = () => setMore(false); window.addEventListener("click", h); return () => window.removeEventListener("click", h); }, [more]);
  const todo = useTodoCounts();
  const [zoomLvl, setZoomLvl] = useState(() => { try { return Number(window.localStorage.getItem("salleplan.ui.zoom")) || 100; } catch (e) { return 100; } });
  const setZoom = (d) => setZoomLvl((z) => { const n = Math.max(80, Math.min(140, z + d * 10)); try { window.localStorage.setItem("salleplan.ui.zoom", String(n)); } catch (e) { /* ignoré */ } return n; });
  React.useEffect(() => { document.documentElement.style.zoom = zoomLvl === 100 ? "" : String(zoomLvl / 100); }, [zoomLvl]);
  // Raccourci « relevé de frais » depuis le planning : la page change, la page Relevés de frais fait le reste
  React.useEffect(() => { if (P.billingReq) setPage("facturation"); }, [P.billingReq]);
  // Ouvrir un jour depuis une autre page (recherche globale, « À traiter ») : le planning prend la main
  React.useEffect(() => { if (P.openReq) setPage("planning"); }, [P.openReq]);
  React.useEffect(() => {
    const h = (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      // Ctrl+Z laisse la main aux champs de saisie (annulation du texte), mais pas
      // aux cases à cocher ni aux boutons, où l'annulation du logiciel est attendue.
      const typing = tag === "textarea" || tag === "select" || (tag === "input" && !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes((e.target.type || "text").toLowerCase()));
      if (e.key === "z" && (e.ctrlKey || e.metaKey) && !typing) { e.preventDefault(); P.undo(); return; }
      if (["input", "textarea", "select"].includes(tag) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector(".overlay")) return;
      if (e.key === "?") { setHelp(true); return; }
      window.dispatchEvent(new CustomEvent("salleplan:key", { detail: e.key }));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [P.undo]);
  if (!P.actor) return <ActorGate />;
  const pageDef = PAGES.find((p) => p[0] === page);
  const Page = pageDef[3];
  const badge = (k) => (k === "traiter" ? todo.pending + todo.conflicts : k === "facturation" ? P.dueCount || 0 : 0);
  return (
    <div>
      <header className="no-print" style={{ position: "sticky", top: 0, zIndex: 40, background: "rgba(251,248,241,0.94)", backdropFilter: "blur(6px)", borderBottom: "1px solid var(--border)", padding: "8px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <b className="serif" style={{ fontSize: 18, color: "var(--primary)" }}>Planning des salles</b>
        <nav className="main-nav" style={{ display: "flex", gap: 4, flex: 1, flexWrap: "nowrap", minWidth: 0 }}>{PAGES.map(([k, l, ic, , aide]) => <button key={k} title={l + " — " + aide} className={"nav-pill" + (page === k ? " active" : "")} onClick={() => setPage(k)}><span className="nav-ico" aria-hidden="true">{ic}</span><span className="nav-label">{l}</span>{badge(k) > 0 && <span style={{ background: "#E24B4A", color: "#fff", borderRadius: 999, fontSize: 11, padding: "0 6px", fontWeight: 700 }}>{badge(k)}</span>}</button>)}</nav>
        <GlobalSearch />
        <span className="hide-sm"><SyncChip /></span>
        <button className="btn btn-icon undo-btn" onClick={P.undo} disabled={!P.undoTop}
          title={P.undoTop ? `Annuler : ${P.undoTop.label} (Ctrl+Z) · ${P.undoTop.count} action${P.undoTop.count > 1 ? "s" : ""} en mémoire` : "Rien à annuler (Ctrl+Z)"}>
          ↶{P.undoTop && P.undoTop.count > 1 ? <sup style={{ fontSize: 9, marginLeft: 1 }}>{P.undoTop.count}</sup> : null}
        </button>
        <span className="hide-sm" style={{ position: "relative" }}>
          <button className="btn btn-icon" title="Affichage et aide" aria-haspopup="menu" aria-expanded={more} onClick={(e) => { e.stopPropagation(); setMore(!more); }}>⋯</button>
          {more && <div className="pop" role="menu" style={{ minWidth: 230 }} onClick={(e) => e.stopPropagation()}>
            <h4>Taille du texte</h4>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 10px 8px" }}><button className="btn btn-icon" title="Texte plus petit" onClick={() => setZoom(-1)}>A−</button><span style={{ minWidth: 44, textAlign: "center", fontSize: 13 }}>{zoomLvl} %</span><button className="btn btn-icon" title="Texte plus grand" onClick={() => setZoom(1)}>A+</button></div>
            <button onClick={() => { setMore(false); setHelp(true); }}>Raccourcis clavier <kbd>?</kbd></button>
            <button onClick={() => { setMore(false); setAide(!aide); }}>{aide ? "Masquer les explications des pages" : "Afficher les explications des pages"}</button>
          </div>}
        </span>
        <select className="planner-field" style={{ width: 90 }} value={P.actor} onChange={(e) => P.setActor(e.target.value)} title="Profil">{ACTORS.map((a) => <option key={a}>{a}</option>)}</select>
        <select className="planner-field" style={{ width: 120 }} value={P.year} onChange={(e) => (e.target.value === "other" ? setPickYear(true) : P.setYear(Number(e.target.value)))} title="Année scolaire">{P.years.map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}<option value="other">Autre année…</option></select>
        <button className="btn" title="Les salles et leurs prix, les associations et leur périodicité de relevé, l'équipe, les vacances, le dossier partagé et l'archivage." onClick={() => setSettings(true)}>⚙ Réglages</button>
      </header>
      <div className="no-print app-version" title="Version du logiciel">Version {typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev"}</div>
      <ArchiveBanner onOpen={() => setSettings("arch")} />
      <ConflictBanner />
      <CopiesBanner />
      <SharedHint />
      <main className="app-main" style={{ maxWidth: "none", margin: 0 }}>
        {aide
          ? <p className="help no-print page-aide" style={{ margin: "0 0 6px" }}>{pageDef[4]}
              <button className="link" style={{ marginLeft: 8 }} title="Masquer ces explications et gagner de la place" onClick={() => setAide(false)}>masquer</button>
            </p>
          : null}
        <ReminderBanner /><Page goPlanning={() => setPage("planning")} />
      </main>
      {pickYear && <YearPicker onClose={() => setPickYear(false)} />}
      {settings && <SettingsModal initialTab={settings === true ? undefined : settings} onClose={() => setSettings(false)} />}
      {help && <Modal title="Raccourcis clavier" onClose={() => setHelp(false)} width={420}><table className="table"><tbody>{SHORTCUTS.map(([k, d]) => <tr key={k}><td style={{ width: 110 }}><b>{k}</b></td><td>{d}</td></tr>)}</tbody></table></Modal>}
      {P.dialog && (
        <div className="overlay no-print" style={{ zIndex: 120 }}>
          <div className="modal" style={{ maxWidth: 420, padding: 20 }}>
            <p style={{ marginBottom: 16, fontSize: 15 }}>{P.dialog.message}</p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button className="btn" onClick={() => { const f = P.dialog.onNo; P.closeDialog(); if (f) f(); }}>Annuler</button>
              <button className="btn btn-primary" autoFocus onClick={() => { const f = P.dialog.onYes; P.closeDialog(); f(); }}>Confirmer</button>
            </div>
          </div>
        </div>
      )}
      {P.toast && <div className={"toast no-print" + (P.toast.kind === "error" ? " error" : "")}>{P.toast.message}{P.toast.action && <button onClick={() => { P.toast.action.run(); }} style={{ marginLeft: 14, background: "#fff", color: "#2B2620", border: "none", borderRadius: 6, padding: "3px 10px", fontWeight: 700, cursor: "pointer" }}>{P.toast.action.label}</button>}</div>}
    </div>
  );
}

class Boundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div style={{ padding: 32, maxWidth: 560, margin: "40px auto" }} className="card">
        <h2 className="serif">Un problème est survenu</h2>
        <p className="help" style={{ margin: "8px 0 14px" }}>{String(this.state.err && this.state.err.message)}</p>
        <button className="btn btn-primary" onClick={() => { this.setState({ err: null }); }}>Revenir au planning</button>
      </div>
    );
  }
}

export default function App() { return <Boundary><PlannerProvider><Shell /></PlannerProvider></Boundary>; }
