import {restartLedger,type Ledger,type RestartTicket} from "./offline.ts";

export const counterSchema=[
  "CREATE TABLE IF NOT EXISTS pending(owner TEXT PRIMARY KEY, request TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS offline(owner TEXT PRIMARY KEY, book TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS offline_ack(owner TEXT NOT NULL, number TEXT NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY(owner,number))",
  "CREATE TABLE IF NOT EXISTS declined_checkout(owner TEXT NOT NULL, command TEXT PRIMARY KEY, reason TEXT NOT NULL, returned INTEGER NOT NULL, recorded TEXT DEFAULT CURRENT_TIMESTAMP)",
];
export const removeRefusal="delete from pending where owner=? and request=?";
export const recordReturn="insert into declined_checkout(owner,command,reason,returned) values(?,?,?,?)";
export const writeLedger="insert into offline(owner,book) values(?,?) on conflict(owner) do update set book=excluded.book";
export const saveReceipt="insert into offline_ack(owner,number,receipt) values(?,?,?) on conflict(owner,number) do nothing";
export const protection={requireAuthentication:true,authenticationPrompt:"Unlock assigned offline counter",keychainService:"nbbh_restart_v1"};

type DeviceStore={
  canUseBiometricAuthentication():boolean;
  getItemAsync(key:string,options?:typeof protection):Promise<string|null>;
  setItemAsync(key:string,value:string,options?:typeof protection):Promise<void>;
  deleteItemAsync(key:string,options?:typeof protection):Promise<void>;
};
export async function rememberCounter(store:DeviceStore,base:string,userId:string,book:Ledger){
  const g=book.grant;
  if(!store.canUseBiometricAuthentication()||book.closing||g.state!=="OPEN"||
     !(Date.now()>=Date.parse(g.issuedAt)&&Date.now()<Date.parse(g.expiresAt)))
    throw Error("Check device biometrics and the active allocation before enabling restart.");
  const ticket:RestartTicket={base,userId,deviceId:g.deviceId,shiftId:g.shiftId,locationId:g.locationId,grantId:g.id,expiresAt:g.expiresAt};
  // An interrupted enrolment must not enable a previous ticket with a new cursor.
  await store.deleteItemAsync("offline_cursor");
  await store.setItemAsync("offline_restart",JSON.stringify(ticket),protection);
  await checkpoint(store,book);
}
export async function checkpoint(store:DeviceStore,b:Ledger){
  await store.setItemAsync("offline_cursor",JSON.stringify({id:b.grant.id,sequence:b.grant.nextSequence,time:Date.now()}));
}
export async function forgetCounter(store:DeviceStore){
  await store.deleteItemAsync("offline_cursor");
  await store.deleteItemAsync("offline_restart",protection);
}
export async function unlockCounter(store:DeviceStore,base:string,user:string,
  read:(owner:string)=>Promise<Ledger|null>){
  if(!user.trim())throw Error("Enter your staff ID to resume.");
  if(!store.canUseBiometricAuthentication())throw Error("Biometrics unavailable. Sign in online.");
  const raw=await store.getItemAsync("offline_restart",protection);
  const cursor=await store.getItemAsync("offline_cursor");
  if(!raw||!cursor)throw Error("Sign in online to enable restart for this allocation.");
  const t:RestartTicket=JSON.parse(raw);
  if(t.userId!==user||t.base!==base||!t.deviceId)throw Error("Use the assigned counter identity.");
  const b=await read([base,user,t.deviceId].join(":"));
  if(!b)throw Error("Connect to recover the outstanding sale first.");
  const saved=restartLedger(t,base,user,b,JSON.parse(cursor),Date.now());
  return {saved,session:{userId:user,activeShiftId:t.shiftId,role:"CASHIER",deviceId:t.deviceId,locations:[t.locationId],local:true}};
}
