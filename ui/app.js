// IronLog v3 entry point.
import { state, boot, subscribe, retryPending, flushSaves } from "./store.js";
import { renderTrain } from "./train.js";
import { renderHistory, renderProgress } from "./tabs.js";
import { renderCoach } from "./coach.js";
import { renderNutrition } from "./nutrition.js";
import { setHaptics, toast } from "./dom.js";
import { isNative, nativeCall } from "./native.js";

const view = document.getElementById("view");
let tab = "train";
const renderers = { train: renderTrain, history: renderHistory, progress: renderProgress, macros: renderNutrition, coach: renderCoach };

function render() {
  document.body.dataset.tab = tab; // the rest dock only shows on Train
  if (!state.index) return;
  setHaptics(state.settings.haptics);
  renderers[tab](view);
  // A change that hasn't reached the sheet yet is only on this phone.
  if (state.sheetSync === "failing") {
    const b = document.createElement("button");
    b.className = "secondary";
    b.style.cssText = "display:block;width:calc(100% - 24px);margin:8px 12px;height:auto;padding:8px;font-size:13px;text-align:left";
    b.textContent = `Changes saved on this phone only. The sheet save failed (${state.sheetError ?? "no connection"}). Tap to retry.`;
    b.addEventListener("click", () => flushSaves().then((ok) => toast(ok ? "Saved to your sheet" : "Still can't reach your sheet")));
    view.prepend(b);
  }
}

document.querySelectorAll(".nav button").forEach((b) => b.addEventListener("click", () => {
  tab = b.dataset.tab;
  document.querySelectorAll(".nav button").forEach((x) => x.removeAttribute("aria-current"));
  b.setAttribute("aria-current", "page");
  window.scrollTo({ top: 0 });
  render();
}));

subscribe(render);

// Keep the screen on during a workout (DESIGN-SPEC.md §6).
let wakeLock = null, awake = null;
async function keepAwake() {
  if (isNative()) {
    const on = !!(state.session && !state.session.saved);
    if (on !== awake) { awake = on; nativeCall("awake", { on }); }
    return;
  }
  try { if ("wakeLock" in navigator && document.visibilityState === "visible") wakeLock = await navigator.wakeLock.request("screen"); } catch { /* not allowed */ }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.session && !state.session.saved) keepAwake(); });
if (isNative()) subscribe(() => keepAwake());
window.addEventListener("online", () => { retryPending(); flushSaves().catch(() => {}); });

if ("serviceWorker" in navigator && !isNative() && !window.__IRONLOG_FIXTURE__) navigator.serviceWorker.register("sw.js").catch(() => {});

boot({ fixture: window.__IRONLOG_FIXTURE__ ?? null })
  .then(() => { keepAwake(); nativeCall("ready"); })
  .catch((err) => {
    console.error(err);
    view.innerHTML = `<div class="empty">IronLog couldn't start: ${String(err.message || err)}.<br><br><a class="secondary" style="text-decoration:none" href="v2.html">Open classic IronLog</a></div>`;
  });

window.addEventListener("error", (e) => toast("Something went wrong: " + (e.message || "unknown error")));
