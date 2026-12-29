// Bound the public session queue before it enters the shared DB pool.
// Timed-out waiters never receive a permit. Existing customers and staff
// use the pool directly, including during a school opening surge.
export function admission(
  limit: number,
  maximumWaiting: number,
  timeoutMs: number,
) {
  let active = 0;
  const waiting = new Set<() => void>();
  function busy() {
    return Object.assign(Error("SERVICE_BUSY"), {
      status: 503,
      code: "SERVICE_BUSY",
    });
  }
  return async function enter(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (active < limit) active++;
    else {
      if (waiting.size >= maximumWaiting) throw busy();
      await new Promise<void>((resolve, reject) => {
        const grant = () => {
          cleanup();
          resolve();
        };
        const cancel = () => {
          if (!waiting.delete(grant)) return;
          cleanup();
          reject(signal?.aborted ? signal.reason : busy());
        };
        const timer = setTimeout(cancel, timeoutMs);
        function cleanup() {
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancel);
        }
        waiting.add(grant);
        signal?.addEventListener("abort", cancel, { once: true });
      });
    }
    let returned = false;
    return () => {
      if (returned) return;
      returned = true;
      const next = waiting.values().next().value;
      if (next) {
        waiting.delete(next);
        next();
      } else active--;
    };
  };
}
