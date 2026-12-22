// Everything about one exercise: strength over time, best sets, recent
// sessions. Opened by tapping an exercise in History, Program or the workout.
import { state } from "./store.js";
import { exerciseStats } from "../engine/exercise-stats.js";
import { resolveExercise } from "../engine/catalog.js";
import { esc, sheet, fmtDate, toast } from "./dom.js";

const short = (d) => fmtDate(d).replace(/^\w+, /, "");

export function exerciseSheet(nameOrId) {
  const ex = state.index.byId.get(nameOrId) ?? resolveExercise(nameOrId, state.index).match;
  if (!ex) return toast("No history for that exercise yet");
  const st = exerciseStats(state.normSets ?? [], ex, { bodyweight: state.bodyweight ?? 0 });
  const pct = (c, label) => (c ? `<div class="stat"><b class="num ${c.pct > 0 ? "up" : c.pct < 0 ? "down" : ""}">${c.pct > 0 ? "+" : c.pct < 0 ? "−" : ""}${Math.abs(c.pct)}%</b><span>${label} since ${esc(short(c.since))}</span></div>` : "");
  const best = (b, label) => (b ? `<div class="stat"><b class="num">${esc(b.best.load)} × ${esc(b.best.reps)}</b><span>${label}, ${esc(short(b.date))}</span></div>` : "");
  const split = st.best && st.bestTempo;
  const rows = [...st.sessions].reverse().slice(0, 12).map((h) => `<div class="row"><span>${esc(fmtDate(h.date))}${h.tempo ? `<br><span class="mut ex-tag">Tempo</span>` : ""}</span><span class="r">${esc(h.sets.map((s) => `${s.load}×${s.reps}`).join(", "))}</span></div>`).join("");
  sheet(`<h2>${esc(ex.name)}</h2><div class="sub">${esc(Object.entries(ex.contributions ?? {}).filter(([, c]) => c >= 1).map(([m]) => m.replace(/-/g, " ")).join(", "))}</div>
    ${st.sessions.length ? `${chart(st.sessions)}
    <div class="stats">${best(st.best, split ? "Best normal set" : "Best set")}${best(st.bestTempo, "Best tempo set")}${pct(st.change, split ? "Normal strength" : "Strength")}${pct(st.changeTempo, "Tempo strength")}</div>
    <div class="note-label">Sessions</div>${rows}` : `<div class="mut" style="padding:12px 0">Nothing logged yet. Your sets show up here after your first session.</div>`}`);
}

// Estimated max per session. Two lines when there's tempo work, because the
// lighter weights aren't a drop in strength.
function chart(all) {
  const xs = all.slice(-24);
  if (xs.length < 2) return "";
  const W = 340, H = 150, L = 34, R = 10, T = 12, B = 22;
  const t = (d) => Date.parse(d + "T00:00:00Z");
  const t0 = t(xs[0].date), t1 = t(xs[xs.length - 1].date) || t0 + 1;
  const vals = xs.map((h) => h.est);
  const pad = Math.max(3, (Math.max(...vals) - Math.min(...vals)) * 0.12);
  const lo = Math.min(...vals) - pad, hi = Math.max(...vals) + pad;
  const X = (d) => L + ((t(d) - t0) / Math.max(1, t1 - t0)) * (W - L - R), Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = (list, cls) => (list.length ? `${list.length > 1 ? `<path class="xc-line ${cls}" d="${list.map((h, i) => `${i ? "L" : "M"}${X(h.date).toFixed(1)},${Y(h.est).toFixed(1)}`).join("")}"/>` : ""}${list.map((h) => `<circle class="xc-dot ${cls}" cx="${X(h.date).toFixed(1)}" cy="${Y(h.est).toFixed(1)}" r="3.5"/>`).join("")}` : "");
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad].map((v) => Math.round(v));
  const tempo = xs.filter((h) => h.tempo), normal = xs.filter((h) => !h.tempo);
  return `<div class="note-label">Estimated one-rep max, lb</div>
    <svg class="xchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Estimated max from ${esc(short(xs[0].date))} to ${esc(short(xs[xs.length - 1].date))}: ${xs[0].est} to ${xs[xs.length - 1].est} pounds">
      ${ticks.map((v) => `<line class="xc-grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="xc-t" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      <text class="xc-t" x="${L}" y="${H - 4}">${esc(short(xs[0].date))}</text><text class="xc-t" x="${W - R}" y="${H - 4}" text-anchor="end">${esc(short(xs[xs.length - 1].date))}</text>
      ${line(normal, "")}${line(tempo, "tempo")}
    </svg>${tempo.length && normal.length ? `<div class="xc-key"><span><i></i>Normal</span><span><i class="tempo"></i>Tempo</span></div>` : ""}`;
}
