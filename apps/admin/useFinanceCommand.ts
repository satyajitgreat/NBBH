import { useRef } from "react";
import type { Options } from "../../packages/api-client";
import { call } from "../../packages/api-client/browser";

type Command = "freezeStatement" | "verifyStatement" |
  "offerCash" | "signCash" | "recountCash" | "depositCash" | "reviewDeposit" |
  "requestPayout" | "reviewPayout" | "finishPayout" | "investigateShift" | "signShift" |
  "correctDeposit" | "decideDepositCorrection" | "importSupplierStatement" | "reviewBankDebit" |
  "addCostBill" | "reviewCostBill" | "proposeCostPlan" | "reviewCostPlan" |
  "proposeBatch" | "reviewBatch" | "importBankStatement" |
  "reviewBankRow" | "proposeReturnPolicy" | "reviewReturnPolicy" |
  "requestPeriodClose" | "proposeCommission" | "correctExpense" | "reviewAccounting" |
  "splitBankMatch" | "matchSettlement" | "correctBankMap" | "undoBankMatch" | "reviewBankChange" |
  "reviewLegacyCost" | "reviewBankMap" | "reviewPublisherTerm" | "mapBankEntries" |
  "proposePublisherTerm" | "allocateLegacyCost" | "reviewCommissionPayment" |
  "finishCommissionPayment" | "requestCommissionPayment" | "changeCommission" | "decideCommissionChange" |
  "customerReceipt" | "customerCreditNote" | "applyCustomerBalance" | "reviewSettlement" |
  "receiveCustomerReturn" | "requestDisbursement" | "requestSettlementReversal" |
  "reviewCustomerAction" | "finishCustomerRefund";

// Keep retry state in memory for this mounted form. Include version and
// evidence so an edited decision cannot replay a different command.
export function useFinanceCommand() {
  const pending = useRef(new Map<string, string>());
  return async (operation: Command, options: Pick<Options, "id" | "body" | "version">) => {
    // Two different drafts can both lose their acknowledgements. Returning
    // to either draft must reuse its key, even after editing the same record.
    const intent = JSON.stringify([operation, options.id, options.version, options.body]);
    const prior = pending.current.get(intent);
    const key = prior ?? crypto.randomUUID();
    pending.current.set(intent, key);
    try {
      const result = await call(operation, { ...options, key });
      if (pending.current.get(intent) === key) pending.current.delete(intent);
      return result;
    } catch (error: any) {
      // Release a rejected first request. A rejection on retry can precede
      // the lookup of a previous commit, for example during verification.
      if (!prior && error?.status >= 400 && error.status < 500 &&
          ![408, 429].includes(error.status) && pending.current.get(intent) === key)
        pending.current.delete(intent);
      throw error;
    }
  };
}
