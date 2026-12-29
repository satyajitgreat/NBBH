// Match the API transport contract even for a simulated error or a replay.
export function mockApiReply(route, payload) {
  const requestId = route.request().headers()["x-request-id"];
  if (!requestId) throw Error("Expected an API request ID");
  return { ...payload, requestId };
}
