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
  const pending = useRef(new Map<string, { intent: string; key: string }>());
  return async (operation: Command, options: Pick<Options, "id" | "body" | "version">) => {
    const scope = operation + "/" + (options.id ?? "");
    const intent = JSON.stringify(options);
    const prior = pending.current.get(scope);
    const attempt = prior?.intent === intent ? prior : { intent, key: crypto.randomUUID() };
    pending.current.set(scope, attempt);
    const result = await call(operation, { ...options, key: attempt.key });
    if (pending.current.get(scope) === attempt) pending.current.delete(scope);
    return result;
  };
}
