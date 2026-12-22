// The iPhone app (ios/) shows this same web app and offers a few things a web
// page can't do: rest alerts with the phone locked, real vibration, and a
// screen that stays on. In a browser every call here is a no-op.
const handler = () => globalThis.window?.webkit?.messageHandlers?.ironlog ?? null;
export const isNative = () => !!handler();
export const nativeInfo = () => globalThis.window?.__IRONLOG_NATIVE__ ?? {};
export async function nativeCall(type, data = {}) {
  const h = handler();
  if (!h) return null;
  try { return await h.postMessage({ type, ...data }); } catch { return null; }
}
