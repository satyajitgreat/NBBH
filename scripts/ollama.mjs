// Read-only navigation hints. Never execute a model response or forward ERP rows.
const intents = {
  CASHIER: ["catalogue", "pickup"],
  WAREHOUSE: ["catalogue", "stock"],
  ADMIN: ["catalogue", "stock", "pickup", "reports"],
};
export function assistant(model, request = fetch, now = Date.now) {
  let busy = false, failures = 0, retry = 0;
  if (model && !/^[a-z0-9_.:-]{1,64}$/i.test(model)) throw Error("Invalid model");
  return {
    health: () => ({ enabled: !!model, busy, failures, open: retry > now() }),
    async suggest(role, phrase) {
      const allowed = Object.hasOwn(intents,role) && intents[role];
      if (!allowed) throw Error("Forbidden");
      const fallback = { intent: null, buttons: [...allowed] };
      if (!model || busy || retry > now() || typeof phrase !== "string" ||
          !/^[\p{L}\p{M} ]{1,80}$/u.test(phrase)) return fallback;
      busy = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        // Dedicated authenticated tunnel listener, fixed private address.
        const response = await request("http://10.90.0.2:11435/api/generate", {
          method:"POST", redirect:"error", signal:controller.signal,
          headers:{"Content-Type":"application/json"},
          body: JSON.stringify({ model, stream:false, prompt:phrase,
            system:"Choose a navigation label or unknown. Return a JSON string.",
            format:{type:"string",enum:[...allowed,"unknown"]},
            options:{temperature:0,num_predict:16,num_ctx:512} }),
        });
        if (!response.ok) throw Error();
        let raw = "";
        const decoder = new TextDecoder();
        for await (const chunk of response.body) {
          raw += decoder.decode(chunk,{stream:true});
          if (raw.length > 8192) throw Error();
        }
        const intent = JSON.parse(JSON.parse(raw).response);
        failures = retry = 0;
        return allowed.includes(intent) ? {intent, buttons:[...allowed]} : fallback;
      } catch {
        if (++failures >= 3) retry = now() + 60000;
        return fallback;
      } finally {
        clearTimeout(timer);
        busy = false;
      }
    }
  };
}
