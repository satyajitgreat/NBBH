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
export function checkIngress(staffHost,guestHost,port=443){
  return probeSites(staffHost,guestHost,port,false);
}

// The ECS listener sends APIs directly to the service. Caddy adds HSTS
// and no-store to static pages only in the separate proxy deployment.
export function checkEcsIngress(staffHost,guestHost){
  return probeSites(staffHost,guestHost,443,true);
}

async function probeSites(staffHost,guestHost,port,ecs){
  assert.notEqual(staffHost,guestHost);
  const results=await Promise.allSettled([staffHost,guestHost].map(async host=>{
    assert(/^[a-z0-9.-]+\.[a-z]+$/.test(host));
    const origin="https://"+host+(port===443?"":":"+port);
    const probe=async(path,status)=>{
      const res=await fetch(origin+path,{redirect:"error",signal:AbortSignal.timeout(8000)});
      assert.equal(res.status,status,"Unexpected response at "+host+path);
      if(!ecs)assert.match(res.headers.get("strict-transport-security")??"",/^max-age=86400$/i);
      assert.match(res.headers.get("x-content-type-options")??"",/^nosniff(?:,\s*nosniff)*$/i);
      if(!ecs||path!=="/")assert.match(res.headers.get("cache-control")??"",/(?:^|,)\s*no-store\s*(?:,|$)/i);
      assert(!res.headers.has("set-cookie"),"Unexpected session on public probe");
      return res;
    };
    const home=await probe("/",200);
    assert.match(home.headers.get("content-security-policy")??"",/(?:^|;)\s*frame-ancestors 'none'\s*(?:;|$)/);
    assert.match(home.headers.get("content-type")??"",/^text\/html(?:;|$)/i);
    const html=await home.text();
    assert.match(html,/__NEXT_DATA__/);
    // Both Next sites can serve healthy HTML even when their upstreams are swapped.
    const site=html.match(/<html\b[^>]*?\sdata-nbbh-site="([^"]+)"/i)?.[1];
    assert.equal(site,host===staffHost?"staff":"guest","Unexpected web application at "+host);
    const api=await probe(host===staffHost?"/api/v1/me":"/api/v1/guest/orders/fixture",401);
    const expectError = async (response, code) => {
      assert.match(response.headers.get("content-type") ?? "", /^application\/json(?:;|$)/i);
      assert.equal((await response.json()).code,code);
    };
    await expectError(api,"UNAUTHENTICATED");
    const deniedPaths=["/metrics","/version"];
    // The ECS listener denies cross-site routes itself. Caddy forwards the
    // original Host, so the API must reject it before authentication.
    const other=host===staffHost?"/api/v1/guest/orders/fixture":"/api/v1/me";
    if(ecs)deniedPaths.push(other);
    else await expectError(await probe(other,403),"HOST");
    await Promise.all(deniedPaths.map(async path=>{
      const denied=await fetch(origin+path,{redirect:"error",signal:AbortSignal.timeout(8000)});
      await denied.body?.cancel();
      assert(!denied.headers.has('set-cookie'), 'Unexpected session on denied route');
      assert.equal(denied.status,404,"Private probe exposed at "+host+path);
    }));
  }));
  for(const result of results)if(result.status==="rejected")throw result.reason;
}
