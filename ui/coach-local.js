// Questions IronLog can answer itself, straight from the engine: instant,
// offline, and no AI tokens. Only whole messages that clearly match are
// handled here; anything else goes to the AI coach.
import { state, today, nutritionView, planFor, suggestNext, directives } from "./store.js";
import { rollingWeeks, growthStatus, GROWN } from "../engine/volume.js";
import { niceMuscleName } from "../engine/directives.js";
import { exerciseStats } from "../engine/exercise-stats.js";
import { resolveExercise, MUSCLES } from "../engine/catalog.js";
import { isDone } from "./session.js";

const nice = (m) => niceMuscleName(m);
const dirPyramid = () => directives().techniques?.pyramid !== false;
const cap = (x) => x[0].toUpperCase() + x.slice(1);
const first = (t) => String(t ?? "").split(/(?<=[.!])\s/)[0];
const setsText = (p) => (p?.sets ?? []).map((x) => `${x.load}×${x.reps}`).join(", ");
const day = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

function whyToday() {
  const s = state.session;
  if (!s || s.saved) return "There's no open workout right now. Pick a day on Train and I'll explain its numbers.";
  const left = s.exercises.filter((e) => !isDone(e) && e.plan);
  if (!left.length) return "Every exercise today is done.";
  return `${left.slice(0, 7).map((e) => `- **${e.ex?.name ?? e.name}**, ${setsText(e.plan)}. ${first(e.plan.text)}`).join("\n")}`;
}
function whyCurrent() {
  const s = state.session, e = s && !s.saved ? s.exercises[s.cur] : null;
  return e?.plan ? `**${e.ex?.name ?? e.name}**: ${e.plan.text}` : whyToday();
}
function neglected() {
  const w = rollingWeeks(state.normSets ?? [], state.index, today(), 4);
  const rows = GROWN.map((m) => { const g = (k) => w[k].perMuscle?.[m]?.sets ?? 0; const wk = g(0), avg = (g(0) + g(1) + g(2) + g(3)) / 4; return { m, wk, avg, ...growthStatus(m, avg) }; })
    .filter((x) => x.state === "below").sort((a, b) => a.avg / a.min - b.avg / b.min);
  if (!rows.length) return "None. Over the last 4 weeks every muscle averaged enough hard sets a week to grow.";
  return `Averaged over the last 4 weeks, these are under the weekly sets that grow a muscle:\n${rows.map((x) => `- **${cap(nice(x.m))}**: ${Math.round(x.avg * 10) / 10} a week, needs about ${x.min} (${x.wk} in the last 7 days)`).join("\n")}\n\nPlan → Progress has the full list. To add sets, use Plan → Program → Edit, or tell me to prioritize one.`;
}
function weightRate() {
  const n = state.nutrition;
  if (!n.profile || !n.goal) return "Set up the Macros tab first, then I can compare your weight trend with your goal.";
  const v = nutritionView(), last = state.weights[state.weights.length - 1];
  const f = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x * 10) / 10)} lb a week`;
  if (v.rate == null) return `I can't tell yet. It takes at least 4 weigh-ins over a week or more, inside the last 3 weeks${last ? `, and your last one was ${day(last.date)}` : ""}. Your goal is ${f(v.goalRate ?? 0)}.`;
  const gap = v.rate - v.goalRate;
  return `You're at ${f(v.rate)} and your goal is ${f(v.goalRate)}. ${Math.abs(gap) <= 0.25 ? "That's on track." : gap < 0 ? "That's faster on the way down than planned." : "That's slower on the way down, or faster on the way up, than planned."} Today's target is ${v.target?.kcal?.toLocaleString() ?? "—"} calories and ${v.target?.protein ?? "—"} g protein.`;
}
function next() {
  const s = state.session;
  if (!s) return null;
  const p = s.saved ? null : s;
  if (!p) { const nx = suggestNext(); if (!nx?.day) return null; const { plan } = planFor(nx.day.key); return `Next is **${nx.day.label}**:\n${plan.exercises.map((e) => `- ${e.ex?.name ?? e.slot.name}: ${setsText(e.decision)}`).join("\n")}`; }
  return `Today is **${p.dayLabel}**, about ${p.minutes ?? "—"} minutes:\n${p.exercises.map((e) => `- ${e.ex?.name ?? e.name}: ${setsText(e.plan) || `${e.sets} sets`}`).join("\n")}`;
}
function bestOn(q) {
  const ex = resolveExercise(q, state.index).match;
  if (!ex) return null;
  const st = exerciseStats(state.normSets ?? [], ex, { bodyweight: state.bodyweight ?? 0 });
  if (!st.sessions.length) return null;
  const l = st.sessions[st.sessions.length - 1];
  return `**${ex.name}**\n${st.best ? `- Best normal set: ${st.best.best.load}×${st.best.best.reps} on ${day(st.best.date)}\n` : ""}${st.bestTempo ? `- Best tempo set: ${st.bestTempo.best.load}×${st.bestTempo.best.reps} on ${day(st.bestTempo.date)}\n` : ""}- Last time, ${day(l.date)}${l.tempo ? " (tempo)" : ""}: ${l.sets.map((x) => `${x.load}×${x.reps}`).join(", ")}`;
}
const muscleFrom = (t) => { const x = t.toLowerCase().trim().replace(/\s+/g, "-"); return MUSCLES.find((m) => m === x || m === `${x}s` || `${m}` === x.replace(/s$/, "")) ?? { shoulders: "side-delts", delts: "side-delts", "side-delt": "side-delts", "rear-delt": "rear-delts", hams: "hamstrings", tris: "triceps", bis: "biceps", back: null }[x] ?? null; };

// Returns { reply } to show, { tool, input, reply } to run a change the
// lifter plainly asked for, or null for the AI.
export function localAnswer(text) {
  const t = String(text ?? "").trim().replace(/[?.!]+$/, "").replace(/’/g, "'");
  if (!t || t.length > 90) return null;
  let m;
  if (/^(why are these my numbers( today)?|why (these|are these) numbers( today)?|explain (today'?s|my) numbers)$/i.test(t)) return { reply: whyToday() };
  if (/^why (this|is this|that) (weight|number|many reps)$/i.test(t)) return { reply: whyCurrent() };
  if (/^(which|what) muscles am i (neglecting|missing|not training enough)$/i.test(t)) return { reply: neglected() };
  if (/^am i losing (fat|weight) at the right rate$/i.test(t) || /^how('s| is) my (weight|cut) (going|trending)$/i.test(t)) return { reply: weightRate() };
  if (/^what('s| is) (today'?s|my next|the next|my) workout( today)?$/i.test(t)) { const r = next(); return r ? { reply: r } : null; }
  if ((m = t.match(/^(?:what(?:'s| is) my (?:best|pr|max)(?: set)? (?:on|for)|what did i do last time on|last time on) (?:the |my )?(.+)$/i))) { const r = bestOn(m[1]); return r ? { reply: r } : null; }
  if ((m = t.match(/^no sets under (\d{1,2})( reps)?$/i)) && +m[1] >= 3 && +m[1] <= 15) return { tool: "set_directive", input: { kind: "rep_floor", mode: "apply", minReps: +m[1], scope: "all" }, reply: `Done. Rep ranges start at ${m[1]} or higher from now on.${dirPyramid() && +m[1] > 4 ? " Strength-day pyramids still go 8-6-4, because you asked for those. Say “turn off pyramids” if you want the floor there too." : ""}` };
  if ((m = t.match(/^prioriti[sz]e (?:my )?(.+)$/i))) { const mu = muscleFrom(m[1]); return mu ? { tool: "set_directive", input: { kind: "muscle_priority", mode: "apply", muscle: mu, level: "specialize" }, reply: `Done. ${cap(nice(mu))} get priority for extra sets from now on, within what you can recover from.` } : null; }
  if (/^(turn off|stop|no more) (the )?pyramids$/i.test(t)) return { tool: "set_directive", input: { kind: "technique", mode: "apply", block: ["pyramid"] }, reply: "Done. Strength days use straight heavy sets instead of pyramids." };
  if (/^(turn on|bring back|start) (the )?pyramids$/i.test(t)) return { tool: "set_directive", input: { kind: "technique", mode: "apply", allow: ["pyramid"] }, reply: "Done. Strength days pyramid again." };
  if (/^(start (a |my )?deload|deload (now|this week))$/i.test(t)) return { tool: "set_directive", input: { kind: "deload", mode: "propose" }, reply: "A deload is a week of about 10% lighter weights and half the sets. Apply it to start today." };
  return null;
}
