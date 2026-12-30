// Match the API transport contract even for a simulated error or a replay.
export function mockApiReply(route, payload) {
  const requestId = route.request().headers()["x-request-id"];
  if (!requestId) throw Error("Expected an API request ID");
  if (typeof payload?.code === "string")
    return { message: payload.code, retryable: false, ...payload, requestId };
  return { ...payload, requestId };
}
