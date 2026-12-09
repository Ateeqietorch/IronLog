// Progress tab: weekly or monthly sets per muscle against your goals, how the
// period is going, strength changes, PRs, and lift goals you set yourself.
// Numbers come from engine/stats.js; goals per muscle are the coach's weekly
// targets (Plan tab), so this tab and the workouts agree.
import { state, setSettings, planFor, suggestNext, today } from "./store.js";
import { niceMuscleName } from "../engine/directives.js";
import { periodBounds, elapsedDays, weeklyGoals, goalStatus, summary, prsIn, liftChanges, liftGoalProgress, trend, weightChange, epley } from "../engine/stats.js";
import { esc, sheet, closeSheet, fmtDate, toast } from "./dom.js";

let kind = "week"; // week | month
let back = 0;      // periods before the current one
let showAllLifts = false;

const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x);
const nameOf = (id) => state.index.byId.get(id)?.name ?? id;
const fmt1 = (x) => (Math.round(x * 10) / 10).toString();
const short = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
const monthName = (iso, long = true) => new Date(iso + "T12:00:00").toLocaleDateString(undefined, long ? { month: "long", year: "numeric" } : { month: "short" });
const kLb = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${fmt1(n / 1000)}k` : String(n));

function currentTargets() {
  try { return (state.plan ?? planFor(suggestNext(today()).day.key).plan)?.muscles ?? null; } catch { return null; }
}

const STATUS = {
  hit: ["Hit", "ok"], high: ["Over max", "high"], "on-pace": ["On pace", "pace"],
  behind: ["Behind", "behind"], short: ["Short", "behind"], under: ["Under min", "behind"],
};

export function renderProgressTab(root) {
  const now = today();
  const sets = state.normSets ?? [];
  const idx = state.index;
  const goals = weeklyGoals(currentTargets());
  const p = periodBounds(kind, now, back);
  const prev = periodBounds(kind, now, back + 1);
  const g = goalStatus({ sets, index: idx, period: p, goals, today: now });
  const sum = summary(sets, p), sumPrev = summary(sets, prev);
  const prs = prsIn(sets, p);
  const bw = weightChange(state.weights, p);
  const isWeek = kind === "week";
  const unit = isWeek ? "week" : "month";

  // Period header
  const endDay = new Date(Date.parse(p.end + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
  const label = isWeek
    ? (back === 0 ? "This week" : back === 1 ? "Last week" : `Week of ${short(p.start)}`)
    : (back === 0 ? "This month" : monthName(p.start));
  const range = isWeek ? `${short(p.start)} – ${short(endDay)}` : monthName(p.start);
  const left = p.days - g.elapsed;
  const nav = `<div class="wk-nav"><button class="icon-btn" id="pg-prev" aria-label="Previous ${unit}"><i class="ti ti-chevron-left" aria-hidden="true"></i></button><span><b>${esc(label)}</b><br><span class="mut" style="font-size:12px">${esc(range)}</span></span><button class="icon-btn" id="pg-next" aria-label="Next ${unit}" ${back === 0 ? "disabled" : ""}><i class="ti ti-chevron-right" aria-hidden="true"></i></button></div>`;

  // Hero: how much of the set goal is done
  const paceNote = g.over
    ? (g.pct >= 100 ? `Every muscle hit its goal.` : `${g.hit} of ${g.count} muscles hit their goal.`)
    : `${g.hit} of ${g.count} muscles there · ${left} day${left === 1 ? "" : "s"} left`;
  const behind = g.rows.filter((r) => r.status === "behind");
  const hero = `<section class="card pg-hero">
      <div class="label" style="margin-top:0"><i class="ti ti-target-arrow" aria-hidden="true"></i> Set goal${back === 0 ? `, this ${unit}` : ""}</div>
      <div class="pg-hero-row"><span class="num pg-pct">${g.pct}<small>%</small></span><span class="mut pg-hero-note">${esc(paceNote)}</span></div>
      <div class="pbar" role="img" aria-label="${g.pct}% of the set goal done"><i style="width:${Math.min(100, g.pct)}%"></i>${!g.over && g.elapsed ? `<b style="left:${Math.round((g.elapsed / p.days) * 100)}%" title="Even pace"></b>` : ""}</div>
      ${!g.over && behind.length ? `<p class="review-txt" style="margin-top:8px">Behind pace: ${behind.slice(0, 4).map((r) => `${esc(cap(niceMuscleName(r.muscle)))} (${fmt1(r.left)} to go)`).join(", ")}.</p>` : ""}
    </section>`;

  // Stat tiles, each against the period before
  const delta = (a, b, fmt = String) => {
    if (!b) return "";
    const d = a - b;
    if (!d) return `<span class="mut">same as last ${unit}</span>`;
    return `<span class="${d > 0 ? "up" : "down"}">${d > 0 ? "+" : "−"}${fmt(Math.abs(d))}</span> <span class="mut">vs last</span>`;
  };
  const tile = (n, lbl, d) => `<div class="tile"><span class="num">${n}</span><span class="tl">${lbl}</span><span class="td">${d}</span></div>`;
  const tiles = `<div class="tiles">
      ${tile(sum.workouts, "Workouts", back === 0 && !g.over ? `<span class="mut">last ${unit}: ${sumPrev.workouts}</span>` : delta(sum.workouts, sumPrev.workouts))}
      ${tile(sum.sets, "Working sets", back === 0 && !g.over ? `<span class="mut">last ${unit}: ${sumPrev.sets}</span>` : delta(sum.sets, sumPrev.sets))}
      ${tile(kLb(sum.tonnage), "Volume, lb", back === 0 && !g.over ? `<span class="mut">last ${unit}: ${kLb(sumPrev.tonnage)}</span>` : delta(sum.tonnage, sumPrev.tonnage, kLb))}
      ${tile(prs.length, prs.length === 1 ? "Best lift" : "Best lifts", `<span class="mut">new personal bests</span>`)}
    </div>
    ${bw?.change != null ? `<div class="mut" style="font-size:13px;margin:8px 16px 0"><i class="ti ti-scale" aria-hidden="true"></i> Bodyweight ${fmt1(bw.first.weight)} → ${fmt1(bw.last.weight)} lb (${bw.change > 0 ? "+" : ""}${fmt1(bw.change)})</div>` : ""}`;

  // Trend: goal coverage per period
  const n = isWeek ? 12 : 6;
  const tr = trend({ sets, index: idx, kind, today: now, n, goals });
  const chart = trendChart(tr, n - 1 - back, isWeek);

  // Sets per muscle
  const muscleRows = g.rows.map((r) => {
    const [txt, cls] = STATUS[r.status];
    const max = Math.max(r.max, r.done, r.goal, 1);
    const pct = (v) => Math.min(100, Math.round((v / max) * 100));
    return `<button class="row pg-mrow" data-m="${esc(r.muscle)}"><span style="flex:1;min-width:0">${esc(cap(niceMuscleName(r.muscle)))} <span class="pg-st ${cls}">${txt}</span>${r.level === "specialize" ? ` <span class="pill lever up">Priority</span>` : ""}
        <div class="vbar pg-vbar" aria-hidden="true"><i class="${r.status === "hit" ? "ok" : r.status === "high" ? "high" : r.status === "on-pace" ? "" : "behind"}" style="width:${pct(r.done)}%"></i><b style="left:${pct(r.floor)}%"></b><b class="tgt" style="left:${pct(r.goal)}%"></b></div>
        <span class="mut" style="font-size:12px">${r.direct} direct · minimum ${fmt1(r.floor)}${r.left ? ` · ${fmt1(r.left)} to go` : ""}</span></span>
      <span class="r"><span class="num" style="font-size:22px;color:var(--silver)">${fmt1(r.done)}</span><br>of ${fmt1(r.goal)}</span></button>`;
  }).join("");

  // Strength
  const changes = liftChanges(sets, p, prev).filter((c) => c.before);
  const shown = showAllLifts ? changes : changes.slice(0, 8);
  const liftRows = shown.map((c) => `<div class="row"><span>${esc(nameOf(c.id))}<br><span class="mut" style="font-size:12px">Best ${fmt1(c.now.load)} × ${c.now.reps}${c.before ? ` · last ${unit} ${fmt1(c.before.load)} × ${c.before.reps}` : ""}</span></span><span class="r"><span class="${c.pct > 0.4 ? "up" : c.pct < -0.4 ? "down" : ""}" style="font-size:16px">${c.pct > 0 ? "+" : c.pct < 0 ? "−" : ""}${fmt1(Math.abs(c.pct))}%</span><br>est. max ${Math.round(c.now.e)}</span></div>`).join("");
  const up = changes.filter((c) => c.pct > 0.4).length, down = changes.filter((c) => c.pct < -0.4).length;
  const prRows = prs.map((x) => `<div class="row"><span><i class="ti ti-star" style="color:var(--red)" aria-hidden="true"></i> ${esc(nameOf(x.id))}<br><span class="mut" style="font-size:12px">${esc(fmtDate(x.date))}</span></span><span class="r"><span style="color:var(--silver);font-size:16px">${fmt1(x.load)} × ${x.reps}</span><br>est. max ${Math.round(x.e)} (+${fmt1(x.gain)})</span></div>`).join("");

  // Lift goals
  const lg = (state.settings.liftGoals ?? []).map((goal) => ({ goal, pr: liftGoalProgress(goal, sets, now) }));
  const goalCards = lg.map(({ goal, pr }) => `<div class="row pg-goal" style="flex-direction:column;gap:6px">
      <div style="display:flex;justify-content:space-between;gap:10px"><span>${esc(nameOf(goal.exerciseId))}<br><span class="mut" style="font-size:12px">Goal ${fmt1(goal.load)} lb × ${goal.reps}${pr.hitAt ? ` · hit ${esc(fmtDate(pr.hitAt.date))}` : pr.current ? ` · now ${fmt1(pr.current.load)} × ${pr.current.reps}` : " · no recent sets"}</span></span>
        <span class="r"><span class="num" style="font-size:22px;color:${pr.pct >= 100 ? "var(--done)" : "var(--silver)"}">${pr.pct}%</span></span></div>
      <div class="pbar sm"><i class="${pr.pct >= 100 ? "ok" : ""}" style="width:${pr.pct}%"></i></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="mut" style="font-size:12px">${pr.pct >= 100 ? "Done. Set a new one?" : pr.repsAtGoal != null ? `You'd get about ${pr.repsAtGoal} rep${pr.repsAtGoal === 1 ? "" : "s"} at ${fmt1(goal.load)} lb today` : "Log this lift to track it"}</span>
        <button class="icon-btn" data-rmgoal="${esc(goal.id)}" aria-label="Remove goal"><i class="ti ti-trash" aria-hidden="true"></i></button></div>
    </div>`).join("");

  root.innerHTML = `<header class="p-head"><h1>Progress</h1></header>
    <div class="seg" style="margin:4px 12px 6px" role="group" aria-label="Period">
      <button data-kind="week" aria-pressed="${isWeek}">Week</button><button data-kind="month" aria-pressed="${!isWeek}">Month</button>
    </div>
    ${nav}
    ${sets.length ? `${hero}${tiles}
    <div class="group-title">Set goal by ${unit}, last ${n}</div>${chart}
    <div class="group-title">Sets per muscle</div>
    <div class="mut" style="font-size:13px;margin:-4px 16px 8px">Counted like your coach counts: 1 for each muscle a set mainly trains, ½ for muscles it also works. Goal (red tick) is the coach's weekly target${isWeek ? "" : " for each week of the month"}; grey tick is the minimum to grow. Tap a muscle for its exercises.</div>
    <div class="rows">${muscleRows || `<div class="row mut">No muscle goals yet.</div>`}</div>
    <div class="group-title">Lift goals</div>
    <div class="rows">${goalCards || `<div class="row mut">Set a target like Hack Squat 270 × 8 and track how close you are.</div>`}</div>
    <div style="margin:10px 12px 0"><button class="secondary" id="pg-addgoal" style="height:44px"><i class="ti ti-flag" aria-hidden="true"></i> Add a lift goal</button></div>
    ${prRows ? `<div class="group-title">New personal bests</div><div class="rows">${prRows}</div>` : ""}
    <div class="group-title">Strength vs last ${unit}${changes.length ? ` · ${up} up, ${down} down` : ""}</div>
    <div class="mut" style="font-size:13px;margin:-4px 16px 8px">Each lift's best set this ${unit} against its best last ${unit}, as an estimated 1-rep max. Tempo days are lighter on purpose, so the best set of the ${unit} is what counts.</div>
    <div class="rows">${liftRows || `<div class="row mut">Lifts you trained both ${unit}s show up here.</div>`}</div>
    ${changes.length > 8 && !showAllLifts ? `<button class="link" id="pg-all" style="margin:8px 16px">Show all ${changes.length}</button>` : ""}`
    : `<div class="empty">Log a workout and your weekly sets, goals, and strength changes show up here.</div>`}
    <div style="height:16px"></div>`;

  root.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => { kind = b.dataset.kind; back = 0; showAllLifts = false; renderProgressTab(root); }));
  root.querySelector("#pg-prev")?.addEventListener("click", () => { back += 1; renderProgressTab(root); });
  root.querySelector("#pg-next")?.addEventListener("click", () => { back = Math.max(0, back - 1); renderProgressTab(root); });
  root.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => { back = Number(b.dataset.back); renderProgressTab(root); }));
  root.querySelectorAll(".pg-mrow").forEach((b) => b.addEventListener("click", () => muscleSheet(b.dataset.m, g.rows.find((r) => r.muscle === b.dataset.m), goals)));
  root.querySelector("#pg-all")?.addEventListener("click", () => { showAllLifts = true; renderProgressTab(root); });
  root.querySelector("#pg-addgoal")?.addEventListener("click", () => pickLiftSheet(root));
  root.querySelectorAll("[data-rmgoal]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("Remove this goal?")) return;
    setSettings({ liftGoals: (state.settings.liftGoals ?? []).filter((x) => x.id !== b.dataset.rmgoal) });
    toast("Goal removed");
  }));
}

// Bars of goal coverage per period, 100% line. Tap a bar to open that period.
function trendChart(tr, selected, isWeek) {
  const W = 340, H = 120, top = 14, bottom = 22, left = 4, right = 30;
  const n = tr.length, slot = (W - left - right) / n, bw = Math.min(18, slot - 4);
  const y = (pct) => top + (H - top - bottom) * (1 - Math.min(pct, 120) / 120);
  const bars = tr.map((t, i) => {
    const x = left + i * slot + (slot - bw) / 2;
    const h = Math.max(t.pct ? 2 : 0, y(0) - y(t.pct));
    const sel = i === selected;
    const lbl = isWeek ? short(t.start) : monthName(t.start, false);
    const showLbl = isWeek ? (i % 3 === (n - 1) % 3 || sel) : true;
    return `<g class="pg-bar${sel ? " sel" : ""}" data-back="${n - 1 - i}" role="button" aria-label="${esc(lbl)}: ${t.pct}% of set goal, ${t.sets} sets">
        <title>${esc(lbl)}: ${t.pct}% of goal · ${t.sets} sets</title>
        <rect x="${left + i * slot}" y="0" width="${slot}" height="${H}" fill="transparent"/>
        <path d="M${x},${y(0)} v${-Math.max(0, h - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${Math.max(0, h - 4)} z" class="b"/>
        ${sel ? `<text x="${x + bw / 2}" y="${y(t.pct) - 4}" text-anchor="middle" class="v">${t.pct}%</text>` : ""}
        ${showLbl ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" class="xl">${esc(lbl)}</text>` : ""}
      </g>`;
  }).join("");
  return `<div class="pg-chart"><svg viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Set goal coverage by ${isWeek ? "week" : "month"}">
      <line x1="${left}" x2="${W - right}" y1="${y(100)}" y2="${y(100)}" class="goal"/><text x="${W - right + 4}" y="${y(100) + 4}" class="xl">goal</text>
      <line x1="${left}" x2="${W - right}" y1="${y(0)}" y2="${y(0)}" class="base"/>
      ${bars}</svg></div>`;
}

function muscleSheet(m, row, goals) {
  if (!row) return;
  const ex = Object.entries(row.byExercise).sort((a, b) => b[1] - a[1]).map(([id, k]) => `<div class="row"><span>${esc(nameOf(id))}</span><span class="r">${k} set${k === 1 ? "" : "s"}</span></div>`).join("");
  const n = kind === "week" ? 8 : 6;
  const hist = [];
  for (let b = back; b < back + n; b++) {
    const p = periodBounds(kind, today(), b);
    const r = goalStatus({ sets: state.normSets, index: state.index, period: p, goals: { [m]: goals[m] }, today: today() }).rows[0];
    hist.push({ p, r });
  }
  const max = Math.max(1, ...hist.map((h) => Math.max(h.r.done, h.r.goal)));
  const histRows = hist.map(({ p, r }) => `<div class="row"><span>${esc(kind === "week" ? short(p.start) : monthName(p.start))}<div class="vbar" aria-hidden="true"><i class="${r.done >= r.goal ? "ok" : ""}" style="width:${Math.round((r.done / max) * 100)}%"></i><b class="tgt" style="left:${Math.round((r.goal / max) * 100)}%"></b></div></span><span class="r num" style="font-size:18px;color:var(--silver)">${fmt1(r.done)}<span class="mut" style="font-size:13px"> / ${fmt1(r.goal)}</span></span></div>`).join("");
  sheet(`<h2>${esc(cap(niceMuscleName(m)))}</h2>
    <div class="sub">${fmt1(row.done)} of ${fmt1(row.goal)} sets · minimum ${fmt1(row.floor)} · most people stop recovering above ${fmt1(row.max)}</div>
    <div class="label">Exercises that trained it directly</div><div class="rows" style="margin:0">${ex || `<div class="row mut">None this ${kind}.</div>`}</div>
    <div class="label">By ${kind}</div><div class="rows" style="margin:0">${histRows}</div>
    <p class="mut" style="font-size:13px;margin-top:10px">To change this goal, prioritize or maintain the muscle on the Plan tab, or ask the coach.</p>`);
}

// ── Lift goal flow: pick a lift you've logged, then weight × reps ─────────
function pickLiftSheet(root) {
  const last = new Map();
  for (const s of state.normSets) last.set(s.id, s.date);
  const ids = [...last].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
  const list = (q) => ids.filter((id) => nameOf(id).toLowerCase().includes(q.toLowerCase())).slice(0, 40)
    .map((id) => `<button class="list-btn" data-pick="${esc(id)}"><span>${esc(nameOf(id))}</span><span class="mut">${esc(short(last.get(id)))} <i class="ti ti-chevron-right" aria-hidden="true"></i></span></button>`).join("");
  const el = sheet(`<h2>Lift goal</h2><div class="sub">Pick a lift you've logged</div>
    <input class="note-input" id="pg-q" style="min-height:0;height:44px;margin-bottom:8px" placeholder="Search" autocomplete="off" />
    <div class="rows" style="margin:0" id="pg-list">${list("") || `<div class="row mut">Log a lift first.</div>`}</div>`);
  const wire = () => el.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => goalSheet(root, b.dataset.pick)));
  el.querySelector("#pg-q").addEventListener("input", (ev) => { el.querySelector("#pg-list").innerHTML = list(ev.target.value) || `<div class="row mut">No match.</div>`; wire(); });
  wire();
}

function goalSheet(root, id) {
  const now = today();
  const pr = liftGoalProgress({ exerciseId: id, load: 1, reps: 1, created: now }, state.normSets, now);
  const cur = pr.current;
  // Suggest about 5% stronger at the same reps, rounded to 5 lb.
  const reps0 = cur?.reps ?? 8;
  const load0 = cur ? Math.round((cur.load * 1.05) / 5) * 5 : 100;
  const step = (lbl, idv, v, inc) => `<div class="stepper"><span class="lbl">${lbl}</span><div class="ctl"><button data-s="${idv}" data-d="${-inc}" aria-label="Less"><i class="ti ti-minus" aria-hidden="true"></i></button><input id="${idv}" inputmode="decimal" value="${v}" /><button data-s="${idv}" data-d="${inc}" aria-label="More"><i class="ti ti-plus" aria-hidden="true"></i></button></div></div>`;
  const el = sheet(`<h2>${esc(nameOf(id))}</h2><div class="sub">${cur ? `Best set in the last 6 weeks: ${fmt1(cur.load)} × ${cur.reps}` : "No sets in the last 6 weeks"}</div>
    ${step("Weight, lb", "pg-w", load0, 5)}${step("Reps", "pg-r", reps0, 1)}
    <div class="mut" id="pg-gap" style="font-size:13px;margin:4px 2px 0"></div>
    <button class="primary" id="pg-save"><i class="ti ti-check" aria-hidden="true"></i>Set goal</button>`);
  const read = () => ({ w: Number(el.querySelector("#pg-w").value) || 0, r: Math.round(Number(el.querySelector("#pg-r").value) || 0) });
  const gap = () => {
    const { w, r } = read();
    const t = epley(w, r);
    el.querySelector("#pg-gap").textContent = t && pr.currentE1rm ? (t <= pr.currentE1rm ? "You can already do about this. Aim a little higher?" : `About ${Math.round((t / pr.currentE1rm - 1) * 100)}% stronger than your best recent set.`) : r > 20 ? "Pick 20 reps or fewer." : "";
  };
  el.querySelectorAll("[data-s]").forEach((b) => b.addEventListener("click", () => {
    const inp = el.querySelector(`#${b.dataset.s}`);
    inp.value = Math.max(0, (Number(inp.value) || 0) + Number(b.dataset.d));
    gap();
  }));
  el.querySelectorAll("input").forEach((i) => i.addEventListener("input", gap));
  gap();
  el.querySelector("#pg-save").addEventListener("click", () => {
    const { w, r } = read();
    if (!(w > 0) || !(r >= 1 && r <= 20)) return toast("Enter a weight and 1–20 reps");
    const goal = { id: `g${Date.now().toString(36)}`, exerciseId: id, load: w, reps: r, created: now, startE1rm: pr.currentE1rm || null };
    setSettings({ liftGoals: [...(state.settings.liftGoals ?? []), goal] });
    closeSheet();
    toast("Goal set");
  });
}
