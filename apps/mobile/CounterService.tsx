import {
  exchangeCash,
  exchangeDraftKey,
  currentExchangeDrafts,
  exchangeDeadline,
  timeLeft,
  validExchangeAmounts,
  type ExchangeDeadline,
} from "../../packages/exchange-cash";
import React, { useEffect, useRef, useState } from "react";
import { Alert, AppState, Button, Text, TextInput, View } from "react-native";
import type { Operation, Options } from "../../packages/api-client";
import { Scan } from "./Scan";
import {
  type CounterAction,
  documentId,
  checkReturnItems,
  returnableCopies,
  validReturnInput,
} from "../../packages/counter-return";
import {
  currentSign,
  signResult,
  validSignAddress,
  type SignStatus,
} from "../../packages/payee-check";
function remaining(x: ExchangeDeadline) {
  return timeLeft(x, Date.now(), performance.now());
}
function confirmAction(title: string, message: string, accept = "Confirm") {
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: accept, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

export function CounterService({
  api,
  run,
  money,
  submitReturn,
}: {
  submitReturn: (action: CounterAction) => Promise<void>;
  api: (op: Operation, o?: Options) => Promise<any>;
  run: (fn: () => Promise<void>) => Promise<void>;
  money: (amount: number) => string;
}) {
  const [open, toggle] = useState(false),
    [payee, merchant] = useState<SignStatus>(),
    [signUnavailable, unavailable] = useState(false),
    uncertain = useRef<string | null>(null),
    [address, enter] = useState(""),
    [invoice, select] = useState(""),
    [receipt, proof] = useState(""),
    [sale, set] = useState<any>(),
    [product, pick] = useState(""),
    [units, qty] = useState("1"),
    [reason, note] = useState(""),
    [replacement, swap] = useState(""),
    [payments, history] = useState<any[]>([]),
    [records, references] = useState<Record<string, string>>({}),
    [lookup, find] = useState(""),
    [activeLookup, searched] = useState(""),
    [notes, enterCash] = useState<Record<string, string>>({}),
    [stale, requireRefresh] = useState(false),
    [exchanges, list] = useState<any[]>([]);
  async function signCheck(proposal?: string) {
    merchant(undefined);
    enter("");
    unavailable(false);
    try {
      if (!proposal) {
        merchant(currentSign(await api("payeeStatus"), uncertain.current));
        return;
      }
      uncertain.current = proposal;
      const result = await api("verifyPayee", {
        body: { proposal, address: address.trim() },
      });
      merchant(signResult(result, proposal));
      uncertain.current = null;
    } catch (error) {
      unavailable(true);
      throw error;
    }
  }
  const saleLookup = useRef(0);
  function reset() {
    saleLookup.current++;
    set(undefined);
    pick("");
    qty("1");
    note("");
    swap("");
  }
  function field(label: string, value: string, change: (v: string) => void) {
    return (
      <View>
        <Text>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          style={{ borderWidth: 1, padding: 10, borderRadius: 6 }}
          autoCapitalize="none"
          autoCorrect={false}
          value={value}
          onChangeText={change}
        />
      </View>
    );
  }
  function clearQueue() {
    history([]);
    list([]);
    searched("");
  }
  function expireQuotes() {
    list((current) =>
      current.map((x) =>
        x.expired || remaining(x) > 0 ? x : { ...x, expired: true },
      ),
    );
  }
  useEffect(() => {
    const openQuotes = exchanges.filter(
      (x) => !x.expired && !x.replacementInvoice && x.approved !== false,
    );
    if (!openQuotes.length) return;
    const delay = Math.min(2147483647, ...openQuotes.map(remaining));
    const timer = setTimeout(expireQuotes, Math.max(1, Math.ceil(delay)));
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") expireQuotes();
    });
    return () => {
      clearTimeout(timer);
      listener.remove();
    };
  }, [exchanges]);
  const refresh = async (code = "") => {
    clearQueue();
    try {
      const result = code
        ? await api("lookupReturn", { id: code })
        : await api("returnHistory");
      const matched = new Set(result.items.map((x: any) => x.id));
      const started = Date.now(),
        tick = performance.now();
      const latest = await api("myExchanges");
      const rows = latest.items
        .filter((x: any) => !code || matched.has(x.id))
        .map((x: any) => {
          const row = {
            ...x,
            ...exchangeDeadline(x.expires, latest.serverTime, started, tick),
          };
          return { ...row, expired: !(remaining(row) > 0) };
        });
      // Only expose controls after both reads. Recheck the selected return
      // when a lookup matches a previous exchange in an invoice chain.
      history(result.items);
      list(rows);
      enterCash((current) => currentExchangeDrafts(current, rows));
      searched(code);
      find(code);
      references({});
      requireRefresh(false);
    } catch (error) {
      requireRefresh(true);
      throw error;
    }
  };
  function checkTime(x: ExchangeDeadline) {
    if (!(remaining(x) > 0)) {
      expireQuotes();
      throw Error(
        "Exchange quote expired. Refresh before accepting cash or handing over books.",
      );
    }
  }
  const body = {
    invoiceId: invoice.trim().toLowerCase(),
    receiptId: receipt.trim().toLowerCase(),
  };
  const documentsReady =
    documentId(body.invoiceId) && documentId(body.receiptId);
  const available = returnableCopies(
    sale,
    sale?.items.find((x: any) => x.skuId === product),
  );
  const canSubmit =
    documentsReady && !(sale?.window?.late && sale.window.mode === "BLOCK") &&
    validReturnInput(units, available, reason, replacement);
  return (
    <View style={{ gap: 10 }}>
      <Button
        title={
          open ? "Hide counter service" : "Check UPI sign, return or exchange"
        }
        onPress={() => {
          toggle(!open);
          reset();
          select("");
          proof("");
          enter("");
          merchant(undefined);
          list([]);
          enterCash({});
          requireRefresh(false);
          history([]);
          references({});
          find("");
          searched("");
          if (!open) run(() => signCheck());
        }}
      />
      {open && (
        <>
          <Text>
            Online service only. Live UPI collection is disabled. Verify the
            sign at opening and staff changes.
          </Text>
          <Button
            title="Refresh sign status"
            onPress={() => run(() => signCheck())}
          />
          {signUnavailable && (
            <Text accessibilityRole="alert">
              Sign check unavailable. Keep the sign out of use. Refresh and
              check the physical address again.
            </Text>
          )}
          {payee && (
            <Text>
              {payee.label} ·{" "}
              {address && payee.status === "VERIFIED"
                ? "CHECK_REQUIRED"
                : payee.status}
            </Text>
          )}
          {payee?.status === "BLOCKED" ? (
            <Text>
              Remove sign and notify an administrator. Recheck after
              investigation.
            </Text>
          ) : (
            payee?.proposal && (
              <>
                <Scan label="Scan physical UPI sign" merchant onCode={enter} />
                {field("Address on sign", address, enter)}
                <Button
                  title="Verify merchant"
                  disabled={!validSignAddress(address)}
                  onPress={() => {
                    if (validSignAddress(address))
                      return run(() => signCheck(payee.proposal));
                  }}
                />
              </>
            )
          )}
          <Text>
            Physical returns · check original receipt and keep goods in
            inspection.
          </Text>
          {field("Invoice ID", invoice, (v) => {
            reset();
            select(v);
          })}
          {field("Receipt ID", receipt, (v) => {
            reset();
            proof(v);
          })}
          <Button
            title="Look up issued titles"
            disabled={!documentsReady}
            onPress={() =>
              run(async () => {
                if (!documentsReady) return;
                reset();
                const requested = saleLookup.current;
                const result = await api("returnEligibility", { body });
                if (requested !== saleLookup.current) return;
                checkReturnItems(result, body.invoiceId);
                set(result);
              })
            }
          />
          {sale?.window && (
            <Text>
              Policy {sale.window.policy} · Through {sale.window.deadline} IST{" "}
              {sale.window.late
                ? sale.window.mode === "BLOCK"
                  ? "Window closed"
                  : "Waiver required"
                : ""}
            </Text>
          )}
          {sale?.originalCardPaise > 0 && (
            <Text>
              Card payment {money(sale.originalCardPaise)}. Cash payouts require
              independent exception evidence.
            </Text>
          )}
          {sale?.items.map((x: any) => (
            <Button
              key={x.skuId}
              disabled={!returnableCopies(sale, x)}
              title={
                x.skuId +
                " · " +
                (x.pending
                  ? "Under review"
                  : x.issued -
                    x.returned +
                    " left · " +
                    money(x.remainingPaise))
              }
              onPress={() => {
                if (!returnableCopies(sale, x) || product === x.skuId) return;
                pick(x.skuId);
                qty("1");
                note("");
                swap("");
              }}
            />
          ))}
          {!!product && (
            <>
              <Text>
                Return {product} · Up to {available} copies
              </Text>
              {field("Quantity", units, qty)}
              {field("Reason", reason, note)}
              {field("Replacement SKU (optional)", replacement, swap)}
              <Button
                title="Request independent approval"
                disabled={!canSubmit}
                onPress={() =>
                  canSubmit &&
                  run(() =>
                    submitReturn({
                      op: "refund",
                      body: {
                        ...body,
                        skuId: product,
                        quantity: Number(units),
                        reason,
                        ...(replacement.trim()
                          ? { replacementSkuId: replacement.trim() }
                          : {}),
                      },
                    }),
                  )
                }
              />
            </>
          )}
          <Button
            title="Refresh returns and exchanges"
            onPress={() => run(refresh)}
          />
          <Text>
            After a connection failure, refresh and verify the handover record before paying. Never repeat a cash handover.
            Proof confirms cash already handed over.
          </Text>
          {field(
            "Exact receipt, invoice, return ID or payout reference",
            lookup,
            (value) => {
              clearQueue();
              enterCash({});
              references({});
              find(value);
            },
          )}
          <Button
            title="Find historical refund"
            disabled={!/^[\w.-]{1,100}$/.test(lookup.trim())}
            onPress={() => run(() => refresh(lookup.trim()))}
          />
          {stale && (
            <Text accessibilityRole="alert">
              Refresh returns and exchanges before any cash or book handover.
            </Text>
          )}
          {activeLookup !== "" && (
            <Text>
              Returns for {activeLookup} · {payments.length}. Refresh to reset
              the search.
            </Text>
          )}
          {payments.map((x) => {
            const record = records[x.id] ?? "";
            return (
              <View key={x.id}>
                <Text selectable>
                  {x.invoice} · {x.qty} × {x.sku} · {money(x.refundPaise)} ·{" "}
                  {x.state} {x.reference ?? ""} · Receipt {x.receipt} · Return{" "}
                  {x.id}
                </Text>
                {x.replacement && (
                  <Text>
                    Exchange for {x.replacement} {x.replacementInvoice ?? ""}
                  </Text>
                )}
                {x.withdrawalReason && <Text>{x.withdrawalReason}</Text>}
                {["REVIEW", "AUTHORIZED"].includes(x.state) && (
                  <>
                    {field("Withdrawal reason", record, (v) =>
                      references((old) => ({ ...old, [x.id]: v })),
                    )}
                    <Button
                      disabled={record.trim().length < 3}
                      title="Withdraw request"
                      onPress={() =>
                        run(async () => {
                          if (
                            !(await confirmAction(
                              "Withdraw request?",
                              x.invoice +
                                " · " +
                                x.qty +
                                " × " +
                                x.sku +
                                ". Confirm no cash or goods changed hands.",
                              "Withdraw",
                            ))
                          )
                            return;
                          await submitReturn({
                            op: "withdrawReturn",
                            id: x.id,
                            version: x.state === "AUTHORIZED" ? 2 : 1,
                            body: { reason: record.trim(), noHandover: true },
                          });
                        })
                      }
                    />
                  </>
                )}
                {x.attestationId && x.attestationApproved === null && (
                  <Text>Under independent review. Do not pay again.</Text>
                )}
                {x.state === "POSTED" &&
                  !(x.attestationId && x.attestationApproved === null) && (
                    <>
                      {field(
                        "Completed payout reference for " + x.id,
                        record,
                        (value) =>
                          references((previous) => ({
                            ...previous,
                            [x.id]: value,
                          })),
                      )}
                      <Button
                        disabled={!/^[\w.-]{1,100}$/.test(record.trim())}
                        title="Record completed payout"
                        onPress={() =>
                          run(async () => {
                            if (
                              !(await confirmAction(
                                "Record proof",
                                money(x.refundPaise) +
                                  " paid for " +
                                  x.invoice +
                                  " under " +
                                  record +
                                  "?",
                              ))
                            )
                              return;
                            await submitReturn({
                              op: "confirmReturnPayment",
                              id: x.id,
                              body: {
                                verified: true,
                                amountPaise: x.refundPaise,
                                reference: record.trim(),
                              },
                            });
                          })
                        }
                      />
                    </>
                  )}
              </View>
            );
          })}
          {exchanges.map((x) => {
            const draft = exchangeDraftKey(x);
            const payoutReference =
              x.differencePaise < 0 ? notes[draft]?.trim() : undefined;
            const tender = exchangeCash(notes[draft] ?? "", x.differencePaise);
            const due =
              x.differencePaise > 0
                ? "Collect " + money(x.differencePaise)
                : x.differencePaise < 0
                  ? "Pay back " + money(-x.differencePaise)
                  : "Even exchange";
            return (
              <View key={x.id}>
                <Text selectable>
                  {x.invoice} · {x.qty} × {x.sku} for {x.replacement} · Returned
                  value {money(x.refundPaise)} · Replacement{" "}
                  {money(x.replacementPaise)}
                </Text>
                {x.replacementInvoice ? (
                  <Text selectable>
                    {x.cashReceivedPaise != null &&
                      "Tendered " +
                        money(x.cashReceivedPaise) +
                        " · Change " +
                        money(x.changePaise) +
                        " · "}
                    {x.payoutReference && "Payout " + x.payoutReference + " · "}
                    Issued invoice {x.replacementInvoice} · Receipt{" "}
                    {x.replacementReceipt}
                  </Text>
                ) : x.approved === false ? (
                  <Text>Declined · {x.reason}</Text>
                ) : !validExchangeAmounts(x) ? (
                  <Text accessibilityRole="alert">
                    Inconsistent exchange amounts. Check the original receipt
                    before handover.
                  </Text>
                ) : x.expired || !(remaining(x) > 0) ? (
                  <Text accessibilityRole="alert">
                    Exchange quote expired. Refresh before accepting cash or
                    handing over books.
                  </Text>
                ) : x.approved === true ? (
                  <>
                    {x.differencePaise > 0 &&
                      field(
                        "Exchange cash received in rupees",
                        notes[draft] ?? "",
                        (v) => enterCash((old) => ({ ...old, [draft]: v })),
                      )}
                    {x.differencePaise > 0 && !tender && <Text>Enter cash in 50-paise steps.</Text>}
                    {tender && (
                      <Text>Return {money(tender.changePaise)} change</Text>
                    )}
                    {x.differencePaise < 0 &&
                      field(
                        "Exchange payout reference",
                        notes[draft] ?? "",
                        (v) => enterCash((old) => ({ ...old, [draft]: v })),
                      )}
                    <Button
                      disabled={
                        (x.differencePaise > 0 && !tender) ||
                        (x.differencePaise < 0 &&
                          !/^[\w.-]{1,100}$/.test(payoutReference ?? ""))
                      }
                      title={due + " · Finish exchange"}
                      onPress={() =>
                        run(async () => {
                          checkTime(x);
                          if (
                            !(await confirmAction(
                              "Confirm physical handover",
                              "Invoice " +
                                x.invoice +
                                " · " +
                                x.qty +
                                " × " +
                                x.sku +
                                " for " +
                                x.replacement +
                                " · " +
                                due +
                                (tender
                                  ? " · Return " +
                                    money(tender.changePaise) +
                                    " change"
                                  : "") +
                                (payoutReference
                                  ? " · Payout " + payoutReference
                                  : "") +
                                " · Check receipt, returned goods and replacement.",
                            ))
                          )
                            return;
                          checkTime(x);
                          await submitReturn({
                            op: "completeExchange",
                            id: x.id,
                            version: x.version,
                            body: {
                              verified: true,
                              differencePaise: x.differencePaise,
                              payoutReference,
                              cashReceivedPaise: tender?.cashReceivedPaise,
                            },
                          });
                        })
                      }
                    />
                  </>
                ) : (
                  <Text>Awaiting approval</Text>
                )}
              </View>
            );
          })}
        </>
      )}
    </View>
  );
}
