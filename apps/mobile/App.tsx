import React, { useEffect, useState, useRef } from "react";
import {
  AppState,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  Pressable,
  View,
  Alert,
} from "react-native";
import {canSettleCash, cashGuidance, cashReview, countableCash} from "../../packages/cash";
import {counterPaise as paise,recoverCheckout} from "../../packages/checkout-recovery";
import {CounterService} from "./CounterService";
import {readReturn,returnOutcome,returnRefused,type CounterAction,type SavedReturn} from "../../packages/counter-return";
import {Scan} from "./Scan";
import {counterRestriction,receiptHTML,scanLeased,matchesCounterScan} from "../../packages/mobile-tools";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {File} from "expo-file-system";
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import type { Operation, Options } from "../../packages/api-client";
import { call } from "../../packages/api-client/browser";
import {counterKeys,counterSchema,removeRefusal,recordReturn,writeLedger,saveReceipt,checkpoint,rememberCounter,forgetCounter,unlockCounter} from "../../packages/counter-store";
import { allocationStatus, matchesReservation, queueClaim, acknowledgeClaim, basket, AllocationLine, prepareCash, confirmOfflineReceipt, confirmOfflineReturn, Ledger, startReturn, refreshAllocation, reconnectLedger, validCashLedger, validPaymentReports } from "../../packages/offline";
// Only a running development server may default to the Android emulator.
const base = process.env.EXPO_PUBLIC_API || (__DEV__ ? "http://10.0.2.2:4100" : "");
import { checkoutPrices, checkoutRejected, readMobilePayment, matchesCashQuote, matchesCashReceipt, type MobilePayment } from "../../packages/checkout";
const restricted=counterRestriction(SecureStore,async()=>{
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),5000);
  try{return await call("counterMode",{base,signal:abort.signal,newId:()=>Crypto.randomUUID()})}
  finally{clearTimeout(timer)}
});
const pauseWarning="Counter transactions are paused. Keep receipts and unsent sales. Do not collect cash or release goods.";
const money = (p: number) =>
  Number.isSafeInteger(p)
    ? "₹" + (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })
    : "Unknown";
async function vault(restarting=false) {
  const path=SQLite.defaultDatabaseDirectory;
  if(typeof path!=="string" || !path)throw Error("Counter storage is unavailable.");
  const directory=path.startsWith("/")?"file://"+path:path;
  const file=new File(directory,"nbbh.db");
  const {key}=await counterKeys(SecureStore,{
    exists:file.exists,
    size:file.exists?file.size:0,
    sidecar:["-wal","-journal","-shm"].some(suffix=>new File(directory,"nbbh.db"+suffix).exists),
  },restarting,async()=>Array.from(await Crypto.getRandomBytesAsync(32),n=>n.toString(16).padStart(2,"0")).join(""));
  const db = await SQLite.openDatabaseAsync("nbbh.db");
  try {
    await db.execAsync("PRAGMA key = '" + key + "'");
    if (!(await db.getFirstAsync("PRAGMA cipher_version")))
      throw Error("Install the signed SQLCipher build. Preserve all pending sales.");
    for(const statement of counterSchema)await db.execAsync(statement);
    await SecureStore.setItemAsync("counter_storage","ready");
    return db;
  }catch(error){
    await db.closeAsync().catch(()=>{});
    throw error;
  }
}
function Button({ text, press }: { text: string; press: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={press}
      style={{ backgroundColor: "#075840", borderRadius: 10, padding: 15 }}
    >
      <Text style={{ fontWeight: "bold", color: "white", textAlign: "center" }}>
        {text}
      </Text>
    </Pressable>
  );
}
function Field({
  name,
  value,
  set,
  secret = false,
}: {
  name: string;
  value: string;
  set: (s: string) => void;
  secret?: boolean;
}) {
  return (
    <View>
      <Text>{name}</Text>
      <TextInput
        accessibilityLabel={name}
        autoCapitalize="none"
        secureTextEntry={secret}
        style={{
          backgroundColor: "white",
          padding: 13,
          borderWidth: 1,
          borderColor: "#729388",
          borderRadius: 9,
          color: "#113e32",
        }}
        value={value}
        onChangeText={set}
      />
    </View>
  );
}
type PriceRequest = {
  key: string;
  body: {
    saleIntentId: string; shiftId: string; cartRevision: number; fulfilmentMode: string;
    groups: {groupId: string; items: {skuId: string; quantity: number; disposition: string}[]}[];
  };
};
type Product = {skuId: string; title: string; available: number; pricePaise: number; barcode: string | null; suggestion?: boolean};
type CartLine = Pick<Product, "skuId" | "title"> & {quantity: number};
type ProductPage = {cursor: string; previous: string[]; next?: string | null};
type LooseLine = {skuId: string; quantity: number; bagId?: never};
type DraftLine = LooseLine | {bagId: string; skuId?: never; quantity?: never};
type Reservation = {
  key: string;
  body: { shiftId: string; pricingVersion: 2; loose: LooseLine[]; bagIds: string[] };
  issued?: Ledger["grant"];
};
export default function App() {
  if (!base) return (
    <SafeAreaView>
      <Text>Counter address missing. Keep this app installed to preserve pending sales. Contact your administrator before billing.</Text>
    </SafeAreaView>
  );
  return <Counter />;
}

function Counter() {
  const [user, login] = useState(""),
    [pass, password] = useState(""),
    [who, set] = useState<any>(),
    [amount, cash] = useState(""),
    [query, term] = useState(""),
    [items, load] = useState<Product[]>([]),
    [page, setPage] = useState<ProductPage>({cursor: "", previous: []}),
    [cart, edit] = useState<CartLine[]>([]),
    [quote, show] = useState<any>(),
    [priceRequest, setPriceRequest] = useState<PriceRequest | null>(null),
    [pending, hold] = useState<MobilePayment | SavedReturn | null>(null),
    [returnNotice, setReturnNotice] = useState(""),
    [review, revisit] = useState<{intent: string; version: number} | null>(null),
    [receipt, bill] = useState<any>(),
    [otp, code] = useState(""),
    [book, ledger] = useState<Ledger | null>(null),
    [offlineNote, note] = useState(""),
    [syncedAt, synced] = useState(""),
    [sku, pick] = useState(""),
    [qty, units] = useState("1"),
    [count, countStock] = useState(""),
    [history,setHistory]=useState<any[]>([]),
    [draft,setDraft]=useState<DraftLine[]>([]),
    [reservation, setReservation] = useState<Reservation | null>(null),
    [sold,setSold]=useState<Record<number,string>>({}),
    [counts,setCounts]=useState<Record<number,string>>({}),
    [utr, setUtr]=useState(""), [claimed,setClaimed]=useState(""),
    [seals,setSeals]=useState<Record<number,string>>({}),
    [offlineCash, setOfflineCash] = useState(""),
    [error, fail] = useState(""),
    [busy, spin] = useState(false);
  const [paused,pause]=useState(false);
  useEffect(()=>{
    let mounted=true;
    const refresh=()=>{
      if(AppState.currentState==="active")restricted().then(x=>{if(mounted)pause(x)}).catch(()=>{if(mounted)pause(true)});
    };
    refresh();
    const listener=AppState.addEventListener("change",refresh),timer=setInterval(refresh,30000);
    return ()=>{mounted=false;clearInterval(timer);listener.remove()};
  },[]);
  const catalogue = useRef<AbortController | null>(null);
  const visibleProducts = useRef<Product[]>([]);
  const lock = useRef(false),
    store = useRef<SQLite.SQLiteDatabase | null>(null);
  const api = (op: Operation, o: Options = {}) =>
    who?.local ? Promise.reject(new Error('Sign in online to continue.')) : call(op, {
      ...o,
      base,
      token: who?.token,
      newId: () => Crypto.randomUUID(),
    });
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    spin(true);
    fail("");
    try {
      await fn();
    } catch (e: any) {
      if(e.code==="SERVICE_PAUSED"){
        pause(true);
        try{await restricted.mark();fail(pauseWarning)}
        catch{fail("Counter paused. Could not save the stop notice. Secure the device and contact a supervisor.")}
      }else if (e.code === "CASH_DENOMINATION") fail(cashReview);
      else if (e.code === "UPDATE_OFFLINE_COUNTER") fail("Update the counter app before reserving discounted stock.");
      else fail(e.message);
    } finally {
      spin(false);
      lock.current = false;
    }
  };
  const owner = (w: any) => [base, w.userId, w.deviceId].join(":");
  const saveBook = async (w: any, value: Ledger) => {
    await store.current!.runAsync(
      writeLedger,
      owner(w),
      JSON.stringify(value),
    );
  };
  function assigned(w: any, current: Ledger) {
    const grant = current.grant;
    return grant.deviceId === w.deviceId && grant.shiftId === w.activeShiftId &&
      grant.locationId === w.locations?.[0];
  }
  async function quarantine(w: any, current: Ledger) {
    // Block the screen before either store is touched. The local queue is
    // still needed for an independent recovery, even after reassignment.
    const held = {...current, grant: {...current.grant, state: "QUARANTINED"}};
    ledger(held);
    setOfflineCash("");
    try {
      await saveBook(w, held);
    } finally {
      await forgetCounter(SecureStore);
    }
    return held;
  }
  async function acceptAllocation(w: any, current: Ledger | null) {
    if (current && current.grant.state !== "CLOSED" &&
        (current.grant.state !== "OPEN" || !assigned(w, current) ||
         !validCashLedger(current, Date.now()) || !validPaymentReports(current, Date.now()))) {
      await quarantine(w, current);
      note("Allocation paused. Keep this phone and its receipts for review.");
      return;
    }
    if (current) await saveBook(w, current);
    ledger(current);
  }
  async function enableRestart(){
    if(!book||who.local||book.closing||book.grant.state!=="OPEN")return;
    if(!SecureStore.canUseBiometricAuthentication()) throw Error("Set up device biometrics first. Online sign-in remains available.");
    const status = await api("offlineStatus").catch(async error => {
      if (error?.status === 403) await quarantine(who, book);
      throw error;
    });
    const checked = refreshAllocation(book, allocationStatus(status));
    // Ordinary reconnect can move to a new grant. Enrolment can only confirm
    // the one the operator checked on this phone.
    if (checked?.grant.state !== "OPEN" || checked.grant.id !== book.grant.id ||
        !assigned(who, checked)) {
      await quarantine(who, book);
      throw Error("The allocation changed. Sign in online to verify the current stock and receipts.");
    }
    await rememberCounter(SecureStore, base, who.userId, checked);
    note("Biometric restart enabled for this allocation. Signing out disables restart.");
  }
  async function checkLease(b:Ledger){
    if(await restricted()){
      pause(true);
      return {...b,grant:{...b.grant,state:"QUARANTINED"}};
    }
    const deviceSecret=await SecureStore.getItemAsync("device_secret");
    if(!deviceSecret) throw Error("Device key unavailable. Preserve the queue.");
    try{
      const abort=new AbortController();
      const timer=setTimeout(()=>abort.abort(),15000);
      try {
        const status=await call("deviceCheck",{base,signal:abort.signal,newId:()=>Crypto.randomUUID(),body:{grantId:b.grant.id,deviceSecret}});
        if(status.active===true)return b;
      } finally {
        clearTimeout(timer);
      }
    }catch(e){
      if(e instanceof TypeError && /network request failed|failed to fetch/i.test(e.message)) return b;
      throw e;
    }
    return quarantine({userId:who?.userId ?? user,deviceId:b.grant.deviceId}, b);
  }
  async function resume(){
    const {saved,session:w}=await unlockCounter(SecureStore,base,user,async assigned=>{
      store.current??=await vault(true);
      const row=await store.current.getFirstAsync<{book:string}>("select book from offline where owner=?",assigned);
      if(!row || await store.current.getFirstAsync("select owner from pending where owner=?",assigned))return null;
      return JSON.parse(row.book);
    });
    const b=saved.grant.state==="OPEN"?await checkLease(saved):saved;
    if (b.grant.state === "OPEN") await checkpoint(SecureStore,b);
    password("");code("");setHistory([]);ledger(b);set(w);
    note("Local session only. Sign in online to sync or return stock.");
  }
  async function loadOffline(w: any) {
    if (w.role !== "CASHIER") return;
    const row = await store.current!.getFirstAsync<{ book: string }>(
      "select book from offline where owner=?",
      owner(w),
    );
    setHistory([]);
    let b: Ledger | null = row ? JSON.parse(row.book) : null;
    try {
      const options={base,token:w.token,newId:()=>Crypto.randomUUID()};
      b=await reconnectLedger(b,
        cursor=>call("updates",{...options,query:cursor?{cursor}:undefined}),
        ()=>call("offlineStatus",options));
      synced(new Date().toLocaleTimeString("en-IN"));
      note(
        b?.pending.length
          ? "Connection restored. Sync the offline receipts before closing the shift."
          : "",
      );
    } catch (e: any) {
      if (b && (e.status || e.code === "UNCONFIRMED_ALLOCATION" || b.grant.shiftId!==w.activeShiftId))
        b={...b,grant:{...b.grant,state:"QUARANTINED"}};
      note(
        e.code === "PAIRED_DEVICE_REQUIRED" ||
          e.code === "ENROLLED_SHIFT_REQUIRED"
          ? "Offline cash needs an activated employee account with an enrolled device and an open shift."
          : b
            ? "Offline. Showing the last known allocation; connect to refresh."
            : "Offline allocation unavailable while disconnected.",
      );
    }
    await acceptAllocation(w, b);
  }
  async function reserveOffline() {
    if (!draft.length || sku.trim()) throw Error("Add each item to the list before reserving.");
    const request: Reservation = reservation ?? {
      key: Crypto.randomUUID(),
      body: {
        shiftId: who.activeShiftId,
        pricingVersion: 2,
        loose: draft.filter((x): x is LooseLine => !!x.skuId),
        bagIds: draft.flatMap(x => x.bagId ? [x.bagId] : []),
      },
    };
    const { loose, bagIds } = request.body;
    if (bagIds.length > 10 || loose.reduce((n, x) => n + x.quantity, bagIds.length) > 100)
      throw Error("Reserve at most 100 copies, including up to 10 sealed bags.");
    let issued = request.issued;
    if (!issued) {
      setReservation(request);
      try {
        const reply = await api("allocateOffline", { key: request.key, body: request.body });
        const created = allocationStatus({grant: reply});
        if (!created?.lines?.[0]?.pricing) throw Error("Missing allocation pricing.");
        issued = created;
        setReservation({ ...request, issued });
      } catch (error: any) {
        if (!error?.retryable && (
          (error?.status === 409 && ["STOCK_CONFLICT", "BAG_CONFLICT", "SAMPLE_PENDING",
            "WRONG_REPLACEMENT_ROUTE", "SHORT_STOCK"].includes(error.code)) ||
          (error?.status === 422 && ["INVALID_INPUT", "INVALID_ITEM", "INVALID_ALLOCATION",
            "DUPLICATE_ITEM", "SET_DISCOUNT_TOO_HIGH", "UPDATE_OFFLINE_COUNTER", "CASH_DENOMINATION"].includes(error.code)))) {
          setReservation(null);
          throw error;
        }
        if (error?.status === 401 || error?.status === 403 || error?.code === "SERVICE_PAUSED") throw error;
        throw Error("Reservation unconfirmed. Keep the stock aside and retry this same reservation.");
      }
    }

    // The idempotent POST can replay the original quantities after a sale.
    // Once we have an ID, a failed read or local save needs no second POST.
    const grant = allocationStatus(await api("offlineStatus"));
    if (!grant) {
      setReservation(null);
      throw Error("This reservation is no longer open. Check the stock before reserving again.");
    }
    const next: Ledger = { grant, pending: [] };
    if (!matchesReservation(request.body, issued, grant) || !assigned(who, next))
      throw Error("Reservation changed. Set the stock aside and sign in again to check the allocation.");
    await acceptAllocation(who, next);
    setReservation(null);
    setDraft([]); setSold({}); setCounts({}); setSeals({}); setOfflineCash("");
    pick(""); units("1");
    synced(new Date().toLocaleTimeString("en-IN"));
    if (grant.state === "OPEN" && validCashLedger(next))
      note(Date.parse(grant.expiresAt) <= Date.now()
        ? "Reservation expired. Count and return unused copies."
        : "Reserved offline stock until " + new Date(grant.expiresAt).toLocaleTimeString("en-IN"));
  }
  function checkPaymentDraft() {
    if (utr.trim() || claimed.trim())
      throw Error("Finish the UPI report or clear both fields first. Do not collect a second payment.");
  }
  async function verifyAllocation(current: Ledger) {
    const checked = await checkLease(current);
    if (checked.grant.state !== "OPEN") {
      ledger(checked);
      throw Error("Allocation paused or no longer active. Keep the original receipts for review.");
    }
  }
  function confirmCounter(title: string, message: string, accept: string) {
    return new Promise<boolean>(resolve => {
      Alert.alert(title, message, [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: accept, onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
  }
  async function reportPayment() {
    if (!book || !who) return;
    const id = Crypto.randomUUID(), reference = utr.trim(), amountPaise = paise(claimed);
    const prepare = () => queueClaim(book, reference, amountPaise, Date.now(), id);
    prepare();
    await verifyAllocation(book);
    if (!(await confirmCounter("No goods released?",
      "UPI ending " + reference.slice(-4) + " · " + money(amountPaise) +
      ". Keep goods aside. This report is unverified. Do not collect again.",
      "Confirm no handover"))) return;
    await verifyAllocation(book);
    const next = prepare();
    await saveBook(who, next);
    ledger(next);
    setUtr(""); setClaimed(""); setSold({}); setOfflineCash(""); cash(""); units("1");
    note("Unverified. Upload the report when online. No sale or receipt was created.");
  }
  async function syncReports(w:any){
    if(!book||w.local)throw Error("Sign in online to upload reports.");
    if(!validPaymentReports(book, Date.now())) throw Error("Preserve the report queue for supervisor review.");
    let current=book;
    while(current.claims?.length){
      const claim=current.claims[0];
      const result=await api("recordClaim",{id:current.grant.id,key:claim.claimId,body:claim});
      current=acknowledgeClaim(current,result);
      await saveBook(w,current);
      ledger({...current});
    }
    note("Payment reports sent for review. No payment verified. Keep goods on hold.");
  }
  async function syncOffline(w: any) {
    if (!book) return;
    if(book.grant.state!=='OPEN') throw Error('Allocation paused. Preserve this queue for review.');
    let current = book;
    const numbers: string[] = [];
    while (current.pending.length) {
      const entry = current.pending[0];
      const result = await api("syncOffline", {
        id: current.grant.id,
        key: entry.saleIntentId,
        body: {
          shiftId: entry.shiftId,
          sequence: entry.sequence,
          saleIntentId: entry.saleIntentId,
          soldAt: entry.soldAt,
          quantity: entry.quantity,quantities:entry.quantities,
          totalPaise: entry.totalPaise,
          tenderPaise: entry.tenderPaise,
          handoverConfirmed: true,
        },
      });
      current = confirmOfflineReceipt(current, result);
      // Commit the authoritative receipt and dequeue together, including after an API retry.
      await store.current!.withTransactionAsync(async()=>{
        await store.current!.runAsync(
          saveReceipt,
          owner(w),result.offlineNumber,JSON.stringify(result));
        await saveBook(w,current);
      });
      setHistory([]);
      ledger({ ...current });
      numbers.push(result.offlineNumber);
    }
    current=(await reconnectLedger(current,
      cursor=>api("updates",{query:cursor?{cursor}:undefined}),
      ()=>api("offlineStatus")))!;
    synced(new Date().toLocaleTimeString("en-IN"));
    note("Synced offline receipts: " + numbers.join(", "));
    await acceptAllocation(w, current);
  }
  function changeSearch(value: string) {
    catalogue.current?.abort();
    catalogue.current = null;
    term(value);
    visibleProducts.current = [];
    load([]);
    setPage({cursor: "", previous: []});
    fail("");
  }
  async function searchProducts(text: string, target?: ProductPage, scanned = false) {
    const q = text.trim();
    if (!target) changeSearch(q);
    if (q.length >= 200) throw Error("Search by a shorter name, barcode or SKU.");
    const {cursor, previous} = target ?? {cursor: "", previous: []};
    const controller = new AbortController();
    catalogue.current = controller;
    try {
      const result = await api("products", {
        signal: controller.signal,
        query: {locationId: who.locations[0], q, ...(cursor ? {cursor} : {})},
      });
      if (catalogue.current !== controller) return;
      let rows: Product[] = result.items;
      if (scanned) {
        rows = rows.filter(x => matchesCounterScan(x, q));
        if (rows.length !== 1)
          throw Error("Scan must match a single product. Check its SKU and edition manually.");
      }
      if (!rows.length && target) throw Error("No products on that page. Refresh the search to check availability.");
      visibleProducts.current = rows;
      load(rows);
      setPage({cursor, previous, next: scanned ? null : result.nextCursor});
      if (!rows.length) fail("No matching titles");
    } catch (error) {
      if (catalogue.current === controller) throw error;
    } finally {
      if (catalogue.current === controller) catalogue.current = null;
    }
  }
  function addProduct(product: Product) {
    if (!visibleProducts.current.includes(product) || lock.current) return;
    edit(current => {
      const prior = current.find(x => x.skuId === product.skuId);
      const quantity = (prior?.quantity ?? 0) + 1;
      if (quantity > Math.min(100000, product.available) || (!prior && current.length >= 100))
        return current;
      if (prior) return current.map(line => line === prior ? {...line,quantity} : line);
      return [...current, {skuId: product.skuId, title: product.title, quantity}];
    });
  }
  async function sendReturn(entry: SavedReturn, recovering: boolean) {
    const { service, raw } = entry;
    if (!service || service.location !== who.locations[0])
      throw Error("Check this return with the original location and a supervisor. Do not hand anything over again.");
    const changed = "Saved return changed. Sign in again to check the original handover.";
    const unclear = "Return unconfirmed. Recover the original request. Do not pay or exchange again.";
    const finish = async (message: string) => {
      const deleted = await store.current!.runAsync(
        "delete from pending where owner=? and request=?", owner(who), raw,
      );
      if (deleted.changes !== 1) throw Error(changed);
      setReturnNotice(message);
      hold(null);
    };
    const { op, key, body } = service;
    const status = recovering ? await api("command", { id: key }) : { state: "NOT_SEEN" };
    let result;
    if (status?.state === "SUCCEEDED") {
      result = status.result;
    } else if (status?.state === "NOT_SEEN" && status.result === undefined) {
      if (service.shiftId !== who.activeShiftId)
        throw Error("Different shift. Preserve this phone for a supervisor. Check the original drawer before any handover.");
      const row = await store.current!.getFirstAsync<{request:string}>(
        "select request from pending where owner=?", owner(who),
      );
      if (row?.request !== raw) throw Error(changed);
      try {
        result = await api(op, {
          key, body,
          id: "id" in service ? service.id : undefined,
          version: "version" in service ? service.version : undefined,
        });
      } catch (error) {
        if (!returnRefused(error)) throw error;
        const reason = (error as {code:string}).code.replaceAll("_", " ").toLowerCase();
        await finish("Request refused (" + reason + "). Check the return history, goods and cash with a supervisor before another handover.");
        return;
      }
    } else throw Error(unclear);
    const outcome = returnOutcome(service, result, money);
    if (!outcome) throw Error(unclear);
    await finish(outcome);
  }
  async function persistPending(entry: MobilePayment | SavedReturn) {
    const account = owner(who);
    const db = store.current!;
    try {
      const result = await db.runAsync("insert into pending values(?,?)", account, entry.raw);
      if (result.changes !== 1) throw Error("Pending record not confirmed");
    } catch {
      // Storage can report an error after committing. Preserve whichever
      // operation owns the drawer, including a return from an earlier session.
      const row = await db.getFirstAsync<{request:string}>(
        "select request from pending where owner=?", account,
      ).catch(() => ({request:""}));
      if (row) hold(readReturn(row.request) ?? readMobilePayment(row.request));
      throw Error("Could not confirm local storage. Preserve this phone and check the handover before continuing.");
    }
    hold(entry);
  }
  async function submitReturn(action: CounterAction) {
    checkPaymentDraft();
    const entry = readReturn(JSON.stringify({
      kind: "counter-return-v1", key: Crypto.randomUUID(),
      shiftId: who.activeShiftId, location: who.locations[0], ...action,
    }));
    if (!entry?.service) throw Error("Check the original receipt, quantities and evidence before submitting.");
    await persistPending(entry);
    await sendReturn(entry, false);
  }
  async function send(entry: MobilePayment) {
    const { raw, request } = entry;
    if (!request) throw Error("Preserve this payment record for a supervisor. Do not collect again.");
    const {key, version, body} = request;
    const changed = "Payment record changed. Sign in again to verify the latest receipt before taking money.";
    const unclear = "Cannot confirm the original payment. Keep this phone and do not collect again.";
    const clear = async () => {
      const deleted = await store.current!.runAsync(
        "delete from pending where owner=? and request=?", owner(who), raw,
      );
      if (deleted.changes !== 1) throw Error(changed);
      hold(null);
      cash("");
      show(null);
      changeSearch("");
    };
    if (entry.refusal) throw Error("Confirm the original cash return first.");
    const {receipt: result, refusal} = await recoverCheckout(
      () => api("command", {id:key}),
      async () => {
        if (body.shiftId !== who.activeShiftId)
          throw Error("Payment belongs to a different shift. Check the drawer with a supervisor before collecting again.");
        const row = await store.current!.getFirstAsync<{request:string}>(
          "select request from pending where owner=?", owner(who),
        );
        if (row?.request !== raw) throw Error(changed);
        return api("checkout", {key, version, body});
      },
    );
    if (refusal) {
      const declined = readMobilePayment(JSON.stringify({...request, refusal}));
      if (!declined.refusal) throw Error(unclear);
      const saved = await store.current!.runAsync(
        "update pending set request=? where owner=? and request=?",
        declined.raw, owner(who), raw,
      );
      if (saved.changes !== 1) throw Error(changed);
      hold(declined);
      return;
    }
    if (!matchesCashReceipt(request, result)) throw Error(unclear);
    await clear();
    bill(result);
    edit([]);
    revisit(null);
  }
  async function reviewSale() {
    if (!cart.length) return;
    const request = priceRequest ?? {
      key: Crypto.randomUUID(),
      body: {
        saleIntentId: review?.intent ?? Crypto.randomUUID(),
        shiftId: who.activeShiftId,
        cartRevision: (review?.version ?? 0) + 1,
        fulfilmentMode: "IMMEDIATE",
        groups: [{
          groupId: "G1",
          items: cart.map(({skuId, quantity}) => ({skuId, quantity, disposition: "HAND_OVER"})),
        }],
      },
    };
    const {saleIntentId, cartRevision, shiftId} = request.body;
    if (shiftId !== who.activeShiftId) throw Error("Check this sale with the original shift.");
    cash("");
    setPriceRequest(request);
    let result;
    try {
      result = await api("quote", request);
    } catch (error: any) {
      if (error.status === 422 || checkoutRejected(error)) setPriceRequest(null);
      throw error;
    }
    if (!matchesCashQuote(cart, cartRevision, result))
      throw Error("The price response does not match this cart. Do not take payment.");
    setPriceRequest(null);
    revisit({intent: saleIntentId, version: cartRevision});
    if (!(Date.now() < Date.parse(result.expiresAt)))
      throw Error("The recovered price has expired. Review the cart again before collecting cash.");
    show({...result, intent: saleIntentId});
  }
  async function acknowledgeReturn() {
    const entry = pending;
    if (!entry || "service" in entry || !entry.request || !entry.refusal) return;
    const {request, refusal, raw} = entry;
    const tender = request.body.tenders[0].amountPaise;
    if (!(await confirmCounter("Cash returned and goods accounted for?",
      "Record " + money(tender) + " returned to the family. Keep the books at the counter.",
      "Confirm return"))) return;
    const tx = store.current!;
    await tx.withTransactionAsync(async () => {
      const removed = await tx.runAsync(removeRefusal, owner(who), raw);
      if (removed.changes !== 1) throw Error("Reopen the counter to check the sale.");
      await tx.runAsync(recordReturn, owner(who), request.key, refusal, tender);
    });
    edit(request.lines ?? []);
    revisit(request.lines ? {intent: request.body.saleIntentId, version: request.version} : null);
    show(null);
    cash("");
    hold(null);
    changeSearch("");
    if (request.body.shiftId !== who.activeShiftId || refusal === "SHIFT_REQUIRED")
      fail("Sign in again to confirm the current shift before quoting.");
  }
  async function submit() {
    checkPaymentDraft();
    const amountPaise = paise(amount);
    const verify = async () => {
      if (paused || await restricted()) {
        pause(true);
        throw Error(pauseWarning);
      }
      if (!Number.isSafeInteger(quote.totalPaise) || quote.totalPaise <= 0 ||
          quote.totalPaise > 1e12 || !(Date.now() < Date.parse(quote.expiresAt))) {
        show(null);
        cash("");
        throw Error("Quote unavailable or expired. Review the cart again and check any cash already collected.");
      }
      if (amountPaise < quote.totalPaise) throw Error("Collect full cash first.");
      if (!canSettleCash(quote.totalPaise, amountPaise)) throw Error(cashGuidance);
    };
    await verify();
    const summary = "Due " + money(quote.totalPaise) + " · Cash " + money(amountPaise) +
      " · Change " + money(amountPaise - quote.totalPaise);
    if (!(await confirmCounter("Confirm cash and handover", summary, "Complete"))) return;
    await verify();
    const req = {
      version: quote.version,
      key: Crypto.randomUUID(),
      totalPaise: quote.totalPaise,
      quotedGroups: checkoutPrices(quote.groups),
      lines: cart.map(({skuId,title,quantity})=>({skuId,title,quantity})),
      body: {
        saleIntentId: quote.intent,
        quoteId: quote.quoteId,
        shiftId: who.activeShiftId,
        handoverConfirmed: true,
        tenders: [{ kind: "CASH", amountPaise }],
      },
    };
    const entry = readMobilePayment(JSON.stringify(req));
    if (!entry.request) throw Error("Check the cart and payment details before continuing.");
    await persistPending(entry);
    await send(entry);
  }
  const label=(x:AllocationLine)=>(x.bagId?x.bagId+(x.opened?" opened":" sealed"):"Loose")+" · "+x.skuId+" "+x.title;
  const reportsValid = book && validPaymentReports(book,Date.now());
  const selected=book?.grant.state==="OPEN" ? book.grant.lines?.map((_,i)=>/^\d*$/.test(sold[i]??"")?Number(sold[i]||0):NaN) : undefined;
  let preview="";
  if(book?.grant.lines && selected){
    try{
      const cart=basket(book.grant.lines,selected);
      const discount=cart.groups.reduce((n,g)=>n+(g.pricing?.discountPaise??0),0);
      preview="Due "+money(cart.totalPaise)+" · Set savings "+money(discount)+
        (cart.counterDiscount?.discountPaise ? " · Loose savings "+money(cart.counterDiscount.discountPaise) : "")+
        (countableCash(cart.totalPaise) ? "" : " · "+cashGuidance)+
        (cart.opening.size?" · Confirm handover from "+[...cart.opening].join(", "):"");
    }catch(e:any){preview=e.message}
  }
  const recordOffline = () => run(async () => {
    if (!book || !who) return;
    checkPaymentDraft();
    if (!selected && !/^\d+$/.test(qty)) throw Error("Check the number of copies.");
    const quantity = selected ?? Number(qty);
    const tender = paise(offlineCash);
    const intent = Crypto.randomUUID();
    const prepare = () => prepareCash(book, quantity, tender, Date.now(), intent);
    // Validate the frozen prices, quantities and cash before any handover prompt.
    const sale = prepare().latest!;
    await verifyAllocation(book);
    if (Date.now() >= Date.parse(book.grant.expiresAt)) throw Error("Lease expired. Sync the previous receipts.");
    const change = tender - sale.totalPaise;
    const summary = [
      preview || "Due " + money(sale.totalPaise),
      "Copies " + sale.quantity,
      "Cash " + money(tender),
      "Change " + money(change),
    ].join(" · ");
    // Keep the same counter lock through dismissal. A second tap cannot stage
    // another sale from the same stock and sequence number.
    const accepted = await confirmCounter("Confirm offline cash and handover", summary, "Confirm cash and handover");
    if (!accepted) return;
    await verifyAllocation(book);
    const next = prepare();
    await checkpoint(SecureStore, next);
    await saveBook(who, next);
    ledger(next);
    units("1");
    setSold({});
    setCounts({});
    setSeals({});
    setOfflineCash("");
    note("Offline receipt saved. Change " + money(change) + ". Sync before closing the shift.");
  });
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f7f7ef" }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 15, padding: 22, paddingTop: 46 }}
      >
        <Text style={{ fontSize: 26, fontWeight: "bold", color: "#113e32" }}>
          Navin Bharati Book House
        </Text>
        <Text>Counter · Cash · Online or leased offline stock</Text>
        {paused && <Text accessibilityRole="alert" style={{color:"#922d19"}}>{pauseWarning}</Text>}
        {busy && <Text>Working…</Text>}
        {!!error && (
          <Text accessibilityRole="alert" style={{ color: "#922d19" }}>
            {error}
          </Text>
        )}
        <View style={{ gap: 14 }} pointerEvents={busy ? "none" : "auto"}>
          {!who ? (
            <>
              <Field name="Staff ID" value={user} set={login} />
              <Button text="Resume offline with biometrics" press={()=>run(resume)}/>
              <Field name="Password" value={pass} set={password} secret />
              <Field name="Authenticator code" value={otp} set={code} />
              <Button
                text="Sign in"
                press={() =>
                  run(async () => {
                    if(!store.current)store.current=await vault();
                    const deviceSecret=await SecureStore.getItemAsync("device_secret");
                    if(!deviceSecret || !/^[0-9a-f]{64}$/.test(deviceSecret))throw Error("Device key needs recovery.");
                    const w = await api("login", {
                      body: {
                        userId: user,
                        password: pass,
                        deviceSecret,
                        ...(otp ? { otp } : {}),
                      },
                    });
                    if (w.role !== "CASHIER" || !w.token)
                      throw Error("Use the staff website for this account.");
                    const row = await store.current.getFirstAsync<{
                      request: string;
                    }>("select request from pending where owner=?", owner(w));
                    hold(row ? readReturn(row.request) ?? readMobilePayment(row.request) : null);
                    password("");
                    code("");
                    set(w);
                    await loadOffline(w);
                  })
                }
              />
            </>
          ) : (
            <>
              <Text>
                {who.userId} · {who.locations[0]} ·{" "}
                {who.activeShiftId || "No shift"}
              </Text>
              {who.local ? <Text>Offline restart · Online checkout unavailable</Text> : pending && "service" in pending ? (
                <>
                  <Text accessibilityRole="alert">Check the original return. Do not pay, collect cash or exchange goods again.</Text>
                  {pending.service ? <>
                    <Text selectable>{pending.service.op === "refund"
                      ? "Invoice " + pending.service.body.invoiceId
                      : "Return " + pending.service.id}</Text>
                    <Button text="Recover return or exchange" press={() => run(() => sendReturn(pending, true))} />
                  </> : <Text>Cannot read the saved return. Preserve this phone for a supervisor.</Text>}
                </>
              ) : pending ? (
                <>
                  {pending.request && pending.refusal ? <>
                    <Text accessibilityRole="alert">Sale declined ({pending.refusal}). Return the full tender of {money(pending.request.body.tenders[0].amountPaise)} and retain the books. Ask a supervisor if anything is missing.</Text>
                    <Button text="Confirm cash returned" press={() => run(acknowledgeReturn)} />
                  </> : pending.request ? <>
                    <Text>Check the original payment. Do not take money again.</Text>
                    <Button text="Recover original sale" press={() => run(() => send(pending))} />
                  </> : <Text accessibilityRole="alert">Cannot read the saved payment. Preserve this phone and ask a supervisor to verify the last receipt. Do not collect again.</Text>}
                </>
              ) : returnNotice ? (
                <>
                  <Text selectable accessibilityRole="alert">{returnNotice}</Text>
                  <Button text="Back to counter" press={() => { setReturnNotice(""); fail(""); }} />
                </>
              ) : !who.activeShiftId ? (
                <>
                  <Field name="Opening cash (₹)" value={amount} set={cash} />
                  <Button
                    text="Open shift"
                    press={() =>
                      run(async () => {
                        const x = await api("openShift", {
                          body: {
                            deviceId: who.deviceId,
                            locationId: who.locations[0],
                            openingCashPaise: paise(amount),
                          },
                        });
                        const nextWho = { ...who, activeShiftId: x.shiftId };
                        set(nextWho);
                        cash("");
                        await loadOffline(nextWho);
                      })
                    }
                  />
                </>
              ) : receipt ? (
                <>
                  <Text>
                    Invoice {receipt.invoiceNumber} · {receipt.paymentStatus}
                  </Text>
                  {receipt.groups
                    .flatMap((g: any) => g.items)
                    .map((p: any) => (
                      <Text key={p.skuId}>
                        {p.title} × {p.quantity}
                      </Text>
                    ))}
                  <Text>
                    Total {money(receipt.totalPaise)} · Change{" "}
                    {money(receipt.changePaise)}
                  </Text>
                  <Button text="Print receipt copy" press={()=>run(async()=>{await Print.printAsync({html:receiptHTML(receipt)})})}/>
                  <Button text="Share receipt PDF" press={()=>Alert.alert("Share receipt?","Confirm the customer's destination in the system share sheet.",[
                    {text:"Cancel",style:"cancel"},
                    {text:"Choose destination",onPress:()=>run(async()=>{
                      if(!await Sharing.isAvailableAsync())throw Error("Sharing unavailable. Use Print.");
                      const {uri}=await Print.printToFileAsync({html:receiptHTML(receipt)});
                      try{await Sharing.shareAsync(uri,{mimeType:"application/pdf",dialogTitle:"Send receipt copy"})}
                      finally{const file=new File(uri);if(file.exists)file.delete()}
                    })}
                  ])}/>
                  <Button text="Next sale" press={() => bill(null)} />
                </>
              ) : (
                <>
                  {!quote && !priceRequest && (
                    <>
                      {!who.local&&<CounterService key={who.activeShiftId} api={api} run={run} money={money} submitReturn={submitReturn}/>}
                      <Scan label="Scan product barcode" onCode={code => run(() => searchProducts(code, undefined, true))} />
                      <Field name="SKU or title" value={query} set={changeSearch} />
                      <Button text="Search" press={() => run(() => searchProducts(query))} />
                    </>
                  )}
                  {cart.map((p) => (
                    <View key={p.skuId}>
                      <Text>
                        {p.skuId} · {p.title} × {p.quantity}
                      </Text>
                      {!quote && !priceRequest && (
                        <Button
                          text={"Remove " + p.skuId}
                          press={() => {
                            if (cart.length === 1) revisit(null);
                            edit(current => current.filter(x => x.skuId !== p.skuId));
                          }}
                        />
                      )}
                    </View>
                  ))}
                  {priceRequest ? (
                    <>
                      <Text accessibilityRole="alert">Price review unconfirmed. Check the same cart before taking payment.</Text>
                      <Button text="Retry price review" press={() => run(reviewSale)} />
                    </>
                  ) : quote ? (
                    <>
                      <Text>Due {money(quote.totalPaise)}</Text>
                      {!countableCash(quote.totalPaise) && <Text accessibilityRole="alert">{cashGuidance}</Text>}
                      <Field
                        name="Cash received (₹)"
                        value={amount}
                        set={cash}
                      />
                      <Button
                        text="Confirm cash and handover"
                        press={() => run(submit)}
                      />
                      <Button text="Edit" press={() => {cash("");show(null)}} />
                    </>
                  ) : (
                    <>
                      {!!cart.length && <Button text="Review sale" press={() => run(reviewSale)} />}
                      {items.map(p => {
                        const count = cart.find(x => x.skuId === p.skuId)?.quantity ?? 0;
                        const label = p.skuId + " · " + p.title + " · " + money(p.pricePaise) +
                          " · " + p.available + " available";
                        if (count >= Math.min(100000,p.available) || (!count && cart.length >= 100))
                          return <Text key={p.skuId}>{label} · {p.available === 0 ? "Out of stock"
                            : count ? "Quantity limit reached" : "100 titles already selected"}</Text>;
                        return <Button key={p.skuId}
                          text={(p.suggestion ? "Similar name · check SKU · " : "") + "Add " + label}
                          press={() => addProduct(p)} />;
                      })}
                      {(page.next || page.previous.length > 0) && (
                        <View style={{gap: 8}}>
                          <Text accessibilityLiveRegion="polite">Page {page.previous.length + 1} · {items.length} results</Text>
                          {!!page.previous.length && <Button text="Previous products" press={() => run(() =>
                            searchProducts(query, {cursor: page.previous[page.previous.length - 1], previous: page.previous.slice(0,-1)}))} />}
                          {!!page.next && <Button text="More products" press={() => run(() =>
                            searchProducts(query, {cursor: page.next!, previous: [...page.previous,page.cursor]}))} />}
                        </View>
                      )}
                    </>
                  )}
                </>
              )}
              {who.role === "CASHIER" && who.activeShiftId && !pending && (
                <>
                  <Text style={{ fontWeight: "bold", fontSize: 18 }}>
                    Offline cash
                  </Text>
                  {!who.local && book?.grant.state==="OPEN" && !book.closing && <Button text="Enable biometric restart on this phone" press={()=>run(enableRestart)}/>}
                  {!!offlineNote && (
                    <Text accessibilityLiveRegion="polite">{offlineNote}</Text>
                  )}
                  {!!syncedAt && <Text>Last checked {syncedAt}</Text>}
                  <Button text={history.length?"Hide synced receipts":"Show last 20 synced offline receipts"}
                    press={()=>run(async()=>{
                      if(history.length) return setHistory([]);
                      const rows=await store.current!.getAllAsync<{receipt:string}>(
                        "select receipt from offline_ack where owner=? order by rowid desc limit 20",owner(who));
                      setHistory(rows.map(r=>JSON.parse(r.receipt)));
                      if(!rows.length) note("No synced receipts saved on this device yet.");
                    })}/>
                  {history.map(r=><Text key={r.receiptId}>Paid · {r.offlineNumber} · Invoice {r.invoiceNumber} · {money(r.totalPaise)} · Change {money(r.changePaise)}</Text>)}
                  {book && (
                    <View>
                      {book.grant.state === "OPEN" ? (
                        <>
                          <Text>
                            {book.grant.lines ? book.grant.lines.length+' lines' : book.grant.title+' ('+book.grant.skuId+')'} ·{" "}
                            {book.grant.remaining} of {book.grant.quantity} leased
                            copies left · Receipt range {book.grant.id}-1 to -{book.grant.quantity}
                          </Text>
                          {book.grant.lines?.map((x,i)=><Text key={i}>{label(x)} · {x.remaining}/{x.quantity}</Text>)}
                          <Text>
                            {Date.parse(book.grant.expiresAt) <= Date.now()
                              ? "Lease expired. Connect to return unused copies."
                              : "Use before " +
                                new Date(book.grant.expiresAt).toLocaleTimeString(
                                  "en-IN",
                                )}
                          </Text>
                        </>
                      ) : (
                        <Text>
                          {book.grant.state === "QUARANTINED"
                            ? "Offline allocation paused. Receipts are saved for administrator review."
                            : "No open offline allocation."}
                        </Text>
                      )}
                    </View>
                  )}
                  {!!book?.claims?.length && <View>
                    <Text>Unverified UPI reports · No handover or repeat collection</Text>
                    {!reportsValid && <Text accessibilityRole="alert">Keep this phone for review. A saved report needs attention.</Text>}
                    {reportsValid && book.claims.map(c=><Text selectable key={c.claimId}>{c.claimId} · ending {c.reference.slice(-4)} · {money(c.amountPaise)}</Text>)}
                    {reportsValid && !who.local&&<Button text="Upload payment reports" press={()=>run(()=>syncReports(who))}/>}
                  </View>}
                  {!!book?.pending.length && (
                    <View>
                      <Text>Unsent offline receipts</Text>
                      {book.grant.state === "OPEN" && book.pending.map((e) => (
                        <Text key={e.sequence}>
                          Offline receipt {book.grant.id}-{e.sequence} · {e.quantity}{" "}
                          copies · {e.quantities?.map((n,i)=>n?n+" × "+book.grant.lines![i].skuId+(book.grant.lines![i].bagId?" ("+book.grant.lines![i].bagId+")":""):"").filter(Boolean).join(", ")} · Total {money(e.totalPaise)} · Cash{" "}
                          {money(e.tenderPaise)} · Change{" "}
                          {money(e.tenderPaise - e.totalPaise)} · Pending sync
                        </Text>
                      ))}
                      <Text selectable>Recovery record · Keep private and show only to the assigned supervisor. {JSON.stringify(book.pending)}</Text>
                      {!who.local && book.grant.state === "OPEN" && <Button
                        text="Sync offline receipts"
                        press={() => run(() => syncOffline(who))}
                      />}
                    </View>
                  )}
                  {book?.grant.state === "OPEN" && (
                    <View>
                      {!book.closing && book.grant.remaining>0 && <>
                      {book.grant.lines ? <>
                        <Scan label="Scan allocated SKU or bag" onCode={code=>{
                          setOfflineCash("");
                          const scanned=scanLeased(book.grant.lines!,sold,code);
                          setSold(scanned);
                          setOfflineCash("");
                        }}/>
                        <Text>Enter copies to hand over. Leave unused lines blank. A partial sale opens the bag and keeps leftover copies on this device.</Text>
                        {book.grant.lines.map((x,i)=>x.remaining>0 && <Field key={i}
                          name={label(x)+" · "+x.remaining+" left · "+money(x.pricePaise)}
                          value={sold[i]??""} set={v=>{setOfflineCash("");setSold({...sold,[i]:v})}}/>)}
                        <Text accessibilityLiveRegion="polite">{preview}</Text>
                      </> : <Field name="Offline quantity" value={qty} set={value=>{setOfflineCash("");units(value)}} />}
                      <Text>Already attempted UPI? Record a report only. Do not scan a new code or hand over goods.</Text>
                      <Field name="12-digit UPI transaction number" value={utr} set={v=>{setOfflineCash("");cash("");setUtr(v)}}/>
                      <Field name="Claimed amount (₹)" value={claimed} set={v=>{setOfflineCash("");cash("");setClaimed(v)}}/>
                      <Button text="Report unverified UPI" press={()=>run(reportPayment)}/>
                      <Field
                        name="Offline cash received (₹)"
                        value={offlineCash}
                        set={setOfflineCash}
                      />
                      <Button
                        text="Record offline sale"
                        press={recordOffline}
                      />
                      </>}
                      {!who.local && !book.claims?.length && !book.pending.length && (<>
                        {!book.closing && (book.grant.lines?book.grant.lines.map((x,i,lines)=>{
                          if(x.bagId&&!x.opened){
                            if(lines.findIndex(y=>y.bagId===x.bagId)!==i) return null;
                            return <View key={i} style={{gap:8}}>
                              <Text>Return only intact bags. Keep a damaged bag aside and ask a supervisor to inspect it.</Text>
                              <Field name={"Confirm intact bag ID · "+x.bagId} value={counts[i]??""} set={v=>setCounts({...counts,[i]:v})}/>
                              <Field name="Separate security seal · leave blank only if none was issued" secret
                                value={seals[i]??""} set={v=>setSeals({...seals,[i]:v})}/>
                            </View>;
                          }
                          return <Field key={i} name={"Count including zero · "+label(x)} value={counts[i]??""} set={v=>setCounts({...counts,[i]:v})}/>;
                        }):<Field name="Count unused copies, including zero" value={count} set={countStock}/>)}
                        <Button
                          text={book.closing ? "Retry stock return" : "Confirm count and close allocation"}
                          press={() =>
                            run(async () => {
                              if (!book) return;
                              checkPaymentDraft();
                              const counted=book.grant.lines?.map((x,i,lines)=>book.closing?x.remaining:x.bagId&&!x.opened?(counts[lines.findIndex(y=>y.bagId===x.bagId)]?.trim()===x.bagId?x.remaining:NaN):/^\d+$/.test(counts[i]??"")?Number(counts[i]):NaN)??(book.closing ? book.grant.remaining : /^\d+$/.test(count) ? Number(count) : NaN);
                              const observations=book.grant.lines?.flatMap((x,i,lines)=>{
                                if(!x.bagId||x.opened||lines.findIndex(y=>y.bagId===x.bagId)!==i)return [];
                                const seal=seals[i]?.trim();
                                return [{bagId:counts[i]?.trim()??"",intact:true as const,...(seal?{seal}:{})}];
                              });
                              const returning=startReturn(book,counted,Crypto.randomUUID(),observations);
                              await saveBook(who,returning);
                              ledger(returning);
                              let next: Ledger;
                              try {
                                const reply = await api("returnOffline", {
                                key:returning.closing,
                                id: book.grant.id,
                                body: {
                                  shiftId: book.grant.shiftId,
                                  sequence: book.grant.nextSequence,
                                  remaining: book.grant.remaining,counts:Array.isArray(counted)?counted:undefined,
                                  returnedBags:returning.returnedBags,
                                  countConfirmed: true,
                                },
                                });
                                next = confirmOfflineReturn(returning, reply);
                              } catch(e:any) {
                                // A lost reply must retry the exact original request. Only a
                                // definite refusal permits a fresh observation on the handset.
                                if(!e.retryable && ((e.status===409 && ["WRONG_SECURITY_SEAL","CHECK_EVERY_INTACT_BAG","COUNT_MISMATCH"].includes(e.code))
                                  || (e.status===422 && e.code==="INVALID_INPUT"))) {
                                  const open={...returning,closing:undefined,returnedBags:undefined};
                                  await saveBook(who,open);
                                  ledger(open);
                                  setCounts({});setSeals({});countStock("");
                                  throw Error("Return refused. Stock remains reserved. Check counts, bag IDs and the separate security seals, or ask a supervisor to inspect.");
                                }
                                throw e;
                              }
                              await saveBook(who, next);
                              ledger(next);
                              countStock("");setCounts({});setSeals({});
                              note("Allocation closed. Unused copies returned.");
                            })
                          }
                        />
                      </>)}
                    </View>
                  )}
                  {(!book ||
                    (book.grant.state === "CLOSED" && !book.claims?.length && !book.pending.length)) && (
                    <View>
                      {reservation ? <>
                        <Text accessibilityLiveRegion="polite">
                          {reservation.issued
                            ? "Reservation recorded. Check the current balance before handing over books."
                            : "Waiting for confirmation. Keep these copies aside until the reservation is verified."}
                        </Text>
                        {draft.map((x,i)=><Text key={i}>{x.bagId ?? x.quantity+" × "+x.skuId}</Text>)}
                        <Button text={reservation.issued ? "Check reserved stock" : "Retry this reservation"}
                          press={() => run(reserveOffline)} />
                      </> : <>
                      <Text>Add loose products and up to 10 sealed bags. Reserve up to 100 copies in total.</Text>
                      {draft.map((x,i)=><Button key={i} text={"Remove "+(x.bagId?"bag "+x.bagId:x.quantity+" × "+x.skuId)}
                        press={()=>setDraft(draft.filter((_,j)=>j!==i))}/>)}
                      <Scan label="Scan stock ID for reservation" onCode={pick}/>
                      <Field name="SKU or sealed bag ID" value={sku} set={pick}/>
                      <Field name="Loose copies" value={qty} set={units}/>
                      {[false,true].map(bag=><Button key={String(bag)} text={bag?"Add sealed bag":"Add loose product"} press={()=>{
                        const id=sku.trim();
                        if(!/^[\w.-]{1,100}$/.test(id)||draft.some(x=>(bag?x.bagId:x.skuId)===id))
                          return fail("Enter a valid new ID.");
                        if(!bag&&(!/^\d+$/.test(qty)||Number(qty)<1||Number(qty)>100))
                          return fail("Enter 1 to 100 loose copies.");
                        setDraft([...draft,bag?{bagId:id}:{skuId:id,quantity:Number(qty)}]);
                        pick("");units("1");fail("");
                      }}/>)}
                      <Button text="Reserve offline stock" press={() => run(reserveOffline)} />
                      </>}
                    </View>
                  )}
                </>
              )}
              <Button
                text="Sign out"
                press={() =>
                  run(async () => {
                    try {
                      const abort=new AbortController();
                      const timeout=setTimeout(()=>abort.abort(),8000);
                      const [local,remote]=await Promise.allSettled([
                        forgetCounter(SecureStore),who.local?Promise.resolve():api("logout",{signal:abort.signal})
                      ]).finally(()=>clearTimeout(timeout));
                      if(local.status==="rejected")throw Error("Restart access may still be enabled. Secure this phone and contact a supervisor.");
                      if(remote.status==="rejected")throw Error("Local session cleared. Server sign-out was not confirmed.");
                    } finally {
                      const open=store.current;
                      store.current=null;
                      set(null);
                      login("");password("");code("");setUtr("");setClaimed("");
                      cash("");
                      bill(null);
                      edit([]);
                      changeSearch("");
                      show(null);
                      hold(null);
                      setReturnNotice("");
                      revisit(null);
                      setPriceRequest(null);
                      ledger(null);setHistory([]);setDraft([]);setReservation(null);setCounts({});setSeals({});setSold({});
                      setOfflineCash("");
                      countStock("");
                      note("");
                      synced("");
                      pick("");
                      units("1");
                      if(open)await open.closeAsync().catch(()=>{});
                    }
                  })
                }
              />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
