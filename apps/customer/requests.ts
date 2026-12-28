import { call } from "../../packages/api-client/browser.ts";

export { call };
export type PendingDraft = { school: string; key: string } | null;

// The key stays in this tab until the caller receives a draft. A lost
// response may already have created the order. Only a 401 allows bootstrap.
export async function requestDraft(
  pending: { current: PendingDraft },
  eventId: string,
  knownFamily = false,
) {
  if (pending.current?.school !== eventId) {
    pending.current = { school: eventId, key: crypto.randomUUID() };
  }
  const request = { key: pending.current.key, body: { eventId } };
  const result = await call("draft", request).catch(async (error) => {
    if (knownFamily || error?.status !== 401) throw error;
    await call("guestSession");
    return call("draft", request);
  });
  pending.current = null;
  return result;
}
