// Synthetic provider/courier events only. No credentials, addresses or live order IDs.
export type Step =
  | "NEW"
  | "PENDING"
  | "DECLINED"
  | "PAID"
  | "PACKED"
  | "ON_ROUTE"
  | "FAILED"
  | "RETURNING"
  | "DELIVERED"
  | "REFUND_DUE"
  | "REFUNDED";
const transitions: Record<Step, Record<string, Step>> = {
  NEW: { start: "PENDING" },
  PENDING: { capture: "PAID", decline: "DECLINED" },
  DECLINED: { retry: "PENDING" },
  PAID: { pack: "PACKED", cancel: "REFUND_DUE" },
  PACKED: { dispatch: "ON_ROUTE", cancel: "REFUND_DUE" },
  ON_ROUTE: { deliver: "DELIVERED", fail: "FAILED" },
  FAILED: { redispatch: "ON_ROUTE", return: "RETURNING" },
  RETURNING: { inspect: "REFUND_DUE" },
  DELIVERED: {},
  REFUND_DUE: { refund: "REFUNDED" },
  REFUNDED: {},
};
export type SimEvent = {
  id: string;
  action: string;
  attempt: number;
  amountPaise?: number;
};
export type Scenario = {
  step: Step;
  due: number;
  attempt: number;
  charged: number;
  refunded: number;
  history: SimEvent[];
};
export function startScenario(
  setPaise: number,
  freightPaise: number,
): Scenario {
  if (
    !Number.isSafeInteger(setPaise) ||
    !Number.isSafeInteger(freightPaise) ||
    setPaise <= 0 ||
    freightPaise < 0 ||
    !Number.isSafeInteger(setPaise + freightPaise)
  )
    throw Error("Invalid test amount");
  return {
    step: "NEW",
    due: setPaise + freightPaise,
    attempt: 0,
    charged: 0,
    refunded: 0,
    history: [],
  };
}
export const choices = (s: Scenario) => Object.keys(transitions[s.step]);
export function simulate(s: Scenario, e: SimEvent): Scenario {
  const previous = s.history.find((row) => row.id === e.id);
  if (previous) {
    if (
      previous.action === e.action &&
      previous.attempt === e.attempt &&
      previous.amountPaise === e.amountPaise
    )
      return s;
    throw Error("Conflicting event reference");
  }
  if (!e.id || !choices(s).includes(e.action) || e.attempt !== s.attempt)
    throw Error("Unexpected event");
  const capture = e.action === "capture",
    refund = e.action === "refund";
  if ((capture || refund) && e.amountPaise !== s.due)
    throw Error("Incorrect test amount");
  return {
    ...s,
    step: transitions[s.step][e.action],
    attempt: s.attempt + Number(e.action === "start" || e.action === "retry"),
    charged: capture ? s.due : s.charged,
    refunded: refund ? s.due : s.refunded,
    history: [...s.history, { ...e }],
  };
}
