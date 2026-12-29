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
import {counterPaise as paise,recoverCheckout} from "../../packages/checkout-recovery";
import {CounterService} from "./CounterService";
import {Scan} from "./Scan";
import {counterRestriction,receiptHTML,scanLeased,matchesCounterScan} from "../../packages/mobile-tools";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {File} from "expo-file-system";
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { call, Operation, Options } from "../../packages/api-client";
import {counterKeys,counterSchema,removeRefusal,recordReturn,writeLedger,saveReceipt,checkpoint,rememberCounter,forgetCounter,unlockCounter} from "../../packages/counter-store";
import { queueClaim, acknowledgeClaim, basket, AllocationLine, prepareCash, acknowledge, Ledger, startReturn, refreshAllocation, reconnectLedger } from "../../packages/offline";
// Only a running development server may default to the Android emulator.
const base = process.env.EXPO_PUBLIC_API || (__DEV__ ? "http://10.0.2.2:4100" : "");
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
    [items, load] = useState<any[]>([]),
    [cart, edit] = useState<any[]>([]),
    [quote, show] = useState<any>(),
    [pending, hold] = useState<any>(),
    [receipt, bill] = useState<any>(),
    [otp, code] = useState(""),
    [book, ledger] = useState<Ledger | null>(null),
    [offlineNote, note] = useState(""),
    [syncedAt, synced] = useState(""),
    [sku, pick] = useState(""),
    [qty, units] = useState("1"),
    [count, countStock] = useState(""),
    [history,setHistory]=useState<any[]>([]),
    [draft,setDraft]=useState<{skuId?:string;quantity?:number;bagId?:string}[]>([]),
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
      }else fail(e.message);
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
  async function enableRestart(){
    if(!book||who.local||book.closing||book.grant.state!=="OPEN")return;
    if(!SecureStore.canUseBiometricAuthentication()) throw Error("Set up device biometrics first. Online sign-in remains available.");
    const status=await api("offlineStatus");
    const checked=refreshAllocation(book,status.grant);
    if(checked?.grant.state!=="OPEN" || checked.grant.id!==book.grant.id || Date.now()>=Date.parse(book.grant.expiresAt))
      throw Error("Refresh this allocation before enabling restart.");
    await rememberCounter(SecureStore,base,who.userId,book);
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
      const status=await call("deviceCheck",{base,newId:()=>Crypto.randomUUID(),body:{grantId:b.grant.id,deviceSecret}});
      if(status.active===true)return b;
    }catch(e){
      if(e instanceof TypeError && /network request failed|failed to fetch/i.test(e.message)) return b;
      throw e;
    }
    const blocked={...b,grant:{...b.grant,state:"QUARANTINED"}};
    await saveBook({userId:user,deviceId:b.grant.deviceId},blocked);
    return blocked;
  }
  async function resume(){
    const {saved,session:w}=await unlockCounter(SecureStore,base,user,async assigned=>{
      store.current??=await vault(true);
      const row=await store.current.getFirstAsync<{book:string}>("select book from offline where owner=?",assigned);
      if(!row || await store.current.getFirstAsync("select owner from pending where owner=?",assigned))return null;
      return JSON.parse(row.book);
    });
    const b=saved.grant.state==="OPEN"?await checkLease(saved):saved;
    await checkpoint(SecureStore,b);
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
      if (b && (e.status || b.grant.shiftId!==w.activeShiftId))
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
    ledger(b);
    if (b) await saveBook(w, b);
  }
  async function syncReports(w:any){
    if(!book||w.local)throw Error("Sign in online to upload reports.");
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
      current = acknowledge(current, result);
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
    await saveBook(w,current);
    ledger(current);
    synced(new Date().toLocaleTimeString("en-IN"));
    note("Synced offline receipts: " + numbers.join(", "));
  }
  async function send(req: any) {
    const {receipt:result,refusal}=await recoverCheckout(
      ()=>api("command",{id:req.key}),()=>api("checkout",req));
    if(refusal){
      const rejected={...req,refusal};
      await store.current!.runAsync("update pending set request=? where owner=?",JSON.stringify(rejected),owner(who));
      hold(rejected);
      return;
    }
    if(!result)throw Error("Sale status unknown. Recover the original sale.");
    await store.current!.runAsync(
      "delete from pending where owner=?",
      owner(who),
    );
    bill(result);
    cash("");
    show(null);
    edit([]);
    load([]);
    hold(null);
  }
  async function acknowledgeReturn(){
    const req=pending;
    if(!req?.refusal)return;
    // Keep both writes on the already keyed SQLCipher connection under run's UI lock.
    const tx=store.current!;
    await tx.withTransactionAsync(async ()=>{
      const removed=await tx.runAsync(removeRefusal,owner(who),JSON.stringify(req));
      if(removed.changes!==1)throw Error("Reopen the counter to check the sale.");
      await tx.runAsync(recordReturn,
        owner(who),req.key,req.refusal,req.body.tenders[0].amountPaise);
    });
    edit(req.lines??cart);show(null);cash("");hold(null);
    if(req.body.shiftId!==who.activeShiftId||req.refusal==="SHIFT_REQUIRED")
      fail("Sign in again to confirm the current shift before quoting.");
  }
  async function submit() {
    if(await restricted()){pause(true);throw Error(pauseWarning)}
    const amountPaise = paise(amount);
    if (!amountPaise || amountPaise < quote.totalPaise) throw Error("Collect full cash first.");
    const req = {
      lines:cart,
      version: quote.version,
      key: Crypto.randomUUID(),
      body: {
        saleIntentId: quote.intent,
        quoteId: quote.quoteId,
        shiftId: who.activeShiftId,
        handoverConfirmed: true,
        tenders: [{ kind: "CASH", amountPaise }],
      },
    };
    await store.current!.runAsync(
      "insert into pending values(?,?)",
      owner(who),
      JSON.stringify(req),
    );
    hold(req);
    await send(req);
  }
  const label=(x:AllocationLine)=>(x.bagId?x.bagId+(x.opened?" opened":" sealed"):"Loose")+" · "+x.skuId+" "+x.title;
  const selected=book?.grant.lines?.map((_,i)=>/^\d*$/.test(sold[i]??"")?Number(sold[i]||0):NaN);
  let preview="";
  if(book?.grant.lines && selected){
    try{
      const cart=basket(book.grant.lines,selected);
      const discount=cart.groups.reduce((n,g)=>n+(g.pricing?.discountPaise??0),0);
      preview="Due "+money(cart.totalPaise)+" · Set savings "+money(discount)+
        (cart.opening.size?" · Confirm handover from "+[...cart.opening].join(", "):"");
    }catch(e:any){preview=e.message}
  }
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
                    hold(row ? JSON.parse(row.request) : null);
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
              {who.local ? <Text>Offline restart · Online checkout unavailable</Text> : pending?.refusal ? (
                <>
                  <Text>Sale declined ({pending.refusal}). Return the full cash tender of {money(pending.body.tenders[0].amountPaise)} and retain the goods. Ask a supervisor if anything is missing.</Text>
                  <Button text="Confirm cash returned" press={()=>Alert.alert("Cash returned and goods accounted for?",
                    "This records the cash return on this device. Review a fresh quote before collecting again.",
                    [{text:"Cancel"},{text:"Confirm",onPress:()=>run(acknowledgeReturn)}])}/>
                </>
              ) : pending ? (
                <>
                  <Text>Check status before taking money again.</Text>
                  <Button
                    text="Recover original sale"
                    press={() => run(() => send(pending))}
                  />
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
                  {!quote && (
                    <>
                      {!who.local&&<CounterService key={who.activeShiftId} api={api} run={run} money={money}/>}
                      <Scan label="Scan product barcode" onCode={code=>{term(code);load([]);run(async()=>{
                        const result=await api("products",{query:{locationId:who.locations[0],q:code}});
                        const exact=result.items.filter((p:any)=>matchesCounterScan(p,code));
                        if(!exact.length)throw Error("No exact barcode match. Check the code or search manually.");
                        load(exact);
                      })}}/>
                      <Field name="SKU or title" value={query} set={term} />
                      <Button
                        text="Search"
                        press={() =>
                          run(async () => {
                            const x = await api("products", {
                              query: { locationId: who.locations[0], q: query },
                            });
                            load(x.items);
                            if (!x.items.length) fail("No matching titles");
                          })
                        }
                      />
                    </>
                  )}
                  {cart.map((p) => (
                    <View key={p.skuId}>
                      <Text>
                        {p.title} × {p.quantity}
                      </Text>
                      {!quote && (
                        <Button
                          text="Remove"
                          press={() => edit(cart.filter((i) => i !== p))}
                        />
                      )}
                    </View>
                  ))}
                  {quote ? (
                    <>
                      <Text>Due {money(quote.totalPaise)}</Text>
                      <Field
                        name="Cash received (₹)"
                        value={amount}
                        set={cash}
                      />
                      <Button
                        text="Confirm cash and handover"
                        press={() =>
                          paused ? Alert.alert(pauseWarning) : Alert.alert(
                            "Confirm cash and handover",
                            money(quote.totalPaise),
                            [
                              { text: "Cancel" },
                              { text: "Complete", onPress: () => run(submit) },
                            ],
                          )
                        }
                      />
                      <Button text="Edit" press={() => {cash("");show(null)}} />
                    </>
                  ) : (
                    <>
                      {!!cart.length && (
                        <Button
                          text="Review sale"
                          press={() =>
                            run(async () => {
                              const intent = Crypto.randomUUID();
                              show({
                                ...(await api("quote", {
                                  body: {
                                    saleIntentId: intent,
                                    shiftId: who.activeShiftId,
                                    cartRevision: 1,
                                    fulfilmentMode: "IMMEDIATE",
                                    groups: [
                                      {
                                        groupId: "G1",
                                        items: cart.map(
                                          ({ skuId, quantity }) => ({
                                            skuId,
                                            quantity,
                                            disposition: "HAND_OVER",
                                          }),
                                        ),
                                      },
                                    ],
                                  },
                                })),
                                intent,
                              });
                            })
                          }
                        />
                      )}
                      {items.map((p) => (
                        <Button
                          key={p.skuId}
                          text={
                            (p.suggestion ? "Similar name · check " + p.skuId + " · " : "") + p.title +
                            " · " +
                            money(p.pricePaise) +
                            " · " +
                            p.available +
                            " available"
                          }
                          press={() =>
                            edit([
                              ...cart.filter((i) => i.skuId !== p.skuId),
                              {
                                ...p,
                                quantity:
                                  1 +
                                  (cart.find((i) => i.skuId === p.skuId)
                                    ?.quantity || 0),
                              },
                            ])
                          }
                        />
                      ))}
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
                            ? "Offline allocation quarantined. Administrator review required; receipts are kept."
                            : "No open offline allocation."}
                        </Text>
                      )}
                    </View>
                  )}
                  {!!book?.claims?.length && <View>
                    <Text>Unverified UPI reports · No handover or repeat collection</Text>
                    {book.claims.map(c=><Text selectable key={c.claimId}>{c.claimId} · ending {c.reference.slice(-4)} · {money(c.amountPaise)}</Text>)}
                    {!who.local&&<Button text="Upload payment reports" press={()=>run(()=>syncReports(who))}/>}
                  </View>}
                  {!!book?.pending.length && (
                    <View>
                      <Text>Unsent offline receipts</Text>
                      {book.pending.map((e) => (
                        <Text key={e.sequence}>
                          Offline receipt {book.grant.id}-{e.sequence} · {e.quantity}{" "}
                          copies · {e.quantities?.map((n,i)=>n?n+" × "+book.grant.lines![i].skuId+(book.grant.lines![i].bagId?" ("+book.grant.lines![i].bagId+")":""):"").filter(Boolean).join(", ")} · Total {money(e.totalPaise)} · Cash{" "}
                          {money(e.tenderPaise)} · Change{" "}
                          {money(e.tenderPaise - e.totalPaise)} · Pending sync
                        </Text>
                      ))}
                      <Text selectable>Recovery record · Keep private and show only to the assigned supervisor. {JSON.stringify(book.pending)}</Text>
                      {!who.local && <Button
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
                          const quantities=scanLeased(book.grant.lines!,sold,code);
                          setOfflineCash("");setSold(quantities);
                        }}/>
                        <Text>Enter copies to hand over. Leave unused lines blank. A partial sale opens the bag and keeps leftover copies on this device.</Text>
                        {book.grant.lines.map((x,i)=>x.remaining>0 && <Field key={i}
                          name={label(x)+" · "+x.remaining+" left · "+money(x.pricePaise)}
                          value={sold[i]??""} set={v=>{setOfflineCash("");setSold({...sold,[i]:v})}}/>)}
                        <Text accessibilityLiveRegion="polite">{preview}</Text>
                      </> : <Field name="Offline quantity" value={qty} set={value=>{setOfflineCash("");units(value)}} />}
                      <Text>Already attempted UPI? Record a report only. Do not scan a new code or hand over goods.</Text>
                      <Field name="12-digit UPI transaction number" value={utr} set={setUtr}/>
                      <Field name="Claimed amount (₹)" value={claimed} set={setClaimed}/>
                      <Button text="Report unverified UPI" press={()=>Alert.alert("No goods released?", "Keep goods aside. This records an unverified report only. Do not collect again.",[
                        {text:"Cancel",style:"cancel"},
                        {text:"Confirm no handover",onPress:()=>run(async()=>{
                          const checked=await checkLease(book);
                          const next=queueClaim(checked,utr.trim(),paise(claimed),Date.now(),Crypto.randomUUID());
                          await saveBook(who,next);ledger(next);
                          setUtr("");setClaimed("");setSold({});setOfflineCash("");units("");
                          note("Unverified. Upload the report when online. No sale or receipt was created.");
                        })}
                      ])}/>
                      <Field
                        name="Offline cash received (₹)"
                        value={offlineCash}
                        set={setOfflineCash}
                      />
                      <Button
                        text="Record offline sale"
                        press={() => run(async()=>{
                          if(paused)throw Error(pauseWarning);
                          const checked=await checkLease(book);
                          if(checked.grant.state!=="OPEN"){
                            ledger(checked);
                            throw Error("Allocation paused. Keep goods aside for review.");
                          }
                          if(!selected&&!/^\d+$/.test(qty))throw Error("Enter a whole number of copies.");
                          const intent=Crypto.randomUUID(),tender=paise(offlineCash);
                          const due=prepareCash(checked,selected??Number(qty),tender,Date.now(),intent).latest!.totalPaise;
                          Alert.alert("Confirm offline cash and handover",
                          (preview || "Due "+money(due))+" · Cash "+money(tender)+" · Change "+money(tender-due),
                          [{text:"Cancel",style:"cancel"},{text:"Cash received and books handed over",onPress:() =>
                          run(async () => {
                            if (!book) return;
                            if(Date.now()>=Date.parse(book.grant.expiresAt))
                              throw Error("Lease expired. Sign in online to sync the previous receipts.");
                            const checked=await checkLease(book);
                            if(checked.grant.state!=="OPEN"){
                              ledger(checked);
                              throw Error("Allocation paused or no longer active. Keep the original receipts for review.");
                            }
                            const next = prepareCash(
                              book,
                              selected??Number(qty),
                              tender,
                              Date.now(),
                              intent,
                            );
                            await checkpoint(SecureStore,next);
                            await saveBook(who, next);
                            ledger(next);
                            units("1");
                            setSold({});setCounts({});setSeals({});setOfflineCash("");
                            note(
                              "Offline receipt saved. Sync before closing the shift.",
                            );
                          })}]);
                        })}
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
                              const counted=book.grant.lines?.map((x,i,lines)=>book.closing?x.remaining:x.bagId&&!x.opened?(counts[lines.findIndex(y=>y.bagId===x.bagId)]?.trim()===x.bagId?x.remaining:NaN):/^\d+$/.test(counts[i]??"")?Number(counts[i]):NaN)??(book.closing ? book.grant.remaining : /^\d+$/.test(count) ? Number(count) : NaN);
                              const observations=book.grant.lines?.flatMap((x,i,lines)=>{
                                if(!x.bagId||x.opened||lines.findIndex(y=>y.bagId===x.bagId)!==i)return [];
                                const seal=seals[i]?.trim();
                                return [{bagId:counts[i]?.trim()??"",intact:true as const,...(seal?{seal}:{})}];
                              });
                              const returning=startReturn(book,counted,Crypto.randomUUID(),observations);
                              await saveBook(who,returning);
                              ledger(returning);
                              try {
                                await api("returnOffline", {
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
                              } catch(e:any) {
                                // A lost reply must retry the exact original request. Only a
                                // definite refusal permits a fresh observation on the handset.
                                if(["WRONG_SECURITY_SEAL","CHECK_EVERY_INTACT_BAG","COUNT_MISMATCH"].includes(e.code)
                                  || (e.status===422 && e.code==="INVALID_INPUT")) {
                                  const open={...returning,closing:undefined,returnedBags:undefined};
                                  await saveBook(who,open);
                                  ledger(open);
                                  setCounts({});setSeals({});countStock("");
                                  throw Error("Return refused. Stock remains reserved. Check counts, bag IDs and the separate security seals, or ask a supervisor to inspect.");
                                }
                                throw e;
                              }
                              const next: Ledger = {
                                ...book,
                                returnedBags:undefined,
                                grant: {
                                  ...book.grant,
                                  state: "CLOSED",
                                  remaining: 0,
                                },
                                closing: "CLOSED",
                              };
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
                      <Text>Add loose products and sealed bags. Reserve up to 100 copies in total.</Text>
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
                      <Button text="Reserve offline stock" press={()=>run(async()=>{
                            if(!draft.length || sku.trim()) throw Error("Add each item to the list before reserving.");
                            const grant = await api("allocateOffline", {body:{
                              shiftId:who.activeShiftId,
                              loose:draft.filter(x=>x.skuId),bagIds:draft.filter(x=>x.bagId).map(x=>x.bagId)
                            }});
                            setDraft([]);setSold({});setCounts({});setSeals({});
                            setOfflineCash("");setUtr("");setClaimed("");countStock("");
                            const next: Ledger = { grant, pending: [] };
                            await saveBook(who, next);
                            ledger(next);
                            pick("");
                            units("1");
                            synced(new Date().toLocaleTimeString("en-IN"));
                            note(
                              "Reserved offline stock until " +
                                new Date(grant.expiresAt).toLocaleTimeString(
                                  "en-IN",
                                ),
                            );
                          })
                        }
                      />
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
                      cash("");
                      bill(null);
                      edit([]);
                      term("");
                      show(null);
                      hold(null);
                      load([]);
                      setUtr("");setClaimed("");
                      ledger(null);setHistory([]);setDraft([]);setCounts({});setSeals({});setSold({});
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
