import assert from "node:assert/strict";
import {connect} from "node:tls";

// Probe both leaf certificates with normal CA and hostname verification.
export async function certificateSignals(staffHost,guestHost,port=443){
  assert.notEqual(staffHost,guestHost);
  const results=await Promise.all([staffHost,guestHost].map(async(host,i)=>{
    assert(/^[a-z0-9.-]+\.[a-z]+$/.test(host));
    const expires=await new Promise((resolve,reject)=>{
      const socket=connect({host,port,servername:host,rejectUnauthorized:true});
      const timer=setTimeout(()=>socket.destroy(Error("TLS timeout")),6000);
      socket.once("secureConnect",()=>{
        const cert=socket.getPeerCertificate();
        resolve(Date.parse(cert.valid_to));
        socket.destroy();
      });
      socket.once("error",reject);
      socket.once("close",()=>{clearTimeout(timer);reject(Error("TLS closed"));});
    });
    assert(Number.isFinite(expires));
    return expires-Date.now()<=14*86400000?(i===0?"staff_certificate_due":"guest_certificate_due"):null;
  }));
  return results.filter(Boolean);
}

// A homepage alone does not demonstrate that API traffic reaches the right
// service. These probes never create sessions or submit customer data.
export async function checkIngress(staffHost,guestHost,port=443){
  assert.notEqual(staffHost,guestHost);
  for(const host of [staffHost,guestHost]){
    assert(/^[a-z0-9.-]+\.[a-z]+$/.test(host));
    const origin="https://"+host+(port===443?"":":"+port);
    const probe=async(path,status)=>{
      const res=await fetch(origin+path,{redirect:"error",signal:AbortSignal.timeout(8000)});
      assert.equal(res.status,status,"Unexpected response at "+host+path);
      assert.match(res.headers.get("strict-transport-security")??"",/max-age=[1-9]/i);
      assert.match(res.headers.get("x-content-type-options")??"",/nosniff/i);
      assert.match(res.headers.get("cache-control")??"",/no-store/i);
      assert(!res.headers.has("set-cookie"),"Unexpected session on public probe");
      return res;
    };
    const home=await probe("/",200);
    assert.match(home.headers.get("content-security-policy")??"",/frame-ancestors 'none'/);
    assert.match(home.headers.get("content-type")??"",/text\/html/);
    assert.match(await home.text(),/__NEXT_DATA__/);
    const api=await probe(host===staffHost?"/api/v1/me":"/api/v1/guest/orders/fixture",401);
    assert.equal((await api.json()).code,"UNAUTHENTICATED");
  }
}
