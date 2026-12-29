import { exchangeCash } from "../../packages/exchange-cash";
import { validReturnUnits } from "../../packages/mobile-tools";
import * as Crypto from "expo-crypto";
import React, { useRef, useState } from "react";
import { Alert, Button, Text, TextInput, View } from "react-native";
import type { Operation, Options } from "../../packages/api-client";
import { Scan } from "./Scan";
export function CounterService({
  api,
  run,
  money,
}: {
  api: (op: Operation, o?: Options) => Promise<any>;
  run: (fn: () => Promise<void>) => Promise<void>;
  money: (amount: number) => string;
}) {
  const [open, toggle] = useState(false),
    [payee, merchant] = useState<any>(),
    [address, enter] = useState(""),
    [invoice, select] = useState(""),
    [receipt, proof] = useState(""),
    [sale, set] = useState<any>(),
    [product, pick] = useState(""),
    [units, qty] = useState("1"),
    [reason, note] = useState(""),
    [replacement, swap] = useState(""),
    [message, show] = useState(""),
    [payments, history] = useState<any[]>([]),
    [records, references] = useState<Record<string, string>>({}),
    [lookup, find] = useState(""),
    [activeLookup, searched] = useState(""),
    [notes, enterCash] = useState<Record<string, string>>({}),
    [exchanges, list] = useState<any[]>([]);
  const pending = useRef<{payload:string; key:string} | null>(null);
  function clearHistory() {
    history([]);
    references({});
    list([]);
    enterCash({});
    searched("");
  }
  function reset() {
    set(undefined);
    pick("");
    qty("1");
    note("");
    swap("");
    show("");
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
  const refresh = async (code = "") => {
    clearHistory();
    const result = code
      ? await api("lookupReturn", { id: code })
      : await api("returnHistory");
    history(result.items);
    searched(code);
    references({});
    list((await api("myExchanges")).items);
  };
  const selected = sale?.items.find((x:any)=>x.skuId === product);
  const body = { invoiceId: invoice.trim(), receiptId: receipt.trim() };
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
          history([]);
          references({});
          find("");
          searched("");
          if (!open) run(async () => merchant(await api("payeeStatus")));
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
            onPress={() => run(async () => { merchant(undefined); enter(""); merchant(await api("payeeStatus")); })}
          />
          {payee && (
            <Text>
              {payee.label} · {payee.status}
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
                  onPress={() =>
                    run(async () => {
                      merchant(undefined);
                      const result = await api("verifyPayee", {
                        body: {
                          proposal: payee.proposal,
                          address: address.trim(),
                        },
                      });
                      enter("");
                      merchant(result);
                    })
                  }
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
            onPress={() =>
              run(async () => {
                reset();
                set(await api("returnEligibility", { body }));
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
              disabled={x.pending || x.issued <= x.returned}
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
                note("");
                swap("");
                pick(x.skuId);
                qty("1");
              }}
            />
          ))}
          {!!product && (
            <>
              <Text>Return {product}</Text>
              {field("Quantity", units, qty)}
              {field("Reason", reason, note)}
              {field("Replacement SKU (optional)", replacement, swap)}
              <Button
                disabled={!selected || selected.pending ||
                  !validReturnUnits(units, selected.issued - selected.returned) ||
                  reason.trim().length < 3 || reason.trim().length > 300 ||
                  (sale.window?.late && sale.window.mode === "BLOCK")}
                title="Request independent approval"
                onPress={() =>
                  run(async () => {
                    const request = {
                      ...body,
                      skuId: product,
                      quantity: Number(units),
                      reason,
                      ...(replacement.trim()
                        ? { replacementSkuId: replacement.trim() }
                        : {}),
                    };
                    const payload = JSON.stringify(request);
                    if (pending.current?.payload !== payload)
                      pending.current = {payload, key: Crypto.randomUUID()};
                    const x = await api("refund", {key: pending.current.key, body: request});
                    pending.current = null;
                    reset();
                    show(
                      "Request " +
                        x.id +
                        " · " +
                        money(x.refundPaise) +
                        " · confirm independent approval before payout.",
                    );
                    await refresh();
                  })
                }
              />
            </>
          )}
          {!!message && <Text selectable>{message}</Text>}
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
            find,
          )}
          <Button
            title="Find historical refund"
            disabled={!/^[\w.-]{1,100}$/.test(lookup.trim())}
            onPress={() => run(() => refresh(lookup.trim()))}
          />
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
                        Alert.alert(
                          "Withdraw request?",
                          "Confirm no cash or goods changed hands.",
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Withdraw",
                              onPress: () =>
                                run(async () => {
                                  clearHistory();
                                  await api("withdrawReturn", {
                                    id: x.id,
                                    version: x.state === "AUTHORIZED" ? 2 : 1,
                                    body: {
                                      reason: record.trim(),
                                      noHandover: true,
                                    },
                                  });
                                  await refresh(activeLookup);
                                }),
                            },
                          ],
                        )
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
                          Alert.alert(
                            "Record proof",
                            money(x.refundPaise) +
                              " paid for " +
                              x.invoice +
                              " under " +
                              record +
                              "?",
                            [
                              { text: "Cancel" },
                              {
                                text: "Confirm",
                                onPress: () =>
                                  run(async () => {
                                    clearHistory();
                                    await api("confirmReturnPayment", {
                                      id: x.id,
                                      body: {
                                        verified: true,
                                        amountPaise: x.refundPaise,
                                        reference: record.trim(),
                                      },
                                    });
                                    references({});
                                    await refresh(activeLookup);
                                  }),
                              },
                            ],
                          )
                        }
                      />
                    </>
                  )}
              </View>
            );
          })}
          {exchanges.map((x) => {
            const payoutReference =
              x.differencePaise < 0 ? notes[x.id]?.trim() : undefined;
            const tender = exchangeCash(notes[x.id] ?? "", x.differencePaise);
            const due =
              x.differencePaise > 0
                ? "Collect " + money(x.differencePaise)
                : x.differencePaise < 0
                  ? "Pay back " + money(-x.differencePaise)
                  : "Even exchange";
            return (
              <View key={x.id}>
                <Text selectable>
                  {x.invoice} · {x.qty} × {x.sku} for {x.replacement}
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
                ) : x.approved ? (
                  <>
                    {x.differencePaise > 0 &&
                      field(
                        "Exchange cash received in rupees",
                        notes[x.id] ?? "",
                        (v) => enterCash((old) => ({ ...old, [x.id]: v })),
                      )}
                    {tender && (
                      <Text>Return {money(tender.changePaise)} change</Text>
                    )}
                    {x.differencePaise < 0 &&
                      field(
                        "Exchange payout reference",
                        notes[x.id] ?? "",
                        (v) => enterCash((old) => ({ ...old, [x.id]: v })),
                      )}
                    <Button
                      disabled={
                        (x.differencePaise > 0 && !tender) ||
                        (x.differencePaise < 0 &&
                          !/^[\w.-]{1,100}$/.test(payoutReference ?? ""))
                      }
                      title={due + " · Finish exchange"}
                      onPress={() =>
                        Alert.alert(
                          "Confirm physical handover",
                          due +
                            (tender
                              ? " · Return " +
                                money(tender.changePaise) +
                                " change"
                              : "") +
                            " · Check receipt, returned goods and replacement.",
                          [
                            { text: "Cancel" },
                            {
                              text: "Confirm",
                              onPress: () =>
                                run(async () => {
                                  clearHistory();
                                  const issued = await api("completeExchange", {
                                    id: x.id,
                                    version: x.version,
                                    body: {
                                      verified: true,
                                      differencePaise: x.differencePaise,
                                      payoutReference,
                                      cashReceivedPaise:
                                        tender?.cashReceivedPaise,
                                    },
                                  });
                                  enterCash({});
                                  show(
                                    "Replacement invoice " + issued.invoiceId,
                                  );
                                  await refresh();
                                }),
                            },
                          ],
                        )
                      }
                    />
                  </>
                ) : (
                  <Text>
                    {x.approved === false
                      ? "Declined · " + x.reason
                      : "Awaiting approval"}
                  </Text>
                )}
              </View>
            );
          })}
        </>
      )}
    </View>
  );
}
