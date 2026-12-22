import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { styleFor } from "./ui.jsx";
import { usePlanner } from "../lib/planner/PlannerContext.jsx";
import { WEEKDAY_ABBR, MONTH_ABBR, WEEKDAYS } from "../lib/planner/constants.js";
import { eachDay, monthMatrix, weekStart, addDays, todayKey, parseKey, frDayTitle, yearLabel } from "../lib/planner/dates.js";
import { sessionName, matchesFilters, conflictPairs, closureFor, vacationFor, groupByDay } from "../lib/planner/occurrences.js";
import { holidayName } from "../lib/planner/holidays.js";
import { weekGrid, occupancy, revenueByRoom, exceptionsCount, pctLabel } from "../lib/planner/typicalweek.js";
import { fmtMoney } from "../lib/planner/format.js";

const PINK = "#FBE4EC";
const hasNote = (n) => !!n && (n.opening || n.closing || n.absence || n.note || n.closed);
const CLOSED_BG = "#F3D9D6";
const WE_BG = "#F4F1E9";
const isWE = (d) => { const g = parseKey(d).getDay(); return g === 0 || g === 6; };

export function NoteLines({ note }) {
  if (!hasNote(note)) return null;
  const L = { fontSize: 10, lineHeight: 1.3, color: "#5B3A29" };
  return (
    <div style={{ background: "#FFF6D8", border: "1px solid #EBD38A", borderRadius: 5, padding: "2px 5px", marginBottom: 3 }}>
      {note.closed && <div style={{ ...L, color: "#8E2B20", fontWeight: 700 }}>🚫 Maison fermée</div>}
      {note.opening && <div style={L}>🔑 Ouverture : <b>{note.opening}</b></div>}
      {note.closing && <div style={L}>🔒 Fermeture : <b>{note.closing}</b></div>}
      {note.absence && <div style={{ ...L, color: "#A32D2D" }}>⚠ Absent(e) : <b>{note.absence}</b></div>}
      {note.note && <div style={L}>📝 {note.note}</div>}
    </div>
  );
}

function DayNumber({ d, onNote, children }) {
  const P = usePlanner();
  const n = P.dayNoteFor(d);
  return (
    <button onClick={(e) => { e.stopPropagation(); onNote(d); }} title="Ajouter / modifier la note du jour" style={{ background: "none", border: "none", padding: "0 2px", font: "inherit", fontWeight: 700, cursor: "pointer", color: "inherit", borderRadius: 4, textDecoration: "underline dotted" }}>
      {children}{hasNote(n) && <span style={{ color: "#C98A00", marginLeft: 2 }}>●</span>}
    </button>
  );
}

// Un stage occupe plusieurs salles : on n'affiche qu'une pastille par jour dans les vues « Mois » et « Semaine »
function collapseStages(list, P) {
  const seen = new Set(); const out = [];
  for (const s of list) {
    if (!s.stageId) { out.push(s); continue; }
    if (seen.has(s.stageId)) continue;
    seen.add(s.stageId);
    const st = P.db.Stage.find((x) => x.id === s.stageId);
    out.push({ ...s, floorLabel: st ? st.floorName : "" });
  }
  return out;
}

// Contour : en attente = rouge ; stage BAFA = pointillé épais ; copropriété = double trait. Toujours dans la couleur de l'association.
const isCopro = (assoc) => !!(assoc && Number(assoc.fixedPrice) > 0);
function chipBorder(s, st, assoc) {
  const pending = s.status === "a_confirmer";
  const color = pending ? "#E24B4A" : st.text;
  if (s.stageId) return { border: `3px dashed ${color}` };
  if (isCopro(assoc) || (!s.associationId && s.customName)) return { border: pending ? "4px double #E24B4A" : `4px double ${color}` };
  return { border: `${pending ? 2 : 1}px solid ${pending ? "#E24B4A" : st.border}` };
}
function Chip({ s, P, hl }) {
  const assoc = P.assocOf(s);
  const room = P.rooms.find((r) => r.id === s.roomId);
  const st = styleFor(s, assoc, room);
  const name = sessionName(s, P.allAssociations);
  const canDrag = !s.stageId && !s.multi;
  return (
    <div className={"badge" + (hl ? " chip-hl" : "")} draggable={canDrag} onDragStart={canDrag ? (e) => { e.dataTransfer.setData("text/plain", JSON.stringify({ id: s.id, date: s.date, roomId: s.roomId })); e.dataTransfer.effectAllowed = "move"; } : undefined} title={`${name} · ${s.start}–${s.end}${s.status === "a_confirmer" ? " · EN ATTENTE" : ""}${s.stageId ? " · Stage" : ""}${s.status !== "annule" && P.isLate(s) ? " · relevé en retard de paiement" : ""}`}
      style={{ background: st.bg, ...chipBorder(s, st, assoc), textDecoration: s.status === "annule" ? "line-through" : "none", whiteSpace: "normal", overflow: "visible", lineHeight: 1.25, padding: "2px 5px" }}>
      <div style={{ fontWeight: 700 }}>{s.status !== "annule" && P.isLate(s) && <span style={{ color: "#C0392B" }} title="Relevé de frais en retard de paiement">● </span>}{s.start}–{s.end}</div>
      <div style={{ wordBreak: "break-word" }}>{name}</div>
      {s.multi && <div className="chip-rooms">+ {s.roomIds.filter((id) => id !== s.roomId).map((id) => (P.rooms.find((r) => r.id === id) || {}).name).filter(Boolean).join(", ")}</div>}
    </div>
  );
}

// Par salle : salles en lignes, jours en colonnes
const readDrag = (e) => { try { return JSON.parse(e.dataTransfer.getData("text/plain")); } catch (err) { return null; } };
export function RoomGridView({ range, focus, filters, onCell, onNote, onDrop, onVisible, highlight }) {
  const P = usePlanner();
  const days = React.useMemo(() => eachDay(range.from, range.to), [range.from, range.to]);
  const w = 132;
  const today = todayKey();
  const all = P.allSessions(range.from, range.to).filter((s) => matchesFilters(s, filters));
  const byDay = groupByDay(all);
  const anyNote = days.some((d) => hasNote(P.dayNoteFor(d)));
  const box = useRef(null);
  const first = useRef(true);
  // Se place sur la date demandée (au premier affichage, ou à chaque clic sur ‹ › / Aujourd'hui)
  useEffect(() => {
    const el = box.current && box.current.querySelector(`[data-d="${focus.date}"]`);
    if (!el) { if (box.current) box.current.scrollLeft = 0; return; }
    const corner = box.current.querySelector("th.corner");
    const bx = box.current.getBoundingClientRect(), ex = el.getBoundingClientRect();
    const left = Math.max(0, box.current.scrollLeft + (ex.left - bx.left) - (corner ? corner.offsetWidth : 168));
    if (first.current || !box.current.scrollTo) box.current.scrollLeft = left; else box.current.scrollTo({ left, behavior: "smooth" });
    first.current = false;
  }, [focus.n, focus.date, range.from]);
  // La grille descend jusqu'en bas de la fenêtre, quelle que soit la taille de la barre d'outils
  const [fitH, setFitH] = useState("60vh");
  useLayoutEffect(() => {
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      // Le réglage « taille du texte » agrandit toute la page (zoom CSS). La position
      // mesurée est alors déjà agrandie, la hauteur de la fenêtre non : sans cette
      // division, le tableau débordait sous la fenêtre dès 110 %, et laissait un grand
      // vide en dessous de 100 %.
      const z = Number(getComputedStyle(document.documentElement).zoom) || 1;
      const vue = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      // 54 px gardés en bas : la barre de défilement large et un peu d'air
      setFitH(Math.max(320, Math.round((vue - top) / z - 54)) + "px");
    };
    fit();
    window.addEventListener("resize", fit);
    // le zoom (Ctrl + molette, A+/A−) change la hauteur utile sans toujours déclencher « resize »
    if (window.visualViewport) window.visualViewport.addEventListener("resize", fit);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (ro && box.current && box.current.parentElement) ro.observe(box.current.parentElement);
    const t = setTimeout(fit, 250);   // après l'apparition d'un bandeau
    return () => {
      window.removeEventListener("resize", fit);
      if (window.visualViewport) window.visualViewport.removeEventListener("resize", fit);
      if (ro) ro.disconnect(); clearTimeout(t);
    };
  }, []);

  // Amène la séance mise en avant (recherche, conflit) au centre de l'écran
  useEffect(() => {
    if (!highlight || !box.current) return;
    // deux passages : le premier place la séance, le second corrige si le défilement
    // horizontal de la barre d'outils était encore en cours
    const ts = [150, 520].map((ms) => setTimeout(() => {
      const el = box.current && box.current.querySelector('[data-hl="1"]');
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "center", inline: "center", behavior: "auto" });
    }, ms));
    return () => ts.forEach(clearTimeout);
  }, [highlight, focus.n, range.from]);
  // Indique au parent quel jour est tout à gauche (pour le titre)
  const raf = useRef(0);
  const onScroll = () => {
    if (!onVisible) return;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const i = Math.max(0, Math.min(days.length - 1, Math.round(box.current.scrollLeft / w)));
      onVisible(days[i]);
    });
  };
  return (
    <>
    <div ref={box} onScroll={onScroll} className="planner-scroll grid-fill" style={{ overflow: "auto", height: fitH, minHeight: 320, border: "1px solid var(--border)", borderRadius: 10, background: "#fff" }}>
      <table className="grid-table">
        <thead><tr><th className="corner">Salle</th>{days.map((d, i) => { const dd = parseKey(d); const hol = holidayName(d); const vac = vacationFor(P.vacations, d); const mon = dd.getDay() === 1; const newMonth = dd.getDate() === 1 || i === 0; return (
          <th key={d} data-d={d} data-today={d === today ? "1" : undefined} style={{ minWidth: w, maxWidth: w, borderLeft: mon ? "2px solid #CFC6B0" : undefined, background: P.dayNoteFor(d)?.closed ? CLOSED_BG : d === today ? "#E3EFE9" : vac ? PINK : isWE(d) ? WE_BG : undefined }} title={[hol, vac && vac.label].filter(Boolean).join(" · ")}>
            <div style={{ fontSize: 10, color: "var(--primary)", fontWeight: 700, minHeight: 12, textTransform: "uppercase" }}>{newMonth ? MONTH_ABBR[dd.getMonth()] + " " + dd.getFullYear() : ""}</div>
            <div style={{ fontSize: 10, color: "var(--muted)" }}>{WEEKDAY_ABBR[(dd.getDay() + 6) % 7]}{vac ? " · vac." : ""}</div><div><DayNumber d={d} onNote={onNote}>{dd.getDate()}</DayNumber>{hol ? " ✦" : ""}</div></th>); })}</tr></thead>
        <tbody>
          {anyNote && <tr><td className="room" style={{ color: "var(--muted)", fontSize: 11 }}>Infos du jour</td>{days.map((d) => <td key={d} style={{ verticalAlign: "top", padding: 3, borderRight: "1px solid #EFE8D8", borderBottom: "1px solid #EFE8D8", minWidth: w, maxWidth: w }}><NoteLines note={P.dayNoteFor(d)} /></td>)}</tr>}
          {P.rooms.map((r) => (
            <tr key={r.id}>
              <td className="room">{r.name}</td>
              {days.map((d) => {
                const list = (byDay.get(d) || []).filter((s) => s.roomId === r.id);
                const closed = closureFor(P.closures, r.id, d);
                const vac = vacationFor(P.vacations, d);
                const shut = !!P.dayNoteFor(d)?.closed;
                const conflict = list.length > 1 && conflictPairs(list, "same").length > 0;
                const mon = d && parseKey(d).getDay() === 1;
                return (
                  <td key={d} data-hl={highlight && list.some((s) => s.id === highlight) ? "1" : undefined} className={"planner-cell" + (closed ? " hatch" : shut ? " shut" : "")} style={{ height: "auto", minHeight: 54, minWidth: w, maxWidth: w, borderLeft: mon ? "2px solid #CFC6B0" : undefined, background: closed || shut ? undefined : vac ? PINK : isWE(d) ? WE_BG : undefined, outline: conflict ? "2px solid #E24B4A" : "none", outlineOffset: -2 }}
                    title={closed ? `Fermée : ${closed.label}` : shut ? "Maison fermée ce jour" : ""} onClick={() => onCell(d, r.id)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const dr = readDrag(e); if (dr && onDrop) onDrop(dr, d, r.id); }}>
                    {list.map((s) => <Chip key={s.id} s={s} P={P} hl={highlight === s.id} />)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <BarreGlisser cible={box} />
    </>
  );
}

/**
 * Barre de défilement de gauche à droite, large et toujours visible.
 * Celle du système est une fine bande flottante de deux pixels, impossible à attraper :
 * on dessine la nôtre, haute de 22 pixels, avec un curseur d'au moins 64 pixels.
 */
function BarreGlisser({ cible }) {
  const piste = useRef(null);
  const [etat, setEtat] = useState({ visible: false, gauche: 0, largeur: 0 });
  const glisse = useRef(null);

  // La visibilité se décide sur le tableau seul : la piste, elle, n'existe qu'une fois
  // la barre posée, et on ne peut donc pas s'en servir pour décider de la poser.
  const mesurer = () => {
    const el = cible.current;
    if (!el) return;
    const trop = el.scrollWidth - el.clientWidth;
    const p = piste.current;
    const dispo = p ? p.clientWidth : 0;
    const largeur = dispo ? Math.max(64, Math.round((el.clientWidth / el.scrollWidth) * dispo)) : 64;
    const gauche = dispo && trop > 0 ? Math.round((el.scrollLeft / trop) * (dispo - largeur)) : 0;
    setEtat((e) => {
      const n = { visible: trop > 2, gauche, largeur };
      return e.visible === n.visible && e.gauche === n.gauche && e.largeur === n.largeur ? e : n;
    });
  };

  useEffect(() => {
    const el = cible.current;
    if (!el) return;
    mesurer();
    el.addEventListener('scroll', mesurer, { passive: true });
    window.addEventListener('resize', mesurer);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(mesurer) : null;
    if (ro) ro.observe(el);
    const t = setTimeout(mesurer, 300);
    // une fois la piste posée, on recalcule la taille du curseur avec sa vraie largeur
    const img = requestAnimationFrame(mesurer);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', mesurer);
    return () => {
      el.removeEventListener('scroll', mesurer); window.removeEventListener('resize', mesurer);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', mesurer);
      if (ro) ro.disconnect(); clearTimeout(t); cancelAnimationFrame(img);
    };
  });

  // Glisser le curseur
  const prendre = (e) => {
    const el = cible.current, p = piste.current;
    if (!el || !p) return;
    e.preventDefault();
    glisse.current = { x: e.clientX, depart: el.scrollLeft, piste: p.clientWidth, curseur: etat.largeur };
    const bouger = (ev) => {
      const g = glisse.current; if (!g) return;
      const course = g.piste - g.curseur;
      if (course <= 0) return;
      el.scrollLeft = g.depart + ((ev.clientX - g.x) / course) * (el.scrollWidth - el.clientWidth);
    };
    const lacher = () => { glisse.current = null; window.removeEventListener('mousemove', bouger); window.removeEventListener('mouseup', lacher); };
    window.addEventListener('mousemove', bouger);
    window.addEventListener('mouseup', lacher);
  };

  // Cliquer dans la piste : on saute à cet endroit
  const sauter = (e) => {
    const el = cible.current, p = piste.current;
    if (!el || !p || e.target !== p) return;
    const r = p.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (e.clientX - r.left - etat.largeur / 2) / Math.max(1, r.width - etat.largeur)));
    el.scrollTo({ left: part * (el.scrollWidth - el.clientWidth), behavior: 'smooth' });
  };

  const pas = () => (cible.current ? cible.current.clientWidth * 0.8 : 0);
  return (
    <div className={"glisser no-print" + (etat.visible ? "" : " glisser-inutile")}>
      <button className="btn btn-icon glisser-fleche" title="Vers la gauche" aria-label="Défiler vers la gauche"
        onClick={() => cible.current && cible.current.scrollBy({ left: -pas(), behavior: 'smooth' })}>‹</button>
      <div ref={piste} className="glisser-piste" onMouseDown={sauter} title="Faire glisser pour parcourir l'année">
        <div className="glisser-curseur" title="Attrapez cette barre et tirez-la pour parcourir l'année. Molette + Maj fait la même chose."
          style={{ left: etat.gauche, width: etat.largeur }} onMouseDown={prendre} />
      </div>
      <button className="btn btn-icon glisser-fleche" title="Vers la droite" aria-label="Défiler vers la droite"
        onClick={() => cible.current && cible.current.scrollBy({ left: pas(), behavior: 'smooth' })}>›</button>
    </div>
  );
}

export function MonthView({ date, filters, onDay, onNote, onDrop }) {
  const P = usePlanner();
  const weeks = monthMatrix(date);
  const cells = weeks.flat();
  const real = cells.filter(Boolean);
  const all = P.allSessions(real[0], real[real.length - 1]).filter((s) => matchesFilters(s, filters));
  const byDay = groupByDay(all);
  const today = todayKey();
  return (
    <div className="month-grid">
      {WEEKDAY_ABBR.map((d) => <div key={d} className="month-head">{d}</div>)}
      {cells.map((d, i) => {
        if (!d) return <div key={"e" + i} className="month-cell" style={{ background: "#F7F4EC", cursor: "default" }} />;
        const list = collapseStages(byDay.get(d) || [], P);
        const hol = holidayName(d);
        const vac = vacationFor(P.vacations, d);
        const closedAll = P.closures.find((c) => !c.roomId && c.startDate <= d && d <= c.endDate);
        return (
          <div key={d} className="month-cell" style={{ background: P.dayNoteFor(d)?.closed ? CLOSED_BG : d === today ? "#E3EFE9" : closedAll || vac ? PINK : hol ? "#FBF3E0" : isWE(d) ? WE_BG : undefined }} onClick={() => onDay(d)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const dr = readDrag(e); if (dr && onDrop) onDrop(dr, d, dr.roomId); }}>
            <div style={{ fontSize: 12 }}><DayNumber d={d} onNote={onNote}>{parseKey(d).getDate()}</DayNumber></div>
            {(hol || vac || closedAll) && <div className="help" style={{ fontSize: 10 }}>{[hol, closedAll && `Fermé : ${closedAll.label}`, vac && vac.label].filter(Boolean).join(" · ")}</div>}
            <NoteLines note={P.dayNoteFor(d)} />
            {list.slice(0, 4).map((s) => <Chip key={s.id} s={s} P={P} />)}
            {list.length > 4 && <div className="help">+{list.length - 4} autres</div>}
          </div>
        );
      })}
    </div>
  );
}

export function WeekView({ date, filters, onDay, onNote }) {
  const P = usePlanner();
  const ws = weekStart(date);
  const days = eachDay(ws, addDays(ws, 6));
  const all = P.allSessions(ws, addDays(ws, 6)).filter((s) => matchesFilters(s, filters));
  const byDay = groupByDay(all);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
      {days.map((d, i) => { const vac = vacationFor(P.vacations, d); return (
        <div key={d} className="card" style={{ padding: 8, cursor: "pointer", background: P.dayNoteFor(d)?.closed ? CLOSED_BG : d === todayKey() ? "#E3EFE9" : vac ? PINK : "#fff" }} onClick={() => onDay(d)}>
          <div className="eyebrow">{WEEKDAY_ABBR[i]} <DayNumber d={d} onNote={onNote}>{parseKey(d).getDate()}</DayNumber> {MONTH_ABBR[parseKey(d).getMonth()]}</div>
          {(holidayName(d) || vac) && <div className="help">{[holidayName(d), vac && vac.label].filter(Boolean).join(" · ")}</div>}
          <NoteLines note={P.dayNoteFor(d)} />
          {collapseStages(byDay.get(d) || [], P).map((s) => { const r = P.rooms.find((x) => x.id === s.roomId); return <div key={s.id} style={{ marginTop: 4 }}><Chip s={s} P={P} />{!s.stageId && <div className="help" style={{ fontSize: 10, marginTop: -2 }}>{r?.name}</div>}</div>; })}
        </div>); })}
    </div>
  );
}

export function DayAgendaView({ date, filters, onDay, onNote }) {
  const P = usePlanner();
  const list = P.allSessions(date, date).filter((s) => matchesFilters(s, filters));
  const vac = vacationFor(P.vacations, date);
  return (
    <div className="card" style={{ background: P.dayNoteFor(date)?.closed ? CLOSED_BG : vac ? PINK : "#fff" }}>
      <h3 className="serif" style={{ marginBottom: 8 }}>{frDayTitle(date)} <button className="link" onClick={() => onNote(date)}>Note du jour</button></h3>
      {holidayName(date) && <div className="banner banner-amber">{holidayName(date)}</div>}
      {vac && <div className="help" style={{ marginBottom: 6 }}>{vac.label}</div>}
      <NoteLines note={P.dayNoteFor(date)} />
      {list.length === 0 && <p className="help">Aucune réservation ce jour.</p>}
      {list.map((s) => { const r = P.rooms.find((x) => x.id === s.roomId); return (
        <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", borderBottom: "1px solid #F0E9D9" }}>
          <div style={{ flex: 1 }}><Chip s={s} P={P} /></div><span className="help" style={{ width: 150 }}>{r?.name}</span>
        </div>); })}
      <button className="link" onClick={() => onDay(date)}>Ouvrir le détail du jour</button>
    </div>
  );
}

// ---------- Semaine type : l'image d'une semaine ordinaire, déduite des séries ----------
export function TypicalWeekView({ filters, onNewSeries, onSeries, onRentree }) {
  const P = usePlanner();
  const rows = React.useMemo(() => weekGrid({ recurring: P.recurring, rooms: P.rooms, associations: P.associations, filters }), [P.recurring, P.rooms, P.associations, filters]);
  const revenue = React.useMemo(() => revenueByRoom({ sessions: P.yearSessions, stages: P.stages, rooms: P.rooms, associations: P.associations }), [P.yearSessions, P.stages, P.rooms, P.associations]);
  const extra = React.useMemo(() => exceptionsCount({ bookings: P.db.Booking, stages: P.db.Stage, year: P.year }), [P.db.Booking, P.db.Stage, P.year]);
  const stats = rows.map((r) => occupancy(r));
  const busy = stats.reduce((t, o) => t + o.busyHours, 0);
  const open = stats.reduce((t, o) => t + o.openHours, 0);
  const totalPct = open > 0 ? Math.round((busy / open) * 100) : 0;
  const totalRev = [...revenue.values()].reduce((t, v) => t + v, 0);
  return (
    <div>
      <div className="tw-head no-print">
        <p className="help" style={{ margin: 0, flex: 1 }}>Une semaine ordinaire de {yearLabel(P.year)}, d'après vos séries. Les stages et les réservations ponctuelles n'y figurent pas.</p>
        <button className="btn btn-primary" onClick={onRentree}>Préparer la rentrée {yearLabel(P.year + 1)}</button>
      </div>
      <div className="planner-scroll">
        <table className="grid-table tw-table">
          <thead><tr>
            <th className="corner">Salle</th>
            {WEEKDAYS.map((d, i) => <th key={d} className={i >= 5 ? "tw-we" : ""}><span className="tw-day">{d}</span></th>)}
            <th className="tw-num">Occup.</th><th className="tw-num">≈ Recettes</th>
          </tr></thead>
          <tbody>
            {rows.map((row, i) => {
              const o = stats[i];
              return (
                <tr key={row.room.id}>
                  <td className="room" title={`Ouverte de ${row.open.start} à ${row.open.end}`}>{row.room.name}<span className="tw-open">{row.open.start}–{row.open.end}</span></td>
                  {row.days.map((cells, d) => (
                    <td key={d} className={"planner-cell" + (d >= 5 ? " tw-we" : "")}>
                      {cells.map((c) => {
                        const st = styleFor({ status: c.status }, c.assoc, row.room);
                        return <button key={c.id + d} className="badge tw-chip" style={{ background: st.bg, border: `${c.status === "a_confirmer" ? 2 : 1}px ${c.status === "a_confirmer" ? "dashed" : "solid"} ${c.status === "a_confirmer" ? "#E24B4A" : st.border}`, color: st.text }} onClick={() => onSeries && onSeries(c.seriesId)} title={`${c.name} · ${c.start}–${c.end}`}>
                          <b>{c.start}–{c.end}</b><span>{c.name}</span>
                        </button>;
                      })}
                      {row.free[d].map((f) => (
                        <button key={f.label} className={"tw-free" + (cells.length === 0 ? " tw-empty" : "")} onClick={() => onNewSeries && onNewSeries({ roomId: row.room.id, weekday: d, start: f.start, end: f.end })} title={`Placer une série le ${WEEKDAYS[d]} de ${f.label} dans ${row.room.name}`}>{cells.length === 0 ? "libre" : f.label}</button>
                      ))}
                    </td>
                  ))}
                  <td className="tw-num"><b className={o.pct >= 60 ? "tw-hot" : undefined}>{pctLabel(o.pct, o.busyHours)}</b><span className="tw-sub">{o.busyHours} h / {o.openHours} h</span></td>
                  <td className="tw-num">{revenue.get(row.room.id) ? fmtMoney(revenue.get(row.room.id)) : "—"}</td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={10} className="help" style={{ padding: 12 }}>Aucune salle à afficher.</td></tr>}
          </tbody>
          <tfoot><tr>
            <td className="room"><b>Toute la maison</b></td>
            <td colSpan={7} className="help">{extra.stages > 0 || extra.bookings > 0 ? `+ ${extra.stages} stage(s) et ${extra.bookings} réservation(s) ponctuelle(s) cette année, comptés dans les recettes` : ""}</td>
            <td className="tw-num"><b>{pctLabel(totalPct, busy)}</b></td>
            <td className="tw-num"><b>{fmtMoney(totalRev)}</b></td>
          </tr></tfoot>
        </table>
      </div>
      <p className="help" style={{ marginTop: 8 }}>Taux d'occupation : heures réservées rapportées à l'amplitude d'ouverture de la salle, du lundi au samedi (le dimanche ne compte que s'il est occupé). L'amplitude se règle dans Réglages › Salles. Les recettes sont une estimation de l'année, calculée comme les relevés de frais ; elles ne remplacent pas votre comptabilité.</p>
    </div>
  );
}
