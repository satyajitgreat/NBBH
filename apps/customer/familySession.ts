import { call } from "./requests.ts";

export const ref = "nbbh:order";
export const familyKey = "nbbh:familyOrders";
export const basketKey = "nbbh:selection";

export function savedOrderId(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase() : null;
}

export function storedOrders(): string[] {
  try {
    const ids = JSON.parse(sessionStorage.getItem(familyKey) ?? "[]");
    if (Array.isArray(ids))
      return Array.from(new Set(ids.map(savedOrderId).filter((id): id is string => id !== null)));
  } catch {}
  return [];
}

// Apply only to access checks on an existing order. A rejected recovery
// secret is a different operation and must not clear another active order.
export function lostAccess(error: unknown, id: string) {
  const status = (error as { status?: number })?.status;
  if (status !== 401 && status !== 403) return;
  const expired = status === 401;
  const remaining = expired
    ? []
    : storedOrders().filter(
        (value) => value.toLowerCase() !== id.toLowerCase(),
      );
  try {
    if (
      expired ||
      sessionStorage.getItem(ref)?.toLowerCase() === id.toLowerCase()
    ) {
      sessionStorage.removeItem(ref);
      sessionStorage.removeItem(basketKey);
    }
    if (remaining.length)
      sessionStorage.setItem(familyKey, JSON.stringify(remaining));
    else sessionStorage.removeItem(familyKey);
  } catch {
    // Access can expire even in a browser that rejects storage.
  }
  return {
    expired,
    remaining,
    message: expired
      ? "Your family session ended. Reopen this page and use the order reference and restore secret."
      : "This order is no longer available here. Use its current restore secret to reopen it.",
  };
}

export function finishedOrder(state: string) {
  return ["CLOSED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(state);
}

// Completed receipts still need an ownership check after a tab resumes.
// They do not need a continuous stream of updates.
export function watchOrder(
  finished: boolean,
  check: () => Promise<void>,
  resume: () => void,
) {
  function pageshow(event: PageTransitionEvent) {
    if (event.persisted) resume();
  }
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  window.addEventListener("pageshow", pageshow);
  const timer = finished ? undefined : window.setInterval(check, 2000);
  return () => {
    if (timer !== undefined) window.clearInterval(timer);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
    window.removeEventListener("pageshow", pageshow);
  };
}

function clearAndLeave(keys: string[]) {
  // Only clear the family’s records. Keep language and unrelated preferences.
  for (const key of keys) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // The browser may disallow storage. Still leave the private screen.
    }
  }
  location.replace("/");
}

// Starting a new order keeps the authenticated family switcher intact.
export function startFreshOrder() {
  clearAndLeave([ref, basketKey]);
}

export function leaveFamily() {
  clearAndLeave([ref, familyKey, basketKey]);
}

export async function signOutFamily(channel: BroadcastChannel | null) {
  try {
    await call("guestLogout");
  } catch (error: any) {
    if (error.status !== 401) throw error;
  }
  try {
    channel?.postMessage("signed-out");
  } finally {
    leaveFamily();
  }
}

export async function restoreOrder(body: { id: string; secret: string }) {
  try {
    const order = await call("restoreToFamily", { body });
    return { order, newSession: false };
  } catch (error: any) {
    if (error.status !== 401) throw error;
    const result = await call("recover", { body });
    // A new family session must not inherit the last family's switcher.
    try {
      sessionStorage.removeItem(familyKey);
    } catch {
      // The caller still needs the rotated secret and order ID.
    }
    return { order: result, newSession: true };
  }
}
