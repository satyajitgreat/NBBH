import {
  call as request,
  type Operation,
  type Options,
} from "../../packages/api-client";

// Bound stalled reads and writes on mobile connections. A cancelled HTTP request
// can still commit, so the caller must check the order before another change.
export async function call(op: Operation, options: Options = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const deadline = setTimeout(cancel, 15000);
  if (options.signal?.aborted) cancel();
  else options.signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await request(op, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener("abort", cancel);
  }
}
