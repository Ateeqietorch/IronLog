# Decisions log

## Strength and tempo days in tandem, no made-up RPE — 2026-12-23
Ateeq: tempo leg extensions were far too light (205 vs 260×8 on strength day), RPE 10s he never entered were in the sheet, and he wants weights, reps and sets in tandem across the two days.
- **RPE is only ever his.** The app used to save RPE 10 on last sets and on any set under the rep target. It now leaves RPE blank and writes how the set was done in a new column U, `SetType` (`max` / `short`). The planner still reads those. No backend change: the sheet widens itself.
- **Heavier than planned for fewer reps isn't a miss** (255×9 against 250×10). Old rows saved that way are read as unrated.
- **Weight and reps** (`engine/tandem.js`): when the same exercise is on both days and the other day (last 21 days, 12% tempo conversion) shows 2+ spare reps beyond the plan, today's weight goes up: at most ~10% isolation / ~5% compound on tempo days, half that on strength days, one machine step always allowed. Tempo reps restart low in the range. It never lowers a weight, and doesn't offer one he came up short on in the last 6 weeks.
- **Sets:** a muscle at least 1.5 sets short on the other kind of day in the last week gets up to one more; 2+ over gets one fewer. Flagged and sore muscles are left alone.
- **Limits:** weight links need the same exercise on both days. Lying and seated curls are different machines, so they share sets, not weights. Off in deloads, first weeks back and calibration.


## Review fixes — 2026-12-07
- **No made-up reps in reserve.** In rep-target mode a set where you hit the target is saved unrated. Before, it was saved at the planned reps-left, and the engine treated that as fact, which inflated strength estimates (~6% on bench) and made plans overshoot for 2–3 weeks, then fall back.
- **Progression follows the honest reading.** The rated max-reps last set (or a test set, or a set you fell short on) sets next time's reps at today's effort target, up by at most 1 a set a week (2 on sets of 12+). With effort ratings on, classic double progression stays.
- **Weight jumps need two signals:** set 1 at the top of the range and the reading showing a rep to spare there.
- **Deload sessions are never the starting point** for the next block; the stall count skips them and counts sessions since the last best.
- **Mid-workout changes are judged against today's plan:** within a rep nothing changes; 2–3 off moves the rest by a rep; further off, or a different weight, re-plans from the strength model.
- `tests/lifter-sim.test.js` runs a simulated lifter for 18 weeks on 7 exercises; it fails on the old engine (overshoot past failure, back-to-back jumps).
- **Sets:** isolation capped at 4 per exercise; a muscle's compound keeps at least a third of its sets when the day has one; make-up sets are 1 a day when another session is coming; days left with only isolation work for quads/chest/back are flagged; add-ons go last; at most 2 block test sets a session (rest in weeks 1–2).
- **Coach program edits:** `edit_program` changes any day at any time (it used to be limited to today's open workout). The program syncs to the sheet's `Program` tab; newer copy wins at start-up.
- **Offline:** icons (62-icon Tabler subset, `scripts/build-icons.py`) and fonts ship in `assets/`.
- **Plan tab** splits into Plan / Progress / Program. Progress shows weekly direct sets, with a toggle for the 7-day count that includes secondary muscles.

## Macros tab — 2026-11-07 (NUTRITION.md)
Ateeq: wants recommended daily macros that adjust to a weight loss or gain goal.
- **Adaptive, MacroFactor-style**: formula start, then weekly check-ins from intake and the weight trend. Food logging is optional (calories + protein only, no food database): with no logs the check-in assumes targets were eaten and trusts the result less (30% vs 50% step).
- **Guardrails**: ≤250 kcal change per check-in, floor at resting burn, cut rates capped at 1%/wk. Coach prompt avoids numbers if restriction/bingeing comes up.
- **Weigh-ins reuse the Bodyweight sheet** via the existing GET actions (no backend change needed for weights); everything else is local-first with a Nutrition table backup.
- **Coach** reads nutrition and changes goals through the same engine (set_nutrition with Undo; never sets calories directly), and can log weight/food said in words.

## Coach brain (engine v4) — 2026-11-06 (COACH-BRAIN.md)
Ateeq: not getting more jacked; the coach is disconnected from the weight/rep calculator; weight and reps going up on a schedule is one-dimensional.
- **One planner for the whole session** (`engine/brain.js`): block week and effort, sets per muscle, sets per exercise, an add-on for a lagging small muscle, a lever per exercise, a time fit, and exercise order. The Train screen, the Plan tab and the coach all read it.
- **Progression is anchored to what you did last time, not the calendar.** On his log, "same reps as last time" predicts the next session better (±1.4 reps) than the strength model with logged RIR (±2.3): self-rated RIR is too noisy to steer by. So add-reps/add-load/hold/back-off come from the previous session's actual sets; the strength model only converts between weights when the load changes and adjusts sets mid-session. The model's 1%/week prior stays (it predicts better with it), but it no longer drives prescriptions.
- **Top set = heaviest load** of the last session (he ramps up on curls and calves), not set 1.
- **Normal rotation still progresses.** With a 5-day split at ~3 sessions/week each day comes round every ~10 days, so "hold" only starts after 16 days away (17–28 hold, 29+ recalibrate). The v3 10-day rule would have frozen every lift.
- **Load steps:** at least one rung, at most ~5% (compounds) / ~10% (isolation) per session, landing nearest mid-range. A first version jumped overhead press 80 → 95.
- **Volume per muscle comes back** (RP-style feedback, landmarks as priors, weekly floors, ~11 fractional sets/session cap). Without feedback, sets grow only when performance is up and the muscle is still below the productive range; otherwise they hold, so skipping the taps never makes volume run away.
- **Allocation tolerates being over target** (trims only clear excess, isolation first, compounds lose at most one set from the program) after an early version cut his T-bar row from 4 to 2 sets to balance upper-back fractional volume.
- **Add-ons only for structural gaps:** a small muscle gets a 2–3 set add-on on another day only if the program can't reach its weekly minimum at his training frequency (side delts: one lateral-raise slot on a day that comes round ~1.2×/week). One per session; directive to turn off.
- **Deloads are offered, not forced**, when two muscles drop two sessions running or two exercises are flagged painful. Calendar deload after the build weeks stays automatic. Blocks are derived from session dates (14+ day break = new block with a re-entry week; shorter breaks pause).
- **Feedback UI:** soreness asked on the card before a muscle's first set; joints/pump/workload in a sheet right after an exercise's last set (it would never be seen on the done card, which you leave automatically). All optional.
- **The "Checked before you start" card is one line** with the full list a tap away, so the current exercise stays above the fold.
- **Directives replace hard-coded coach numbers** as the way to change progression. The coach can still give exact numbers when asked or for an exercise with no history (`seed` directive or set_numbers).
- **Coach tool loop runs in the app.** New backend action `coach_step` relays one Claude call (system must mention IronLog; max 2,500 tokens; ≤60 messages, ≤24 tools); tools run in the browser against the engine and return the recomputed plan. Requested changes apply with Undo (snapshot of directives, program, trials, rules, feedback, today's session; kept for the visit); the coach's own ideas are Apply / Not now cards. Old backend → basic mode with the engine snapshot in context.
- **Today-only changes survive a re-plan.** Directive or soreness changes before the first set rebuild the day and re-apply today's switches/adds (matched by exercise id).
- **Storage:** feedback and directives live in localStorage first and back up to new `Feedback` / `Directives` sheet tabs once the backend is redeployed (older backends reject the table; ignored).
- **Plan tab replaces Progress:** block, schedule, sets per muscle vs minimum and target, coaching rules, strength list (10 most recent, show all).

## Generator rework — 2026-10-18 (IRONLOG_GENERATOR_SPEC.md)
- **Next session is picked by recovery, not list order.** Each day is scored on whether its main muscles (≥3 fractional sets) are past their recovery window, how far they are under 10 weekly sets, and how long since the day was done. A day whose main muscles are still recovering is blocked; if every day is blocked, the freshest one is used and the app says so. Rows only carry a date, so windows are whole days: large muscles 2 days (3 after 5+ hard sets), small 1 (2), lower back 2 (3). A program day with `allowBackToBack: true` skips the block.
- **Every session is validated before it's shown**, in priority order: avoid list → heavy lower-back work → duplicates and near-identical exercises (same pattern, same prime movers, same stretch profile) → max 2 exercises and 6 sets per pattern → max 10 fractional sets per muscle per session (trims isolation work, so curls shrink when rows and pulldowns already hit the biceps). Each change becomes a line in a "Checked before you start" card.
- **Lower-back flag allows one heavy spine lift per session, not zero.** The spec draft said zero; that would remove RDLs from leg day, which Ateeq never asked for. Unsupported rows, back squats and conventional deadlifts are on the avoid list instead, and no heavy spine lift is programmed while the lower back is still recovering.
- **Spinal load is derived** (lower-back contribution + free weight + pattern) unless a record sets `spinalLoad` explicitly, so no catalog re-tagging was needed.
- **Rules live in a `Constraints` sheet tab** (key/value like the other v3 tables) and on the phone. Defaults ship with the app; deleting one leaves a tombstone so it doesn't come back. The coach has `add_rule` / `remove_rule` tools and is told not to say "noted" without calling one. Rules are viewable and removable from the list icon on the Coach tab. Coach proposals and swap suggestions can't pick an avoided exercise.
- **End-of-workout assessment** against the stated goal (balanced hypertrophy): strength vs last time and vs ~a month ago (like-for-like estimated 1RM; assisted and bodyweight-plus lifts excluded), rolling 7-day sets for the muscles trained and any major muscle under 5 sets once there's a week of history, and effort (sets within 1 RIR of plan; planned-easy sets don't count against you). Verdict: Closer / Holding steady / Not closer today / Baseline set. The coach also sees the latest one.
Choices made where the specs were ambiguous. Newest first.

## Phase 3 follow-up + coach — 2026-10-15
- **Tighter Train screen.** Smaller hero numbers (62px), two-line reason (tap for the full why), shorter rows, and padding for the iPhone status bar, so the whole current exercise and its button fit without scrolling.
- **Going back.** ‹ › arrows on the exercise card move between exercises; done exercises in Up next are tappable; any logged set can be tapped to fix it; every logged set shows an Undo toast for 5 seconds.
- **Coach moved up from Phase 9 at Ateeq's request, built on Apps Script instead of a Cloudflare Worker** (no new accounts; reuses the Anthropic key already in Script Properties). No streaming; a reply takes a few seconds.
- **Coach tools:** `propose_changes` (switch, skip, set count, reorder, change day — today only, shown as a card with Apply / Not now), `remember` and `forget` (CoachMemory tab). It never sets loads or reps; applied changes go through the engine. Switching an exercise that already has logged sets is refused.
- **Context sent per message:** today's plan and logged sets, last 6 sessions, strength estimates, program, settings, prediction accuracy, and the curated catalog (id, name, pattern, muscles, equipment) so switches use real ids.
- **Model:** `claude-sonnet-5-5`, falling back to the backend's existing model id if that's unavailable.
- **Rest dock shows only on Train** (it was covering the coach's message box).

## Phase 3 — 2026-10-15
- **v3 is the main page; classic v2 lives at `v2.html`.** Settings and the Coach tab link to it. Both read the same sheet and the same program, so you can go back and forth.
- **Your program carries over.** v3 reads the program v2 kept in this browser (all your days, sets, rep ranges). On a fresh device it falls back to the PPL+UL template. Phase 6 moves the program into the sheet.
- **Exercises with no history start from your old program weight** as a calibration set (one extra rep in reserve), and the rest of the sets recompute from what you do. Exercises with neither go manual for set 1, then get coached.
- **Week-1 RIR schedule now; volume model in Phase 6.** A training block starts the first time you log a set in v3 (3 → 2 → 2 → 1 → 1 reps in reserve, then a deload week). Set counts come from your program until Phase 6.
- **Saving:** every set is kept on the phone as you go; *Finish* writes the session to the sheet in the same format v2 used (columns A–J unchanged) plus planned-vs-actual columns K–P. If the sheet can't be reached, it's kept as pending and retried when the app opens or comes back online.
- **"4+" chip** stands for any plan of 4 or more reps in reserve (deload, first session back) and keeps the planned number.
- **Switch button is hidden until Phase 4** rather than shown as a dead control.
- **Silver brightened to #DFE2E6** so primary text clears 12:1 on cards (contrast is a test now).
- **Fonts and icons load from Google Fonts / jsDelivr** and are cached by the browser; with no connection on a fresh install the app falls back to system fonts.

## Phase 2 — 2026-10-15
- **Models are rebuilt from your log, not stored separately.** The workout log is the source of truth; replaying ~800 sets takes milliseconds, so every model is derived on load. Nothing can drift out of sync. (The ExerciseModels tab stays available for later caching.)
- **Expected progress.** Before each session the estimate is nudged up ~1% per week (none after 10+ days off or in a deload), then corrected by what you actually do. Without it, doing exactly what was prescribed would never move the numbers. Spec scenario 1 is tested as "four on-plan weeks move the prescription forward" rather than "one session adds a rep", because a 1% gain is often less than one rep.
- **Readiness inside a session.** The in-session copy of the model gets extra day-to-day uncertainty (3%), so one set that runs hot or cold changes the remaining sets by about a rep, without rewriting the long-term model.
- **Mid-session load changes only when needed.** Remaining sets keep the planned load and only their reps change, unless the new reps would fall outside the rep range by more than 2 below / 3 above.
- **One-rung-down limit is off after a gap.** It exists to stop one bad day from tanking the next session; after 10+ days away the extra reps in reserve already lighten the load.
- **Outlier handling.** Sets of 0 lb or 0 reps are ignored. Any single set can move the estimate at most 2.5 standard deviations (typos like "6" for 60). Unrated sets that look weaker than expected count a quarter as much (probably not taken near failure).
- **Settings tuned on your history** (`scripts/replay.js`, grid search): week-to-week noise 4%, expected gain 1%/week, unrated sets assumed ~0.5 reps from failure, extra uncertainty for the first 4 exposures to an exercise. Larger noise than the spec's 1% fits a log with machine swaps, missing RPE, and long breaks.
- **Accuracy today:** ±2.4 reps after three sessions on an exercise, against a target of ±1.5. "Same reps as last time" scores ±1.3 when you repeat a load, so the engine isn't there yet. 70% of logged sets have no RPE, which is the biggest source of error; once every set carries a reps-in-reserve tap (Phase 3) and the RIR-bias learner runs (Phase 6), this should drop. The health panel (Phase 7) will track it.
- **UI wiring moved to Phase 3.** Showing v3 numbers and saving planned-vs-actual per set happens in the new Train screen instead of being bolted onto the v2 screen that Phase 3 replaces.

## Phase 1 follow-up — 2026-10-15
- **Backend lockdown removed at Ateeq's request.** Actions stay open as in v2 (only program backup checks the key). The v3 tables (`doPost`) are also open. Deploying the backend is now a plain paste-and-redeploy with no key reset. Revisit if the app is ever shared.

## Phase 1 — 2026-10-15
- **A typed name never auto-matches by similarity.** Resolution is exact id → exact name/alias (after normalization) → suggestions. The spec's "similarity ≥ 0.9" step is a *strong suggestion* the UI can preselect, not a silent match — a wrong silent match corrupts a strength model, a confirmation tap costs a second.
- **Normalization handles the variants in your log** (DB/dumbbell, tricep/triceps, pressdown/pushdown, plurals, word order), so "Leg Curl (Lying)" and "Lying Leg Curl" are the same exercise without any fuzzy matching.
- **Added a `shrug` pattern** to the vocabulary (traps-only movements had nowhere to go).
- **Seed precedence:** your own sheet entries → curated (83 exercises, hand-classified) → free-exercise-db (418 strength exercises after filtering, confidence 0.6). free-exercise-db's single "shoulders" muscle is split into front/side/rear delts by movement pattern; "abductors" credit glutes; neck, wrist, cardio, stretching, plyometric, Olympic and strongman entries are excluded. It's loaded lazily so it doesn't slow app start.
- **Ambiguous history names are not aliased.** "Machine incline press" (you told the old app it's plate-loaded, per side), "Leg curl", "Overhead tricep extension", and four others go to review instead of guessing.
- **v3 sheet tables are key/value (`Key | UpdatedAt | JSON`)** rather than one column per field. The engine owns the record shape; adding a field never means re-ordering spreadsheet columns. One `table_list` / `table_upsert` / `table_delete` trio serves Exercises, ExerciseModels, GymProfiles, Trials and Review.
- **Every backend action now requires the device key**, including the old GET actions. The existing bootstrap-on-first-use key (`PROGRAM_AUTH_TOKEN`) is reused so the program backup keeps working; DEPLOY-BACKEND.md says to reset it at deploy time so your phone becomes the trusted device. Devices without the key get a one-time prompt instead of failing silently, and the Library tab can copy or enter a key.
- **Backend is tested in Node** with fake Apps Script services (`tests/helpers/fakeAppsScript.js`) since it can't be deployed from here.
- **Your workout log is not committed.** The public repo holds the mapping script; the log export stayed outside the repo.

## Phase 0 — 2026-10-15
- **Classic app.js stays a classic script until Phase 3.** The prompt says "load the frontend as ES modules". `app.js` is 3,300 lines of top-level `let`s and DOM wiring written for sloppy-mode globals; switching it to `type="module"` (strict mode, module scope) risks silent runtime breakage in the gym for no user-visible gain, and Phase 3 rewrites the UI anyway. Instead, a new module entry `ui/main.js` loads the v3 engine and exposes it as `window.IronLogV3`, so v2 code can call v3 behind the engine toggle. All new code is ES modules.
- **Regression tests read v2 functions straight out of `app.js`** (`tests/helpers/loadV2.js`) instead of refactoring v2 to be importable. They pin current behavior and will be deleted with v2 in Phase 8.
- **Engine purity is enforced by a test** (`tests/engine-smoke.test.js`) that fails if any `engine/*.js` file references the DOM, network, storage, or the clock.
- **Service worker cache bumped to `ironlog-shell-v2`** and the new module files added to the shell list, so offline use keeps working.
- **Docs committed on `v3`, not `main`.** START-HERE says to commit them to `main`; keeping everything on the branch means `main` (and the live GitHub Pages app) is untouched until v3 is ready to merge.

## In-session fix — 2026-10-24
- **A set within 1 rep of failure caps today's strength estimate.** Before, a 75×5 at 0 RIR on a lift planned at 85×10 only moved the estimate halfway (and was outlier-gated), so the next set went *up*. Near-failure sets are the most accurate data there is, so they now set a ceiling for the rest of the session. The long-term model update is unchanged.
- **No one-rung-down floor inside a session.** That floor protects against one bad day dragging next week's numbers; mid-session it stopped the load dropping below 80 after failing at 75.
- **Remaining sets are judged against the load you actually used**, not this morning's planned load, and the note above the sets is rewritten when they change (it used to keep the stale morning text).

## Coach gets real authority — 2026-10-24
Supersedes the 2026-10-15 "coach never sets loads or reps, today only" decision. Ateeq asked for incline machine curl; the coach could only choose from the catalog, so it swapped in machine preacher curl and told him to pick his own weight.
- **The coach does what's asked, literally.** If the named exercise isn't in the catalog, it creates it (`newExercise` → `exerciseFromSpec`, saved to the lifter's own catalog and the Exercises tab). It's told never to substitute a lookalike.
- **The coach can set exact numbers** (`set_numbers`, or `numbers` on a switch), estimating from related lifts when there's no history. If there's no model yet, set 1 seeds one. Sets done as planned keep the coach's numbers; a set that goes differently hands the rest back to the engine.
- **Long-term changes:** switch, set count and rep range take `scope: today | trial | permanent`; trial and permanent update the program the same way the Switch sheet does.
- **Proposal cards pin exercise names when they arrive**, so an applied card no longer reads "Swap X for X".

## Notes and coach adds — 2026-10-26
Ateeq stopped single-leg press after two sets (left adductor) and the log just looked unfinished.
- **Notes live in the sheet.** Exercise notes go in the existing Notes column (G) on every set of that exercise; the workout note goes in a new column Q on every row. No backend change: `replace_session` already pads extra columns.
- **Ending an exercise early is a first-class action.** "End exercise here" (or "Skip exercise") takes a reason, marks it done with the sets logged, and writes "Stopped after 2 of 3 sets: <reason>". "Finish early" asks why and marks what's left as stopped. Resume undoes it.
- **Past workouts can get notes** from History; the session is re-saved with every other column intact.
- **The engine's own `note` (e.g. "No history yet…") is kept separate** from the lifter's (`userNote`) so it never lands in the log.
- **Coach `add_exercise`:** adds without swapping, today or permanent (inserted into the program day at the matching spot; later slots and their trials shift down one). A today-only add has `slotIndex -1`, so a later "permanent" change to it can't rewrite another slot.
- **The coach sees notes** (today's and the last 4 workouts') and is told a pain note means adjust, not repeat.

## Effort buttons and over-performance — 2026-10-26
- **Three effort buttons (Failed / 1–2 left / 3+ left) instead of 0–4+.** Ateeq's ratings drift ±2 for identical sets; the 1-vs-2 call is the noisy part. A bucket takes the plan's exact RIR when the plan falls inside it, so "done as planned" is still exact. Chosen over "rate only the last set" because in-session adjustment needs a reading on every set.
- **A set you did is a floor on today's strength.** Planned 50×10, did 75×12 used to give 55×11 next (the half-step cap and outlier gate treated it as noise). Now today's estimate is raised to at least what that set proves, counting at most 1 rep in reserve; the next sets became 75×10, 75×9. The near-failure ceiling still wins when both apply. The long-term model update is unchanged.
- **Load is re-picked as soon as the next set would leave the rep range by more than 1** (was 2 below / 3 above), so a big miss moves the weight on the next set.

## 2026-11-07 — Meal estimates and grocery list
- Meal estimates go through the existing `coach_step` relay rather than a new backend action, so no redeploy is needed for them. The model must answer through a `meal_estimate` tool, so the app always gets structured numbers; a text-only reply is shown as the error (usually a clarifying question).
- Meals are stored inside the day's intake record and change its totals additively; the totals stay the single source the check-in reads.
- The grocery plan is a fixed staple template scaled to targets, not a meal planner: simple to shop for, easy to swap within a group.

## Strength days and Tempo days — 2026-12-07
Ateeq wanted one heavy day and one tempo day per muscle each week inside his PPL ×2, not a whole block of one type.
- **The mode comes from the day's name.** A day called "… — Strength" (or "Heavy") is a Strength day; "… — Tempo" is a Tempo day (`dayModeOf`). No new storage, sheet column or backend change: the name already travels with the program, the log rows and every device. Days without either word behave as before.
- **Day modes sit beside block types, not in them** (`DAY_MODES` in engine/programs.js; not in the Plan-tab picker). The block still sets the week's effort, volume and deloads; the day mode sets rep ranges, tempo, rest and how progress is taken.
- **Strength day:** compounds 5–8, isolation 8–12, standard tempo, 3 min / 2 min rest, `load-first` aim (low in the range so the weight moves up often). Its sets share the normal context, so the existing history carries straight on.
- **Tempo day:** compounds 8–12, isolation 10–15, the tempo-block tempo, 2 min / 90 s rest, `reps-first` aim (reps climb at a weight; weight only at the top). Its sets are the tempo context, worked out per session from the day it was logged under (`dayContexts`), so tempo sets are never compared with heavy ones. The first tempo session converts from normal sets (×0.88), snapped down to a loadable weight, with a test set.
- **The lifter's rep-range directives still win** (his 8–12 isolation cap and the 12–20 hip-abduction rehab range apply on both days).
- **New program, installed once per device** (`data/seed-program.js`, id `ppl-strength-tempo-1`): Push/Pull/Legs A = Strength, Push/Pull/Legs B = Tempo, built from the exercises he already does, different variations on A and B days where it helps, no single-leg work (left adductor) and no barbell hinges (lower back). The program it replaces is kept; Plan → Program → "Restore my previous program" puts it back.

## Dec 21 2026: full review, fixes shipped

- **Sets inside a workout** (`engine/adjust.js`): judged only against today's plan. The strength model no longer re-plans mid-workout (it turned 42.5×8 on a 40×8 plan into "85×11"). Beating a set never lowers a later one; a one-rep miss drops a pyramid one step, or nothing when the next weight is a >4% jump.
- **Deload**: about 10% lighter, worked out from strength with 4+ reps left. Unrated "hit the target" sets used to make the deload repeat last time's opening sets. Deload sessions are never the anchor for pyramids or the floor.
- **Tempo days** (`engine/reps.js`): straight sets at one weight, more total reps than last tempo day, weight up when every set reaches the top. The easy first week of a block isn't the anchor for week 2.
- **Pyramids**: the max-reps back-off set counts (2+ over adds up to 3%, 2+ under holds). At the top of the stack the top set adds a rep each time.
- **Leg volume**: targets are capped at what the program can hold; a muscle's only exercise can reach 5 sets; a flagged joint replaces the "add a leg press" note. An exercise whose own muscle is flagged stays light (3 left).
- **App**: like-for-like "last time" and end-of-workout comparison, log button near the top, scroll to top on a new exercise, max-reps entry starts blank, History → Edit sets, Program → Edit (no AI), lift goals, real rest times (columns R–T).
- **Program backup**: falls back to the Nutrition table (key `program`) when the deployed backend has no Program tab. No redeploy needed.
- Revert point: branch `pre-review-2026-12-21`.

## Dec 21 2026: UI pass, rest of the review, iPhone app

- **Macros**: one card with calories left and three bars, two buttons (Add food, Weigh in). Every way to add food is in one sheet. Today and days logged under 70% of resting burn no longer count as full days, so a half-logged day can't cut calories. A notice shows after 7 days without a weigh-in.
- **History**: six-week calendar, one row per workout, tap to open. **Exercise page** (strength over time, best sets, sessions) from History, Program and the workout. **Workout overview** from the progress strip.
- **Coach**: common questions are answered by the engine with no AI (`ui/coach-local.js`), always with "Ask the AI instead". The context block is cached, so a multi-step answer doesn't pay for it each time. Backend caps AI calls at 200 a day (needs a paste and redeploy to take effect).
- **iPhone app** (`ios/`, see its README): a thin shell around the same files, unsigned .ipa from GitHub. No separate codebase.
- **Every deploy**: bump `CACHE_NAME`, run `npm run manifest`. **A revert also needs a higher version**, or the iPhone app keeps what it has.
- Revert point: branch `pre-ios-2026-12-21`.
