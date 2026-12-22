// History, Progress, Coach, and Settings (DESIGN-SPEC.md §4, §5.8, §5.9).
import { state, setSettings, addExercise, newBlock, deloadNow, updateSessionNotes, liveDirectives, removeDirective, addDirective, directives as resolved, planFor, suggestNext, today, hasProgramBackup, restorePreviousProgram, updateSessionSets, setGoals } from "./store.js";
import { editDaySheet, pickExercise } from "./program-edit.js";
import { sideText, isSided, restStats, clock, goalProgress } from "../engine/history.js";
import { pyramidApplies, pyramidReps } from "../engine/pyramid.js";
import { toEffective } from "../engine/prescribe.js";
import { describeDirective, niceMuscleName } from "../engine/directives.js";
import { GROWN, rollingWeeks, growthStatus } from "../engine/volume.js";
import { rirFor } from "../engine/block.js";
import { effectiveRange } from "../engine/progress.js";
import { PROGRAM_TYPES, TYPE_IDS, typeOf, suggestNextType, dayModeOf } from "../engine/programs.js";
import { e1rm } from "../engine/model.js";
import { esc, sheet, closeSheet, fmtDate, setHaptics, toast } from "./dom.js";
import { isIOS, notifySupported, requestNotify, testAlert, runIosTimer } from "./rest.js";
import { askAbout } from "./coach.js";
import { exerciseSheet } from "./exercise-page.js";
import { isNative, nativeCall, nativeInfo } from "./native.js";

const gear = `<button class="icon-btn" id="settings-btn" aria-label="Settings"><i class="ti ti-settings" aria-hidden="true"></i></button>`;

function nameOf(id) { return state.index.byId.get(id)?.name ?? id; }

let histShown = 20;
const histOpen = new Set();

// The last six weeks, Monday to Sunday: which days you trained. Tap one to
// open that workout.
function calendar(all) {
  const by = new Map(all.map((x) => [x.date, x]).reverse());
  const t = Date.parse(today() + "T00:00:00Z"), dow = (new Date(t).getUTCDay() + 6) % 7;
  const start = t - (dow + 35) * 864e5;
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start + i * 864e5).toISOString().slice(0, 10), w = by.get(d);
    if (d > today()) return `<span class="cal-d off"></span>`;
    const n = Number(d.slice(8)), cls = `cal-d${d === today() ? " today" : ""}`;
    return w ? `<button class="${cls} on${dayModeOf(w.day) === "tempo-day" ? " tempo" : ""}" data-cal="${d}" aria-label="${esc(fmtDate(d))}: ${esc(w.day)}">${n}</button>` : `<span class="${cls}">${n}</span>`;
  }).join("");
  const n = [...by.keys()].filter((d) => Date.parse(d + "T00:00:00Z") >= start).length;
  const anyTempo = all.some((x) => dayModeOf(x.day) === "tempo-day");
  return `<section class="card cal"><div class="cal-top"><span><b class="num">${n}</b> workouts in 6 weeks</span>${anyTempo ? `<span class="xc-key"><span><i></i>Normal</span><span><i class="tempo"></i>Tempo</span></span>` : ""}</div>
    <div class="cal-grid">${["M", "T", "W", "T", "F", "S", "S"].map((x) => `<span class="cal-h" aria-hidden="true">${x}</span>`).join("")}${cells}</div></section>`;
}

export function renderHistory(root) {
  const bySession = new Map();
  for (const r of state.rows) {
    const k = r.sessionKey || `${r.date}_${r.day}`;
    if (!bySession.has(k)) bySession.set(k, { key: k, keyed: !!r.sessionKey, date: r.date, day: String(r.day).replace(/ \(Override\)$/, ""), ex: new Map(), note: "" });
    const s = bySession.get(k);
    if (r.sessionNote && !s.note) s.note = String(r.sessionNote);
    if (!s.ex.has(r.exercise)) s.ex.set(r.exercise, []);
    s.ex.get(r.exercise).push(r);
  }
  const label = (day) => state.program.days.find((d) => d.key === day)?.label ?? day.split("—")[1]?.trim() ?? day;
  const all = [...bySession.values()].sort((a, b) => b.date.localeCompare(a.date));
  const sessions = all.slice(0, histShown);
  let month = "";
  const blocks = sessions.map((s, idx) => {
    const m = new Date(s.date + "T12:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const head = m !== month ? `<div class="group-title h-month">${esc(m)}<span>${all.filter((x) => x.date.slice(0, 7) === s.date.slice(0, 7)).length} workouts</span></div>` : "";
    month = m;
    const open = histOpen.has(s.key) || (idx === 0 && !histOpen.has(`-${s.key}`));
    const working = (sets) => sets.filter((x) => Number(String(x.weight).replace(/[^\d.]/g, "")) > 0 || String(x.weight).includes("L:"));
    const nSets = [...s.ex.values()].reduce((t, x) => t + working(x).length, 0);
    const top = `<button class="h-head" data-open="${esc(s.key)}" data-is="${open ? 1 : 0}" aria-expanded="${open}"><span class="h-date"><b class="num">${Number(s.date.slice(8))}</b><span>${esc(new Date(s.date + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" }))}</span></span><span class="h-what">${esc(label(s.day))}<br><span class="mut">${s.ex.size} exercises · ${nSets} sets${s.note || [...s.ex.values()].some((x) => x.some((y) => String(y.notes ?? "").trim())) ? ` · <i class="ti ti-note" aria-hidden="true"></i> notes` : ""}</span></span><i class="ti ti-chevron-${open ? "up" : "down"}" aria-hidden="true"></i></button>`;
    if (!open) return `${head}<div class="h-card">${top}</div>`;
    const items = [...s.ex].map(([name, sets]) => {
      const note = sets.map((x) => String(x.notes ?? "").trim()).find(Boolean);
      const list = working(sets).sort((x, y) => Number(x.set) - Number(y.set)).map((x) => `${sideText(x.weight)}×${sideText(x.reps)}`).join(", ");
      return `<button class="h-ex" data-ex="${esc(sets[0].exerciseId || name)}"><span>${esc(name)}</span><span class="h-sets">${esc(list || "no sets")}</span>${note ? `<span class="h-note"><i class="ti ti-note" aria-hidden="true"></i> ${esc(note)}</span>` : ""}</button>`;
    }).join("");
    const rest = restStats([...s.ex.values()].flat());
    return `${head}<div class="h-card open">${top}${s.note ? `<div class="h-note" style="padding:0 0 8px"><i class="ti ti-note" aria-hidden="true"></i> ${esc(s.note)}</div>` : ""}${items}${rest ? `<div class="mut" style="font-size:13px;padding:8px 0 0">Average rest ${clock(rest.avg)} with the set included${rest.planned ? `, timer ${clock(rest.planned)}` : ""}</div>` : ""}
      ${s.keyed ? `<div class="h-acts"><button class="link" data-sets="${esc(s.key)}"><i class="ti ti-pencil" aria-hidden="true"></i>Edit sets</button><button class="link" data-notes="${esc(s.key)}"><i class="ti ti-note" aria-hidden="true"></i>${s.note ? "Edit notes" : "Notes"}</button></div>` : ""}</div>`;
  }).join("");
  root.innerHTML = `<header class="p-head"><h1>History</h1>${gear}</header>${all.length ? calendar(all) : ""}${blocks || `<div class="empty">Your logged workouts show up here.</div>`}${all.length > histShown ? `<div class="prop-acts one" style="margin:12px"><button class="secondary" id="h-more" style="height:48px">Show older workouts</button></div>` : ""}<div style="height:16px"></div>`;
  root.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.open;
    if (b.dataset.is === "1") { histOpen.delete(k); histOpen.add(`-${k}`); } else { histOpen.delete(`-${k}`); histOpen.add(k); }
    renderHistory(root);
  }));
  root.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => exerciseSheet(b.dataset.ex)));
  root.querySelector("#h-more")?.addEventListener("click", () => { histShown += 20; renderHistory(root); });
  root.querySelectorAll("[data-cal]").forEach((b) => b.addEventListener("click", () => {
    const i = all.findIndex((x) => x.date === b.dataset.cal);
    if (i < 0) return;
    histShown = Math.max(histShown, i + 5); histOpen.delete(`-${all[i].key}`); histOpen.add(all[i].key);
    renderHistory(root);
    [...root.querySelectorAll("[data-open]")].find((x) => x.dataset.open === all[i].key)?.scrollIntoView({ block: "start" });
  }));
  root.querySelector("#settings-btn").onclick = settingsSheet;
  root.querySelectorAll("[data-notes]").forEach((b) => b.addEventListener("click", () => {
    const s = sessions.find((x) => x.key === b.dataset.notes);
    if (s) historyNotesSheet(s, label(s.day));
  }));
  root.querySelectorAll("[data-sets]").forEach((b) => b.addEventListener("click", () => {
    const s = sessions.find((x) => x.key === b.dataset.sets);
    if (s) historySetsSheet(s, label(s.day));
  }));
}

// Fix a saved workout: change numbers, add a forgotten set or exercise,
// delete one. Everything after it (strength, next numbers) is recalculated.
function historySetsSheet(s, dayLabel, draft = null) {
  const d = draft ?? [...s.ex].map(([name, sets]) => ({ name, id: sets[0].exerciseId || null, sided: sets.some((x) => isSided(x.reps)), sets: [...sets].sort((a, b) => Number(a.set) - Number(b.set)).map((x) => ({ from: x, weight: sideText(x.weight), reps: sideText(x.reps) })) }));
  const el = sheet(`<h2>Edit sets</h2><div class="sub">${esc(fmtDate(s.date))} · ${esc(dayLabel)}. Weight, then reps.${d.some((e) => e.sided) ? " One-sided lifts: 8 means 8 a side, 8/7 is left/right." : ""}</div>
    ${d.map((e, i) => `<div class="note-label">${esc(e.name)}</div>${e.sets.map((x, j) => `<div class="hs-row"><span class="mut">${j + 1}</span><input inputmode="decimal" data-w="${i}|${j}" value="${esc(x.weight)}" aria-label="${esc(e.name)} set ${j + 1} weight" /><span class="mut">×</span><input inputmode="${e.sided ? "text" : "numeric"}" data-r="${i}|${j}" value="${esc(x.reps)}" aria-label="${esc(e.name)} set ${j + 1} reps" /><button class="icon-btn" data-x="${i}|${j}" aria-label="Delete set ${j + 1}"><i class="ti ti-trash" aria-hidden="true"></i></button></div>`).join("")}
      <button class="link hs-add" data-add="${i}"><i class="ti ti-plus" aria-hidden="true"></i> Add a set</button>`).join("")}
    <button class="secondary" id="hs-ex" style="margin-top:10px"><i class="ti ti-plus" aria-hidden="true"></i>Add an exercise</button>
    <button class="primary" id="hs-save"><i class="ti ti-check" aria-hidden="true"></i>Save workout</button>`);
  const pull = () => {
    el.querySelectorAll("[data-w]").forEach((x) => { const [i, j] = x.dataset.w.split("|"); d[i].sets[j].weight = x.value.trim(); });
    el.querySelectorAll("[data-r]").forEach((x) => { const [i, j] = x.dataset.r.split("|"); d[i].sets[j].reps = x.value.trim(); });
  };
  const again = () => { const top = document.querySelector(".sheet")?.scrollTop ?? 0; historySetsSheet(s, dayLabel, d); const n = document.querySelector(".sheet"); if (n) n.scrollTop = top; };
  el.querySelectorAll("[data-x]").forEach((b) => b.addEventListener("click", () => { pull(); const [i, j] = b.dataset.x.split("|").map(Number); d[i].sets.splice(j, 1); if (!d[i].sets.length) d.splice(i, 1); again(); }));
  el.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => { pull(); const e = d[Number(b.dataset.add)], l = e.sets[e.sets.length - 1]; e.sets.push({ from: null, weight: l?.weight ?? "", reps: "" }); again(); }));
  el.querySelector("#hs-ex").addEventListener("click", () => {
    pull();
    pickExercise({ title: "Add an exercise you did", onBack: again, onPick: (ex) => {
      addExercise(ex);
      if (!d.some((e) => e.id === ex.id || e.name === ex.name)) d.push({ name: ex.name, id: ex.id, sided: !!ex.unilateral, sets: [{ from: null, weight: "", reps: "" }] });
      again();
    } });
  });
  el.querySelector("#hs-save").addEventListener("click", async (ev) => {
    pull();
    const btn = ev.currentTarget; btn.disabled = true;
    const r = await updateSessionSets(s.key, d);
    if (!r.ok) { btn.disabled = false; return toast(r.msg); }
    closeSheet();
    toast(r.pending ? "Saved on this phone, will sync" : "Workout updated");
  });
}

// Notes on a workout that's already saved: one per exercise plus one for
// the whole workout. Re-saves that workout's sets with the new notes.
function historyNotesSheet(s, dayLabel) {
  const names = [...s.ex.keys()];
  const noteOf = (name) => s.ex.get(name).map((x) => String(x.notes ?? "").trim()).find(Boolean) ?? "";
  const fields = names.map((name, i) => `<div class="note-label">${esc(name)} <span class="mut">· ${s.ex.get(name).length} sets</span></div>
    <textarea class="note-input" data-ex="${i}" maxlength="300" style="min-height:56px" placeholder="e.g. stopped after 2 sets, left adductor">${esc(noteOf(name))}</textarea>`).join("");
  const el = sheet(`<h2>Notes</h2><div class="sub">${esc(fmtDate(s.date))} · ${esc(dayLabel)}. Your coach sees these.</div>
    <div class="note-label" style="margin-top:0">Whole workout</div>
    <textarea class="note-input" id="h-wnote" maxlength="300" style="min-height:56px" placeholder="e.g. finished the rest of this the next day">${esc(s.note)}</textarea>
    ${fields}
    <button class="primary" id="h-save"><i class="ti ti-check" aria-hidden="true"></i>Save notes</button>`);
  el.querySelector("#h-save").addEventListener("click", async (ev) => {
    ev.currentTarget.disabled = true;
    const exerciseNotes = {};
    el.querySelectorAll("[data-ex]").forEach((t) => { exerciseNotes[names[Number(t.dataset.ex)]] = t.value; });
    const r = await updateSessionNotes(s.key, { exerciseNotes, sessionNote: el.querySelector("#h-wnote").value });
    closeSheet();
    toast(!r.ok ? r.msg : r.pending ? "Saved on this phone, will sync" : "Notes saved");
  });
}

let showAllLifts = false;
let planView = "plan"; // plan | progress | program
let progWindow = "week"; // week (last 7 days) | month (last 4 weeks)

// Muscles in the order you train them, so the list reads like your split.
const GROUPS = [
  ["Push", ["chest", "front-delts", "side-delts", "triceps"]],
  ["Pull", ["lats", "upper-back", "rear-delts", "biceps"]],
  ["Legs", ["quads", "hamstrings", "glutes", "calves"]],
  ["Other", ["adductors", "abs", "traps", "forearms", "lower-back"]],
];
const STATUS = {
  below: { label: "Below growth range", cls: "down" },
  growing: { label: "In growth range", cls: "up" },
  over: { label: "Above recovery limit", cls: "down" },
  none: { label: "Extra work", cls: "" },
};
const n1 = (x) => Math.round(x * 10) / 10;

// Progress: every logged set, counted over rolling windows that end today
// (not calendar weeks, which undercount early in the week). Full credit for
// the muscles an exercise mainly trains; indirect work is shown separately.
function progressHtml() {
  const weeks = rollingWeeks(state.normSets ?? [], state.index, today(), 8);
  const month = progWindow === "month";
  const cur = (m) => month ? weeks.slice(0, 4).reduce((t, w) => t + (w.perMuscle[m]?.sets ?? 0), 0) / 4 : weeks[0].perMuscle[m]?.sets ?? 0;
  const prev = (m) => month ? weeks.slice(4, 8).reduce((t, w) => t + (w.perMuscle[m]?.sets ?? 0), 0) / 4 : weeks[1].perMuscle[m]?.sets ?? 0;
  let inRange = 0, tracked = 0;
  const row = (m) => {
    const v = n1(cur(m)), p = n1(prev(m)), st = growthStatus(m, v), d = n1(v - p);
    if (st.state !== "none") { tracked++; if (st.state === "growing") inRange++; }
    const scale = Math.max(st.max, v, 1);
    const pct = (x) => Math.min(100, Math.round((x / scale) * 100));
    const band = st.state === "none" ? "" : `<b class="band" style="left:${pct(st.min)}%;width:${pct(st.max) - pct(st.min)}%"></b>`;
    const what = st.state === "below" ? `${STATUS.below.label} · ${st.need} more to reach ${st.min}` : STATUS[st.state].label;
    const weekly = month ? `<br><span class="mut" style="font-size:12px">By week: ${weeks.slice(0, 4).map((w) => w.perMuscle[m]?.sets ?? 0).reverse().join(" → ")}</span>` : "";
    return `<button class="row drow" data-dmuscle="${esc(m)}"><span style="flex:1;min-width:0">${esc(cap(niceMuscleName(m)))}<br><span class="${STATUS[st.state].cls}" style="font-size:12px">${esc(what)}</span>${weekly}<div class="vbar gbar" aria-hidden="true">${band}<i class="done ${st.state}" style="width:${pct(v)}%"></i></div></span><span class="r"><span class="num" style="font-size:24px;color:${v ? "var(--silver)" : "var(--steel)"}">${v}</span><br>${month ? "avg/wk" : "sets"}${d ? `<br><span class="${d > 0 ? "up" : "down"}" style="font-size:12px">${d > 0 ? "+" : ""}${d} vs ${month ? "prior 4 wks" : "prior 7 days"}</span>` : ""}</span></button>`;
  };
  const sections = GROUPS.map(([title, ms]) => {
    const show = ms.filter((m) => GROWN.includes(m) || weeks.some((w) => (w.perMuscle[m]?.sets ?? 0) > 0));
    return show.length ? `<div class="group-title">${title}</div><div class="rows">${show.map(row).join("")}</div>` : "";
  }).join("");
  const from = month ? weeks[3].from : weeks[0].from;
  const seg = (v, label) => `<button data-win="${v}" aria-pressed="${progWindow === v}">${label}</button>`;
  const tot = (w) => Object.values((state.normSets ?? []).reduce((o, x) => { if (x.date >= w.from && x.date <= w.to) o[`${x.date}|${x.id}|${x.setIndex}`] = 1; return o; }, {})).length;
  const total = month ? weeks.slice(0, 4).reduce((t, w) => t + tot(w), 0) : tot(weeks[0]);
  const totalPrev = month ? weeks.slice(4, 8).reduce((t, w) => t + tot(w), 0) : tot(weeks[1]);
  const share = Math.round((inRange / Math.max(1, tracked)) * 100);
  return `${goalsHtml()}<div class="seg" style="margin:4px 12px 6px" role="group" aria-label="Time window">${seg("week", "Last 7 days")}${seg("month", "Last 4 weeks")}</div>
    <section class="card plan-card" style="margin:6px 12px">
      <div class="ex-name">${inRange} of ${tracked} muscles in the growth range</div>
      <div class="vbar gbar" aria-hidden="true"><i class="done growing" style="width:${share}%"></i></div>
      <p class="review-txt" style="margin-bottom:4px"><b>${total} sets</b> in the last ${month ? "4 weeks" : "7 days"} (${total >= totalPrev ? "+" : ""}${total - totalPrev} vs the ${month ? "4 weeks" : "7 days"} before).</p>
      <p class="review-txt mut">${esc(fmtDate(from))} – today. ${month ? "Average sets per week." : "Hard sets per muscle."} The shaded band is the growth range: from the minimum that builds muscle up to the most you can recover from. Tap a muscle for its exercises.</p>
    </section>
    ${sections}`;
}

const modesOf = () => [...new Set(state.program.days.map((d) => dayModeOf(d.key) ?? dayModeOf(d.label)).filter(Boolean))];

// ── Lift goals ─────────────────────────────────────────────────────────────
const effFor = (id) => { const ex = state.index.byId.get(id); return (v) => (ex ? toEffective(ex, v, state.bodyweight ?? 0) : v); };
function goalsHtml() {
  const rows = (state.goals ?? []).map((g) => {
    const p = goalProgress(g, state.normSets ?? [], effFor(g.exerciseId));
    return `<button class="row drow" data-goal="${esc(g.id)}"><span style="flex:1;min-width:0">${esc(nameOf(g.exerciseId))}<br><span class="mut" style="font-size:12px">Goal ${esc(g.load)} × ${esc(g.reps)}${p.best ? ` · best this month ${esc(p.best.load)} × ${esc(p.best.reps)}` : ""}</span><div class="vbar gbar" aria-hidden="true"><i class="done growing" style="width:${p.pct}%"></i></div></span><span class="r"><span class="num" style="font-size:24px;color:${p.done ? "var(--done)" : "var(--silver)"}">${p.done ? "Done" : `${p.pct}%`}</span></span></button>`;
  }).join("");
  return `<div class="group-title">Lift goals</div><div class="rows">${rows || `<div class="row mut">Pick a lift, a weight and reps, and this shows how close you are.</div>`}</div>
    <div class="prop-acts one" style="margin:8px 12px 12px"><button class="secondary" id="goal-add" style="height:44px"><i class="ti ti-plus" aria-hidden="true"></i>Add a goal</button></div>`;
}
function bindGoals(root) {
  root.querySelector("#goal-add")?.addEventListener("click", () => goalSheet());
  root.querySelectorAll("[data-goal]").forEach((x) => x.addEventListener("click", () => goalSheet(state.goals.find((g) => g.id === x.dataset.goal))));
}
function goalSheet(g = null) {
  const last = new Map();
  for (const x of state.normSets ?? []) last.set(x.id, x.date);
  const lifts = [...last].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
  const el = sheet(`<h2>${g ? "Edit goal" : "New lift goal"}</h2><div class="sub">Progress is measured by estimated strength, from where you are today.</div>
    <div class="note-label">Lift</div><select class="search" id="g-ex" aria-label="Lift">${lifts.map((id) => `<option value="${esc(id)}" ${g?.exerciseId === id ? "selected" : ""}>${esc(nameOf(id))}</option>`).join("")}</select>
    <div class="nu-grid" style="margin-top:12px"><label>Weight<input id="g-w" inputmode="decimal" value="${esc(g?.load ?? "")}" /></label><label>Reps<input id="g-r" inputmode="numeric" value="${esc(g?.reps ?? "")}" /></label></div>
    <button class="primary" id="g-save"><i class="ti ti-check" aria-hidden="true"></i>Save goal</button>${g ? `<button class="link" id="g-del">Remove this goal</button>` : ""}`);
  el.querySelector("#g-save").addEventListener("click", () => {
    const load = Number(el.querySelector("#g-w").value), reps = Math.round(Number(el.querySelector("#g-r").value)), exerciseId = el.querySelector("#g-ex").value;
    if (!(load > 0) || !(reps > 0) || !exerciseId) return toast("Enter a weight and reps");
    const eff = effFor(exerciseId), b = goalProgress({ exerciseId, load, reps, at: today() }, state.normSets ?? [], eff).best;
    const keep = g && g.exerciseId === exerciseId;
    const next = { id: g?.id ?? `g${Date.now().toString(36)}`, exerciseId, load, reps, at: keep ? g.at : today(), start: keep ? g.start : b ? eff(b.load) * (1 + b.reps / 30) : 0 };
    closeSheet(); setGoals(g ? state.goals.map((x) => (x.id === g.id ? next : x)) : [...(state.goals ?? []), next]); toast("Goal saved");
  });
  el.querySelector("#g-del")?.addEventListener("click", () => { closeSheet(); setGoals(state.goals.filter((x) => x.id !== g.id)); toast("Goal removed"); });
}

function directMuscleSheet(m) {
  const weeks = rollingWeeks(state.normSets ?? [], state.index, today(), 8);
  const cur = weeks[0].perMuscle[m] ?? { sets: 0, indirect: 0, byExercise: {} };
  const st = growthStatus(m, cur.sets);
  const max = Math.max(1, st.max, ...weeks.map((w) => w.perMuscle[m]?.sets ?? 0));
  const hist = weeks.map((w, i) => { const n = w.perMuscle[m]?.sets ?? 0; return `<div class="row"><span>${i === 0 ? "Last 7 days" : `${esc(fmtDate(w.from))} – ${esc(fmtDate(w.to))}`}<div class="vbar" aria-hidden="true"><i style="width:${Math.round((n / max) * 100)}%"></i></div></span><span class="r num" style="font-size:18px;color:var(--silver)">${n}</span></div>`; }).join("");
  const ex = Object.entries(cur.byExercise).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<div class="row"><span>${esc(nameOf(id))}</span><span class="r">${n} set${n === 1 ? "" : "s"}</span></div>`).join("");
  const range = st.state === "none" ? "" : ` · growth range ${st.min}–${st.max} a week`;
  sheet(`<h2>${esc(cap(niceMuscleName(m)))}</h2><div class="sub">${cur.sets} sets in the last 7 days${range}</div>
    <div class="label">Exercises, last 7 days</div><div class="rows">${ex || `<div class="row mut">No direct sets in the last 7 days.</div>`}</div>
    ${cur.indirect ? `<p class="mut" style="font-size:13px;margin:8px 4px">Also about ${cur.indirect} sets of indirect work from other exercises (not counted above).</p>` : ""}
    <div class="label">Last 8 weeks</div><div class="rows">${hist}</div>`);
}
// Plan tab: the block, your schedule, every muscle's volume against its
// target, and the standing directives the coach plans with.
export function renderProgress(root) {
  const plan = state.plan ?? (() => { try { return planFor(suggestNext(today()).day.key).plan; } catch { return null; } })();
  const dir = resolved();
  const b = plan?.block;
  const rir = b ? rirFor(b, { kClass: "isolation" }) : null;
  const blockCard = b ? `<section class="card plan-card">
      <div class="label" style="margin-top:0"><i class="ti ti-stairs-up" aria-hidden="true"></i> Training block ${b.number ?? 1}</div>
      <div class="ex-name">${b.deload ? "Deload week" : b.reentry ? "Re-entry week" : `Week ${b.week} of ${b.of}`}</div>
      <p class="review-txt">${b.deload ? "Same exercises, about 10% lighter, half the sets, 4 or more reps left. Then a new block starts." : `Sets end about ${rir} rep${rir === 1 ? "" : "s"} short of failure this week (compounds never closer than 1). ${modesOf().includes("strength-day") ? "Strength-day pyramids keep their own effort: top set 1 left, the rest 2. " : ""}Started ${esc(fmtDate(b.start))}${b.paused ? `, paused ${b.paused} days for breaks` : ""}. Deload after week ${b.of}.`}</p>
      <div class="prop-acts">
        <button class="secondary" id="pl-deload" style="height:44px">Deload now</button>
        <button class="secondary" id="pl-block" style="height:44px">New block</button>
      </div>
    </section>` : "";

  // Program type (PROGRAM-TYPES-SPEC.md §2, §7)
  const curType = typeOf(dir.programType);
  let suggestion = null;
  if (b?.deload || (b && !b.deload && b.week >= b.of)) {
    const flags = (state.constraints ?? []).filter((c) => !c.removed && c.type === "joint_flag" && c.source !== "default");
    const hist = (dir.programTimeline ?? []).map((x) => x.type).slice(0, -1);
    const sg = suggestNextType({ current: curType.id, stalled: plan?.deloadSignal?.muscles ?? [], jointFlag: flags.length > 0, history: hist });
    if (sg.type !== curType.id) suggestion = sg;
  }
  const modes = modesOf();
  const typeCard = modes.length ? `<section class="card plan-card">
      <div class="label" style="margin-top:0"><i class="ti ti-adjustments-horizontal" aria-hidden="true"></i> How your days progress</div>
      ${modes.map((m) => `<div class="ex-name" style="margin-top:6px">${esc(typeOf(m).name)}s</div><p class="review-txt">${m === "strength-day" && dir.techniques.pyramid !== false ? "Pyramids: 8-6-4 on compounds and 10-8-6 on isolation, then a lighter back-off set for max reps. Finish the pyramid and the weights go up." : m === "tempo-day" ? "One weight at a set tempo. Each session asks for more total reps than the last; when every set reaches the top of the range, the weight goes up." : esc(typeOf(m).about)}</p>`).join("")}
    </section>` : `<section class="card plan-card">
      <div class="label" style="margin-top:0"><i class="ti ti-adjustments-horizontal" aria-hidden="true"></i> Program type</div>
      <div class="ex-name">${esc(curType.name)}</div>
      <p class="review-txt">${esc(curType.about)}</p>
      <p class="review-txt mut">Progress means: ${esc(curType.progress)}</p>
      ${suggestion ? `<div class="notice" style="margin:8px 0">Next block: <b>${esc(typeOf(suggestion.type).name)}</b>. ${esc(suggestion.why)}</div>` : ""}
      <div class="prop-acts">
        ${suggestion ? `<button class="secondary" id="pl-type-sg" data-type="${esc(suggestion.type)}" style="height:44px">Use ${esc(typeOf(suggestion.type).name)}</button>` : ""}
        <button class="secondary" id="pl-type" style="height:44px">Change type</button>
      </div>
    </section>`;

  const sched = `<div class="group-title">Schedule</div><div class="rows">
      <button class="list-btn" id="pl-days"><span>Days a week</span><span class="mut">${dir.schedule.daysPerWeek ?? `about ${plan?.daysPerWeek ?? "—"} (from your log)`} <i class="ti ti-chevron-right" aria-hidden="true"></i></span></button>
      <button class="list-btn" id="pl-mins"><span>Minutes per workout</span><span class="mut">${dir.schedule.minutes ?? `${plan?.budget ?? 75} (default)`} <i class="ti ti-chevron-right" aria-hidden="true"></i></span></button>
    </div>`;

  const muscles = plan ? Object.entries(plan.muscles).filter(([m]) => GROWN.includes(m) || plan.muscles[m].level !== "indirect") : [];
  const bar = (x) => {
    const max = Math.max(x.max, x.done7, x.weeklyTarget, 1);
    const pct = (v) => Math.min(100, Math.round((v / max) * 100));
    return `<div class="vbar" aria-hidden="true"><i class="done ${x.status}" style="width:${pct(x.done7)}%"></i><b style="left:${pct(x.floor)}%"></b><b class="tgt" style="left:${pct(x.weeklyTarget)}%"></b></div>`;
  };
  const live = state.session && !state.session.saved;
  const muscleRows = muscles.map(([m, x]) => `<button class="row mrow" data-muscle="${esc(m)}"><span>${esc(cap(niceMuscleName(m)))}${x.level === "specialize" ? ` <span class="pill lever up">Priority</span>` : x.level === "maintain" ? ` <span class="pill">Maintain</span>` : ""}<br><span class="mut" style="font-size:12px">~${Math.round(x.perSession)} sets a session · ${x.freq < 1 ? "less than once a week" : `${Math.round(x.freq * 10) / 10}× a week`}${live && x.today >= 1 ? ` · ${Math.round(x.today)} today` : ""}</span>${bar(x)}</span><span class="r"><span class="num" style="font-size:22px;color:var(--silver)">${Math.round(x.done7)}</span><br>of ~${Math.round(x.weeklyTarget)}/wk</span></button>`).join("");
  const volume = plan ? `<div class="group-title">Coach's weekly set targets</div>
    <div class="mut" style="font-size:13px;margin:-4px 16px 8px">How the coach plans: it gives half credit for muscles an exercise also works, so these numbers run a little higher than Progress. Bar: done. Line: minimum to grow. Red tick: this week's target.</div>
    <div class="rows">${muscleRows}</div>` : "";

  const dirsLive = liveDirectives();
  const dirRows = dirsLive.map((d) => `<div class="rule-row"><span>${esc(describeDirective(d, state.index))}<br><span class="mut">${d.source === "coach" ? "Set by your coach" : "Set by you"}${d.at ? ` · ${esc(fmtDate(d.at))}` : ""}${d.note ? ` · ${esc(d.note)}` : ""}</span></span><button class="icon-btn" data-rmdir="${esc(d.id)}" aria-label="Remove"><i class="ti ti-x" aria-hidden="true"></i></button></div>`).join("");
  const dirs = `<div class="group-title">Coaching rules</div>
    <div class="mut" style="font-size:13px;margin:-4px 16px 8px">The engine plans every workout with these. Ask the coach to add one ("no sets under 8 reps", "prioritize side delts"), or use the buttons.</div>
    <div class="rows">${dirRows || `<div class="row mut">None yet.</div>`}</div>
    <div class="prop-acts" style="margin-top:10px">
      <button class="secondary" id="pl-prio" style="height:44px">Prioritize a muscle</button>
      <button class="secondary" id="pl-floor" style="height:44px">Minimum reps</button>
    </div>
    <div class="rows" style="margin-top:10px">
      ${toggleRow("pl-addons", "Extra sets for lagging muscles", "A short 2–3 set exercise on a day that doesn't train them", dir.techniques["add-ons"] !== false)}
      ${toggleRow("pl-supersets", "Supersets when short on time", "Pairs isolation exercises when a workout runs over your minutes", dir.techniques.supersets !== false)}
      ${toggleRow("pl-pyramid", "Pyramid sets on strength days", "Weight climbs as reps drop (8-6-4 compounds, 10-8-6 isolation), then a back-off set", dir.techniques.pyramid !== false)}
      ${toggleRow("pl-tech", "Myo-reps and partials when stuck", "Added to the last set after a few sessions without progress", dir.techniques["myo-reps"] !== false)}
    </div>`;

  const entries = Object.entries(state.models)
    .filter(([, m]) => m.logE1rm != null)
    .map(([key, m]) => {
      const [id, side] = key.split("|");
      return { id, side, m, e: e1rm(m), last: m.lastExposure, n: m.exposures };
    })
    .sort((a, b) => String(b.last).localeCompare(String(a.last)));
  const lifts = entries.slice(0, showAllLifts ? entries.length : 10).map((x) => `<div class="row"><span>${esc(nameOf(x.id))}${x.side !== "both" ? ` (${x.side})` : ""}<br><span class="mut" style="font-size:13px">${x.n} sessions · last ${x.last ? esc(fmtDate(x.last)) : "—"}</span></span><span class="r"><span class="num" style="font-size:22px;color:var(--silver)">${Math.round(x.e)}</span><br>est. 1-rep max</span></div>`).join("");

  const seg = (v, label) => `<button data-view="${v}" aria-pressed="${planView === v}">${label}</button>`;
  // What a slot really turns into: strength days pyramid, so "4 × 5–8" would
  // be wrong.
  const scheme = (d, e) => {
    const type = dayModeOf(d.key) ?? dayModeOf(d.label), ex = state.index.byId.get(e.exerciseId);
    if (type && pyramidApplies({ ex, type, directives: dir })) return pyramidReps(e.sets, ex).join("-");
    const [lo, hi] = ex ? effectiveRange(e.repRange, ex, { ...dir, programType: type ?? dir.programType }) : e.repRange;
    return `${e.sets} × ${lo}–${hi}`;
  };
  const progDays = state.program.days.map((d) => `<div class="group-title" style="display:flex;justify-content:space-between;align-items:center">${esc(d.label)}<button class="link" style="margin:0" data-edit-day="${esc(d.key)}"><i class="ti ti-pencil" aria-hidden="true"></i> Edit</button></div><div class="rows">${d.exercises.map((e) => `<button class="row drow" data-pex="${esc(e.exerciseId || e.name)}"><span>${esc(e.name)}</span><span class="r">${esc(scheme(d, e))}</span></button>`).join("")}</div>`).join("");
  const syncLine = state.programSync === "ok" ? "Saved to your sheet, so it's the same on every device." : state.programSync === "local" ? "Saved on this phone only for now. It retries your sheet each time the app opens." : "";
  const views = {
    plan: `${blockCard}${typeCard}
      ${plan?.deloadSignal && !b?.deload ? `<div class="notice warn">${esc(plan.deloadSignal.reason)} Consider a deload.</div>` : ""}
      ${sched}${volume}${dirs}`,
    progress: `${progressHtml()}
      <div class="group-title">Strength by exercise, most recent first</div><div class="rows">${lifts || `<div class="row">Log a workout to see your strength estimates.</div>`}</div>
      ${entries.length > 10 && !showAllLifts ? `<button class="link" id="pl-all" style="margin:8px 16px">Show all ${entries.length}</button>` : ""}`,
    program: `${syncLine ? `<div class="mut" style="font-size:13px;margin:8px 16px 0">${esc(syncLine)}</div>` : ""}${progDays}
      <div class="prop-acts" style="margin-top:12px"><button class="secondary" id="pl-edit-prog" style="height:44px"><i class="ti ti-message-circle" aria-hidden="true"></i> Ask the coach to change it</button></div>
      ${hasProgramBackup() ? `<div class="prop-acts" style="margin-top:8px"><button class="secondary" id="pl-restore-prog" style="height:44px"><i class="ti ti-arrow-back-up" aria-hidden="true"></i> Restore my previous program</button></div>` : ""}`,
  };
  root.innerHTML = `<header class="p-head"><h1>Plan</h1>${gear}</header>
    <div class="seg" style="margin:4px 12px 6px" role="group" aria-label="Plan view">${seg("plan", "Plan")}${seg("progress", "Progress")}${seg("program", "Program")}</div>
    ${views[planView] ?? views.plan}<div style="height:16px"></div>`;
  root.querySelectorAll("[data-view]").forEach((x) => x.addEventListener("click", () => { planView = x.dataset.view; renderProgress(root); }));
  root.querySelectorAll("[data-win]").forEach((x) => x.addEventListener("click", () => { progWindow = x.dataset.win; renderProgress(root); }));
  root.querySelectorAll("[data-pex]").forEach((x) => x.addEventListener("click", () => exerciseSheet(x.dataset.pex)));
  root.querySelectorAll("[data-edit-day]").forEach((x) => x.addEventListener("click", () => editDaySheet(x.dataset.editDay)));
  bindGoals(root);
  root.querySelector("#pl-edit-prog")?.addEventListener("click", () => askAbout("Change my program: "));
  root.querySelector("#pl-restore-prog")?.addEventListener("click", () => { if (confirm("Put back the program you had before the Strength/Tempo split? Your logged workouts stay as they are.")) { restorePreviousProgram(); toast("Previous program restored"); renderProgress(root); } });
  root.querySelector("#settings-btn").onclick = settingsSheet;
  root.querySelector("#pl-all")?.addEventListener("click", () => { showAllLifts = true; renderProgress(root); });
  root.querySelector("#pl-deload")?.addEventListener("click", () => { if (confirm("Start a deload week today? Same exercises, half the sets, easy effort.")) { deloadNow(); toast("Deload week started"); } });
  root.querySelector("#pl-block")?.addEventListener("click", () => { if (confirm("Start a new block today? Week 1 begins with 3 reps in the tank.")) { newBlock(); toast("New block started"); } });
  root.querySelector("#pl-days")?.addEventListener("click", () => numberSheet("Days a week you can train", dir.schedule.daysPerWeek ?? plan?.daysPerWeek ?? 4, 1, 7, (v) => addDirective({ kind: "schedule", daysPerWeek: v, minutes: dir.schedule.minutes ?? undefined }), "Used to spread each muscle's weekly sets over the days you actually train."));
  root.querySelector("#pl-mins")?.addEventListener("click", () => numberSheet("Minutes per workout", dir.schedule.minutes ?? plan?.budget ?? 75, 20, 150, (v) => addDirective({ kind: "schedule", minutes: v, daysPerWeek: dir.schedule.daysPerWeek ?? undefined }), "Over this, isolation work becomes supersets first, then sets come off muscles that are already ahead.", 5));
  root.querySelector("#pl-prio")?.addEventListener("click", prioritySheet);
  root.querySelector("#pl-type")?.addEventListener("click", programTypeSheet);
  root.querySelector("#pl-type-sg")?.addEventListener("click", (ev) => chooseType(ev.currentTarget.dataset.type));
  const tech = (id, names) => root.querySelector(`#${id}`)?.addEventListener("change", (ev) => {
    addDirective({ kind: "technique", ...(ev.target.checked ? { allow: names } : { block: names }) });
    toast(ev.target.checked ? "On" : "Off");
  });
  tech("pl-addons", ["add-ons"]);
  tech("pl-supersets", ["supersets"]);
  tech("pl-tech", ["myo-reps", "lengthened-partials"]);
  tech("pl-pyramid", ["pyramid"]);
  root.querySelector("#pl-floor")?.addEventListener("click", () => numberSheet("No sets under this many reps", dir.minReps.all ?? 8, 3, 15, (v) => addDirective({ kind: "rep_floor", minReps: v, scope: "all" }), "Every rep range starts at least here. Sets that would fall under it get a lighter back-off weight."));
  root.querySelectorAll("[data-rmdir]").forEach((x) => x.addEventListener("click", () => { if (confirm("Remove this rule?")) { removeDirective(x.dataset.rmdir); toast("Removed"); } }));
  root.querySelectorAll(".mrow").forEach((x) => x.addEventListener("click", () => muscleSheet(x.dataset.muscle, plan)));
  root.querySelectorAll(".drow").forEach((x) => x.addEventListener("click", () => directMuscleSheet(x.dataset.dmuscle)));
}

const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x);
const toggleRow = (id, label, sub, on) => `<div class="toggle-row" style="align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--seam)"><span>${esc(label)}<br><span class="mut" style="font-size:13px">${esc(sub)}</span></span><input type="checkbox" id="${id}" ${on ? "checked" : ""} style="width:22px;height:22px;flex:none;margin-left:12px;accent-color:var(--red-fill)" /></div>`;

function numberSheet(title, value, min, max, onSave, sub = "", step = 1) {
  const el = sheet(`<h2>${esc(title)}</h2>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}
    <div class="stepper"><span class="lbl">${esc(title)}</span><div class="ctl"><button data-d="-1" aria-label="Less"><i class="ti ti-minus" aria-hidden="true"></i></button><input id="ns-v" inputmode="numeric" value="${value}" /><button data-d="1" aria-label="More"><i class="ti ti-plus" aria-hidden="true"></i></button></div></div>
    <button class="primary" id="ns-save"><i class="ti ti-check" aria-hidden="true"></i>Save</button>`);
  const input = el.querySelector("#ns-v");
  el.querySelectorAll("[data-d]").forEach((b) => b.addEventListener("click", () => { input.value = Math.max(min, Math.min(max, (Number(input.value) || value) + Number(b.dataset.d) * step)); }));
  el.querySelector("#ns-save").addEventListener("click", () => {
    const v = Math.round(Number(input.value));
    if (!(v >= min && v <= max)) return toast(`Pick ${min}–${max}`);
    closeSheet(); onSave(v); toast("Saved. Today's plan is updated");
  });
}

function chooseType(type) {
  const t = typeOf(type);
  if (!confirm(`Start a ${t.name} block today? It starts a new block: week 1, with a test set on each exercise.`)) return false;
  addDirective({ kind: "program_type", type });
  closeSheet();
  toast(`${t.name} block started. Today's plan is updated`);
  return true;
}

function programTypeSheet() {
  const cur = resolved().programType;
  const opts = TYPE_IDS.map((id) => {
    const t = PROGRAM_TYPES[id];
    return `<button class="type-opt" data-type="${id}" aria-pressed="${id === cur}"><b>${esc(t.name)}${id === "volume" ? " (default)" : ""}</b>${esc(t.about)}<span class="mut">Progress: ${esc(t.progress)}</span></button>`;
  }).join("");
  const el = sheet(`<h2>Program type</h2><div class="sub">Every type keeps sets close to failure. They differ in how: sets, reps, tempo and rest. Switching starts a new block with test sets, and weights are only compared within the same type of work.</div><div class="type-list">${opts}</div>`);
  el.querySelectorAll("[data-type]").forEach((x) => x.addEventListener("click", () => {
    if (x.dataset.type === cur) return closeSheet();
    chooseType(x.dataset.type);
  }));
}

function prioritySheet() {
  const dir = resolved();
  const rows = GROWN.map((m) => {
    const lvl = dir.priorities[m] ?? "grow";
    const seg = (v, label) => `<button data-m="${esc(m)}" data-l="${v}" aria-pressed="${lvl === v}">${label}</button>`;
    return `<div class="note-label">${esc(cap(niceMuscleName(m)))}</div><div class="seg">${seg("maintain", "Maintain")}${seg("grow", "Grow")}${seg("specialize", "Priority")}</div>`;
  }).join("");
  const el = sheet(`<h2>Muscle priorities</h2><div class="sub">Priority starts a muscle higher and trains it earlier in the workout. Maintain keeps it at the minimum so other muscles can recover and grow.</div>${rows}`);
  el.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => {
    addDirective({ kind: "muscle_priority", muscle: b.dataset.m, level: b.dataset.l });
    el.querySelectorAll(`[data-m="${b.dataset.m}"]`).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    toast("Saved");
  }));
}

function muscleSheet(m, plan) {
  const x = plan?.muscles?.[m];
  if (!x) return;
  const hist = (plan.muscles && state.feedback.filter((f) => f.muscle === m).slice(-6).reverse()) || [];
  const fb = hist.map((f) => `<div class="row"><span>${esc(fmtDate(f.date))}</span><span class="r">${[f.soreness != null ? ["never sore", "healed early", "just healed", "still sore"][f.soreness] : null, f.pump != null ? `pump ${["low", "good", "great"][f.pump]}` : null, f.workload != null ? `workload ${["easy", "about right", "a lot"][f.workload]}` : null].filter(Boolean).join(" · ")}</span></div>`).join("");
  sheet(`<h2>${esc(cap(niceMuscleName(m)))}</h2><div class="sub">${x.done7} sets in the last 7 days · target about ${x.weeklyTarget} a week${x.capped ? ", the most your current exercises can give it" : ""}</div>
    <p style="font-size:15px;line-height:1.5">${x.perSession} sets per session (started this block at ${x.start}), trained about ${x.freq}× a week. The minimum to keep growing is ${x.floor} a week; above ${x.max} most people stop recovering.${x.lastChange?.d ? ` Last change: ${x.lastChange.d > 0 ? "+" : ""}${x.lastChange.d} set${Math.abs(x.lastChange.d) === 1 ? "" : "s"} because ${esc(x.lastChange.why)}.` : ""}</p>
    <div class="label">Your feedback</div><div class="rows">${fb || `<div class="row mut">No taps yet. Rate soreness before, and pump and workload after, and sets will follow.</div>`}</div>`);
}

export function settingsSheet() {
  const s = state.settings;
  const seg = (v, label) => `<button data-policy="${v}" aria-pressed="${s.policy === v}">${label}</button>`;
  const el = sheet(`<h2>Settings</h2>
    <div class="label" style="margin-top:12px">When you get stronger, progress by</div>
    <div class="seg">${seg("reps-first", "More reps")}${seg("balanced", "Balanced")}${seg("load-first", "More weight")}</div>
    <div class="toggle-row"><span>Rate reps left after each set<br><span class="mut" style="font-size:12px">Off: just hit the rep target, and the last set of each exercise goes for max reps</span></span><input type="checkbox" id="set-effort" ${s.rateEffort ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--red-fill);flex:none" /></div>
    <div class="toggle-row"><span>Vibrate on set and rest end</span><input type="checkbox" id="set-haptics" ${s.haptics ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--red-fill)" /></div>
    <button class="list-btn" id="rest-alerts"><span>Rest timer alerts</span><span class="mut">${esc(alertSummary(s))} <i class="ti ti-chevron-right" aria-hidden="true"></i></span></button>
    <button class="list-btn" id="new-block"><span>Start a new training block</span><span class="mut">${state.plan?.block?.start ? `current started ${esc(fmtDate(state.plan.block.start))}` : ""}</span></button>
    ${isNative() ? "" : `<a class="list-btn" href="v2.html" style="color:inherit;text-decoration:none"><span>Open classic IronLog</span><i class="ti ti-external-link" aria-hidden="true"></i></a>`}
    ${isNative() ? `<div class="mut" style="font-size:12px;margin-top:12px">iPhone app ${esc(nativeInfo().version ?? "")}</div>` : ""}`);
  el.querySelectorAll("[data-policy]").forEach((b) => b.addEventListener("click", () => {
    setSettings({ policy: b.dataset.policy });
    el.querySelectorAll("[data-policy]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.policy === b.dataset.policy)));
    toast("Applies from your next workout");
  }));
  el.querySelector("#rest-alerts").addEventListener("click", restAlertsSheet);
  el.querySelector("#set-effort").addEventListener("change", (ev) => { setSettings({ rateEffort: ev.target.checked }); toast(ev.target.checked ? "Reps-left buttons are back" : "Rep targets only"); });
  el.querySelector("#set-haptics").addEventListener("change", (ev) => { setSettings({ haptics: ev.target.checked }); setHaptics(ev.target.checked); });
  el.querySelector("#new-block").addEventListener("click", () => { if (confirm("Start a new 5-week block from today? Week 1 begins with 3 reps in the tank.")) { newBlock(); toast("New block started"); } });
}

// ── Rest timer alerts ──────────────────────────────────────────────────────
function alertSummary(s) {
  const on = [];
  if (s.restBeep ?? true) on.push("beep");
  if (isNative()) { if (s.nativeRest ?? true) on.push("lock screen"); return on.length ? on.join(" + ") : "off"; }
  if (s.restNotify && notifySupported() && Notification.permission === "granted") on.push("notification");
  if (isIOS() && s.iosTimer) on.push("iPhone timer");
  return on.length ? on.join(" + ") : "off";
}

// In the iPhone app rest alerts are real notifications.
async function nativeAlertsSheet() {
  const s = state.settings, st = await nativeCall("notifyStatus");
  const blocked = st === "denied";
  const el = sheet(`<h2>Rest timer alerts</h2><div class="sub">What happens when a rest hits 0</div>
    <div class="toggle-row"><span>Alert me when the phone is locked<br><span class="mut" style="font-size:13px">${blocked ? "Notifications are off for IronLog. Turn them on in iPhone Settings → Notifications → IronLog." : "A notification with your next set."}</span></span><input type="checkbox" id="na-rest" ${(s.nativeRest ?? true) && !blocked ? "checked" : ""} ${blocked ? "disabled" : ""} style="width:22px;height:22px;flex:none;accent-color:var(--red-fill)" /></div>
    <div class="toggle-row"><span>Beep in the app<br><span class="mut" style="font-size:13px">Plays over your music. The silent switch mutes it.</span></span><input type="checkbox" id="na-beep" ${s.restBeep ?? true ? "checked" : ""} style="width:22px;height:22px;flex:none;accent-color:var(--red-fill)" /></div>
    <button class="primary" id="na-test"><i class="ti ti-bell-ringing" aria-hidden="true"></i>Test in 5 seconds</button><div class="mut" style="font-size:13px;margin-top:8px">Tap it, then lock your phone.</div>`);
  el.querySelector("#na-rest").addEventListener("change", (ev) => { setSettings({ nativeRest: ev.target.checked }); if (!ev.target.checked) nativeCall("restCancel"); });
  el.querySelector("#na-beep").addEventListener("change", (ev) => setSettings({ restBeep: ev.target.checked }));
  el.querySelector("#na-test").addEventListener("click", () => { nativeCall("rest", { endAt: Date.now() + 5000, next: "this is a test" }); toast("Lock your phone now"); });
}

function restAlertsSheet() {
  if (isNative()) return nativeAlertsSheet();
  const s = state.settings;
  const ios = isIOS();
  const perm = notifySupported() ? Notification.permission : "unsupported";
  const toggle = (id, label, on, sub = "") => `<div class="toggle-row" style="align-items:flex-start;padding:10px 0"><span>${label}${sub ? `<br><span class="mut" style="font-size:13px;line-height:1.4">${sub}</span>` : ""}</span><input type="checkbox" id="${id}" ${on ? "checked" : ""} style="width:22px;height:22px;flex:none;margin-left:12px;accent-color:var(--red-fill)" /></div>`;
  const iosBlock = ios ? `
    <div class="label" style="margin-top:16px">iPhone lock screen</div>
    ${toggle("al-ios", "Start the iPhone timer each rest", s.iosTimer, "iPhone doesn't let web apps vibrate or run while locked. This hands each rest to the Clock app's timer, which counts down on your lock screen and rings at 0. Your phone jumps to Shortcuts for a second each set; +30s and Skip here don't change that timer.")}
    <div id="al-ios-setup" class="${s.iosTimer ? "" : "hidden"}">
      <ol class="check-list" style="margin:6px 0 8px;padding-left:20px;font-size:14px;line-height:1.5">
        <li>Open <b>Shortcuts</b>, tap <b>+</b>, name it <b>${esc(s.iosShortcut || "IronLog Rest")}</b>.</li>
        <li>Add the action <b>Start Timer</b>.</li>
        <li>Tap its duration, switch the unit to <b>seconds</b>, and set the number to the <b>Shortcut Input</b> variable.</li>
        <li>Tap <b>Test</b> below. The first time, iPhone asks to allow it; tap <b>Always Allow</b>.</li>
      </ol>
      <div class="note-label">Shortcut name</div>
      <input class="note-input" id="al-ios-name" style="min-height:0;height:44px" value="${esc(s.iosShortcut || "IronLog Rest")}" />
      <button class="secondary" id="al-ios-test" style="margin-top:8px">Test with a 10 s timer</button>
    </div>` : "";
  const notifySub = perm === "unsupported"
    ? "Not available in this browser. Add IronLog to your home screen and open it from there."
    : perm === "denied"
      ? "Notifications are blocked for IronLog. Turn them on in your phone's settings for this app, then come back."
      : ios
        ? "Only fires if IronLog is still running in the background; once the phone locks, iPhone pauses it. Use the iPhone timer below for the lock screen."
        : "When the phone is locked or you're in another app: a notification that vibrates at 0. Locking mid-rest also shows when rest ends.";
  const el = sheet(`<h2>Rest timer alerts</h2><div class="sub">What happens when a rest hits 0</div>
    ${toggle("al-beep", "Beep in the app", s.restBeep ?? true, ios ? "Plays over your music. The silent switch mutes it." : "Plays over your music.")}
    ${toggle("al-notify", "Notify when the phone is locked", !!s.restNotify && perm === "granted", notifySub)}
    ${iosBlock}
    <button class="primary" id="al-test" style="margin-top:14px"><i class="ti ti-bell-ringing" aria-hidden="true"></i>Test the alert</button>`);

  el.querySelector("#al-beep").addEventListener("change", (ev) => setSettings({ restBeep: ev.target.checked }));
  const notifyBox = el.querySelector("#al-notify");
  if (perm === "unsupported" || perm === "denied") notifyBox.disabled = true;
  notifyBox.addEventListener("change", async (ev) => {
    if (!ev.target.checked) return setSettings({ restNotify: false });
    const r = await requestNotify();
    if (r === "granted") { setSettings({ restNotify: true }); toast("Rest notifications on"); }
    else { ev.target.checked = false; setSettings({ restNotify: false }); toast(r === "denied" ? "Notifications were blocked" : "Notifications aren't available here"); }
  });
  el.querySelector("#al-test").addEventListener("click", () => { testAlert(); });
  if (ios) {
    el.querySelector("#al-ios").addEventListener("change", (ev) => {
      setSettings({ iosTimer: ev.target.checked });
      el.querySelector("#al-ios-setup").classList.toggle("hidden", !ev.target.checked);
    });
    el.querySelector("#al-ios-name").addEventListener("change", (ev) => setSettings({ iosShortcut: ev.target.value.trim() || "IronLog Rest" }));
    el.querySelector("#al-ios-test").addEventListener("click", () => {
      setSettings({ iosShortcut: el.querySelector("#al-ios-name").value.trim() || "IronLog Rest" });
      runIosTimer(10);
    });
  }
}
