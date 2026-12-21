// Edit any day of the program by hand: sets, order, add, replace, remove.
// Saves on every tap, no coach (and no AI tokens) involved.
import { state, applyProgramEdits, addExercise } from "./store.js";
import { rankAlternatives, searchExercises } from "../engine/alternatives.js";
import { isAvoided } from "../engine/validate.js";
import { active } from "../data/constraints.js";
import { FREE_EXERCISE_DB } from "../engine/seed/free-exercise-db.js";
import { esc, sheet, closeSheet, toast } from "./dom.js";

const dayOf = (key) => state.program.days.find((d) => d.key === key);
const run = (edit) => {
  const r = applyProgramEdits([edit]);
  if (r.problems.length) toast(r.problems[0]);
  return r.applied.length > 0;
};

export function editDaySheet(key) {
  const day = dayOf(key);
  if (!day) return;
  const rows = day.exercises.map((e, i) => `<div class="pe-row">
      <div class="pe-top"><span class="pe-name">${esc(e.name)}</span><button class="icon-btn" data-del="${i}" aria-label="Remove ${esc(e.name)}"><i class="ti ti-trash" aria-hidden="true"></i></button></div>
      <div class="pe-ctl">
        <button class="icon-btn" data-sets="-1" data-i="${i}" aria-label="One set fewer" ${e.sets <= 1 ? "disabled" : ""}><i class="ti ti-minus" aria-hidden="true"></i></button>
        <span class="num pe-n">${e.sets}</span><span class="mut">sets</span>
        <button class="icon-btn" data-sets="1" data-i="${i}" aria-label="One set more" ${e.sets >= 8 ? "disabled" : ""}><i class="ti ti-plus" aria-hidden="true"></i></button>
        <span style="flex:1"></span>
        <button class="icon-btn" data-swap="${i}" aria-label="Replace ${esc(e.name)}"><i class="ti ti-arrows-exchange" aria-hidden="true"></i></button>
        <button class="icon-btn" data-up="${i}" aria-label="Move up" ${i === 0 ? "disabled" : ""}><i class="ti ti-chevron-up" aria-hidden="true"></i></button>
        <button class="icon-btn" data-down="${i}" aria-label="Move down" ${i === day.exercises.length - 1 ? "disabled" : ""}><i class="ti ti-chevron-down" aria-hidden="true"></i></button>
      </div></div>`).join("");
  const el = sheet(`<h2>Edit ${esc(day.label)}</h2><div class="sub">Changes save as you tap. These set counts are the starting point; the coach engine adds or trims from there.</div>
    ${rows}
    <button class="secondary" id="pe-add" style="margin-top:12px"><i class="ti ti-plus" aria-hidden="true"></i>Add an exercise</button>
    <button class="primary" id="pe-done"><i class="ti ti-check" aria-hidden="true"></i>Done</button>`);
  const again = () => { const top = document.querySelector(".sheet")?.scrollTop ?? 0; editDaySheet(key); const s = document.querySelector(".sheet"); if (s) s.scrollTop = top; };
  el.querySelectorAll("[data-sets]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.i); if (run({ action: "set_sets", day: key, exercise: i, sets: day.exercises[i].sets + Number(b.dataset.sets) })) again(); }));
  el.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.up); if (run({ action: "move", day: key, exercise: i, position: i - 1 })) again(); }));
  el.querySelectorAll("[data-down]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.down); if (run({ action: "move", day: key, exercise: i, position: i + 1 })) again(); }));
  el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.del); if (confirm(`Remove ${day.exercises[i].name} from ${day.label}?`) && run({ action: "remove", day: key, exercise: i })) again(); }));
  el.querySelectorAll("[data-swap]").forEach((b) => b.addEventListener("click", () => {
    const i = Number(b.dataset.swap), e = day.exercises[i];
    pickExercise({ title: `Replace ${e.name}`, like: state.index.byId.get(e.exerciseId), onBack: again, onPick: (to) => { addExercise(to); run({ action: "replace", day: key, exercise: i, toExerciseId: to.id }); again(); } });
  }));
  el.querySelector("#pe-add").addEventListener("click", () => pickExercise({ title: `Add to ${day.label}`, onBack: again, onPick: (to) => { addExercise(to); run({ action: "add", day: key, toExerciseId: to.id, sets: 3 }); again(); } }));
  el.querySelector("#pe-done").addEventListener("click", closeSheet);
}

// Search the whole catalog; `like` lists close matches before you type.
export function pickExercise({ title, like = null, onPick, onBack = null }) {
  const all = new Map([...state.index.list, ...FREE_EXERCISE_DB].map((x) => [x.id, x]));
  const row = (x) => `<button class="list-btn" data-pick="${esc(x.id)}"><span>${esc(x.name)}<br><span class="alt-sub">${esc(Object.entries(x.contributions ?? {}).filter(([, v]) => v >= 1).map(([m]) => m.replace(/-/g, " ")).slice(0, 3).join(", "))}</span></span></button>`;
  const first = like ? rankAlternatives(like, state.index.list, { models: state.models, limit: 10, avoid: (c) => !!isAvoided(c, active(state.constraints)) }).map((r) => r.ex) : [];
  const el = sheet(`<h2>${esc(title)}</h2>
    <input class="search" id="px-q" type="search" autocomplete="off" placeholder="Search any exercise" aria-label="Search exercises" style="margin-top:8px" />
    <div id="px-list"></div>${onBack ? `<button class="link" id="px-back">Back</button>` : ""}`);
  const list = el.querySelector("#px-list"), q = el.querySelector("#px-q");
  const draw = () => {
    const hits = q.value.trim() ? searchExercises(q.value, [state.index.list, FREE_EXERCISE_DB], { models: state.models }).map((h) => h.ex) : first;
    list.innerHTML = hits.length ? hits.map(row).join("") : `<div class="mut" style="padding:12px 0">${q.value.trim() ? "Nothing matches. Try a shorter name." : "Type a name to search."}</div>`;
    list.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => onPick(all.get(b.dataset.pick))));
  };
  q.addEventListener("input", draw); draw(); q.focus({ preventScroll: true });
  el.querySelector("#px-back")?.addEventListener("click", onBack);
}
