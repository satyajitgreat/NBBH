import assert from "node:assert/strict";
import { test } from "node:test";
import { checkIngress, checkEcsIngress } from "../scripts/check-ingress.mjs";

const staff = "staff.example.invalid", guest = "guest.example.invalid";

function fixture(t, change = () => {}, ecs = false) {
  return t.mock.method(globalThis, "fetch", (url, options) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    const site = hostname === staff ? "staff" : "guest";
    const response = {
      status: 200,
      headers: {
        "strict-transport-security": "max-age=86400",
        "x-content-type-options": "nosniff, nosniff",
        "cache-control": "private, no-store",
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'; object-src 'none'",
        "content-type": "text/html; charset=UTF-8",
      },
      body: '<!DOCTYPE html><html lang="en" data-nbbh-site="' + site + '"><script id="__NEXT_DATA__"></script></html>',
    };
    if (pathname === "/metrics" || pathname === "/version") {
      response.status = 404;
    } else if (pathname !== "/") {
      assert.ok(["/api/v1/me","/api/v1/guest/orders/fixture"].includes(pathname));
      response.status = pathname === (hostname === staff ? "/api/v1/me" : "/api/v1/guest/orders/fixture") ? 401 : ecs ? 404 : 403;
      response.body = JSON.stringify({code: response.status === 403 ? "HOST" : "UNAUTHENTICATED"});
      response.headers["content-type"] = "application/json";
    }
    change(response, hostname, pathname);
    return new Response(response.body, response);
  });
}

test("both sites, both anonymous APIs and all private routes are checked", async t => {
  const request = fixture(t);
  await checkIngress(staff, guest);
  assert.equal(request.mock.callCount(), 10);
});

for (const [label, change] of [
  ["customer served staff site", r => r.body = r.body.replace("guest", "staff")],
  ["unmarked site", r => r.body = "__NEXT_DATA__"],
  ["short HSTS", r => r.headers["strict-transport-security"] = "max-age=1"],
  ["invalid cache directive", r => r.headers["cache-control"] = "x-no-store"],
  ["invalid MIME protection", r => r.headers["x-content-type-options"] = "notnosniff"],
  ["invalid frame protection", r => r.headers["content-security-policy"] = "x-frame-ancestors 'none'"],
  ["wrong media type", r => r.headers["content-type"] = "text/htmlx"],
  ["unexpected cookie", r => r.headers["set-cookie"] = "session=fixture"],
  ["wrong anonymous code", (r, path) => { if (path.startsWith("/api")) r.body = "{}"; }],
  ["staff API on guest", (r,path) => { if(path==="/api/v1/me")r.status=401; }],
  ["unrelated denial", (r,path) => { if(path==="/api/v1/me")r.body='{"code":"SCOPE"}'; }],
  ["wrong API type", (r,path) => { if(path.startsWith("/api"))r.headers["content-type"]="text/html"; }],
  ["private route cookie", (r,path) => { if(path==="/metrics")r.headers["set-cookie"]="fixture=1"; }],
  ["public metrics", (r, path) => { if (path === "/metrics") r.status = 200; }],
  ["public version", (r, path) => { if (path === "/version") r.status = 200; }],
]) {
  test("ingress rejects " + label, async t => {
    fixture(t, (response, host, path) => {
      if (host === guest) change(response, path);
    });
    await assert.rejects(checkIngress(staff, guest), assert.AssertionError);
  });
}

test("guest orders cannot be served through the staff site", async t => {
  fixture(t,(r,h,p)=>{ if(h===staff && p.startsWith("/api/v1/guest/"))r.status=200; });
  await assert.rejects(checkIngress(staff,guest), assert.AssertionError);
});

test("ECS checks the site markers, direct APIs and both cross-site denials", async t => {
  const request = fixture(t, (r, host, path) => {
    delete r.headers["strict-transport-security"];
    if (path === "/") delete r.headers["cache-control"];
  }, true);
  await checkEcsIngress(staff, guest);
  assert.equal(request.mock.callCount(), 10);
});

for (const [label, host, path, change] of [
  ["swapped home", staff, "/", r => r.body = r.body.replace("staff", "guest")],
  ["guest API on staff", staff, "/api/v1/guest/orders/fixture", r => r.status = 401],
  ["staff API on guest", guest, "/api/v1/me", r => r.status = 401],
  ["cacheable API", staff, "/api/v1/me", r => delete r.headers["cache-control"]],
  ["public metrics", guest, "/metrics", r => r.status = 200],
]) {
  test("ECS rejects " + label, async t => {
    fixture(t, (r, h, p) => { if (h === host && p === path) change(r); }, true);
    await assert.rejects(checkEcsIngress(staff, guest), assert.AssertionError);
  });
}
