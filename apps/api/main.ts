import { permit,gate } from "./gate.js";
import { build } from "./build.js";
import { compatible } from "./readiness.js";
import { directProbe,recorder,resources } from "./telemetry.js";
const traffic=recorder();
import {serviceBacklog} from "./backlog.js";
import {guestChanges} from "./guestChanges.js";
import {guestAccess} from "./guestAccess.js";
import {payee} from "./payee.js";
import {paymentScope} from "./paymentRegister.js";
import { paymentCases } from "./paymentCases.js";
import {attribution} from "./attribution.js";
import {saleCosts} from "./saleCosts.js";
import {tradeLinks} from "./tradeLinks.js";
import {commissionControl} from "./commissionControl.js";
import {schoolProfit} from "./profit.js";
import {schoolRegister} from "./schoolRegister.js";
import { sendSchoolCopy } from "./printQuotation.js";
import { saveSchoolCopy, savedSchoolCopies, readSchoolCopy } from "./schoolCopy.js";
import { simulateQuotation } from "./quotation.js";
import {shiftControl} from "./shiftControl.js";
import {custody} from "./custody.js";
import {costOps,costing} from "./costing.js";
import { activate, authenticate, staff, throttle, verifySession } from "./identity.js";
import { offline } from "./offline.js";
import { pickup, pickupOps } from "./pickup.js";
import { responses } from "../../packages/contracts/responses.js";
import {sampleOps,samples} from "./samples.js";
import {sealCounts,sealOps} from "./sealCounts.js";
import {adjustments,adjustmentOps} from "./adjustments.js";
import {packing,packingOps} from "./packing.js";
import {deliveries,deliveryOps} from "./deliveries.js";
import {returnOps,returnInventory} from "./returns.js";
import {curriculum,curriculumOps} from "./curriculum.js";
import {suppliers,supplierOps} from "./suppliers.js";
import { inspection,inspectionOps } from "./inspection.js";
import { stockDesk, deskOps } from "./stock.js";
import { requisition } from "./requisition.js";
import { workOrders,workOps } from "./workOrders.js";
import {taskGuide} from "./taskGuide.js";
import {seasonalReport} from "./seasonal.js";
import {statement,archive} from "./partyStatement.js";
import {financialBooks} from "./books.js";
import {accountingOps,accounting} from "./accounting.js";
import {financeOps,finance} from "./finance.js";
import { actionOps, customerActions } from "./customerActions.js";
import { settlementOps, settlements } from "./settlements.js";
import {routeCheck} from "./routeChecks.js";
import {routeAgreement} from "./routeAgreements.js";
import {collectionChange} from "./collectionChanges.js";
import {dock,dockOps} from "./dock.js";
import {schoolFulfilment} from "./fulfilment.js";
import {routeOps,schoolRoutes} from "./schoolRoutes.js";
import {setupOps,schoolSetup} from "./schoolSetup.js";
import {schoolWorkflow} from "./workflow.js";
import trainingWorkflow from "./training/eastern-carrier.json" with { type: "json" };
import trainingReport from "./training/reconciliation.json" with { type: "json" };
import { trade } from "./trade.js";
import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { Request, Response } from "express";
import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { routes } from "../../packages/contracts/index.js";
import { hosted, pool, releaseConnection, sql, uuid, secret, digest, check } from "./core.js";
import { sales } from "./sales.js";
import { orders } from "./orders.js";
import {controls} from "./control.js";
import { bank, bankOps } from "./bank.js";
import { office, sendFile } from "./office.js";
@Module({})
class ApiModule {}
const app = await NestFactory.create(ApiModule, { logger: ["error", "warn"] });
const server = app.getHttpAdapter().getInstance();
if (hosted) {
  server.set("trust proxy", 1);
}
server.disable("x-powered-by");
import {claims} from "./claims.js";
import { admission } from "./admission.js";
const newGuest = admission(hosted ? 4 : 8, 200, 8000);
const sensitiveOps=new Set(["restoreToFamily","replaceRestoreSecret","proof","refundProof","payGuestRefund","handover","recover","inspectPickup","inspectFamilyPickup","issuePickup","replacePickup","cancelPickup"]);
const documentOps=new Set(["paymentExcel","guestReceipt","stationReceipt","returnVoucher","guestBill","pdf", "excel","profitExcel","schoolExcel","financialExcel","settlementExcel","creditPickExcel","challanExcel","creditQuoteExcel","packingSlipExcel","requisitionPdf","requisitionExcel","purchasePdf","purchaseExcel"]);
const limits = new Map<string, number>();
setInterval(() => limits.clear(), 60000).unref();
const paths = Object.entries(routes).map(
  ([op, [group, path, roles, schema, versioned]]) => ({
    op,
    group,
    roles,
    schema,
    versioned,
    pattern: new RegExp(
      "^/api/v1/" +
        path.replaceAll(".", "\\.").replace("{id}", "([a-zA-Z0-9_.-]+)") +
        "$",
    ),
  }),
);
async function handler(req: Request, res: Response) {
  const rid = req.get("X-Request-ID") || uuid();
  res.set({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Request-ID": rid,
  });
  if(req.path==="/metrics" || req.path==="/version"){
    if(!directProbe(req))return res.sendStatus(404);
    if(req.path==="/version")return res.json(build);
    return res.type("text/plain").send(traffic.report()+await resources(pool));
  }
  if (req.path === "/livez") return res.json({ live: true });
  if (req.path === "/readyz") {
    try {
      if(!await compatible(pool,hosted))return res.sendStatus(503);
      return res.json({ ready: true });
    } catch {
      return res.sendStatus(503);
    }
  }
  const match = paths.find(
    (r) =>
      r.pattern.test(req.path) && req.method === (r.schema ? "POST" : "GET"),
  );
  if (!match)
    return res.status(404).json({
      code: "NOT_FOUND",
      message: "Unknown operation",
      requestId: rid,
      retryable: false,
    });
  const { op, group, roles, schema, versioned, pattern } = match;
  traffic.watch(op,res);
  const guest =
    ["A16", "A17", "A18"].includes(group) &&
    !["A17"].includes(group) &&
    ["GUEST", "PUBLIC"].includes(roles);
  const cookie = guest ? "guest" : "staff";
  const id = pattern.exec(req.path)?.[1] || "",
    key = req.get("Idempotency-Key") || "",
    v = Number(req.get("If-Match"));
  let a: any = {},
    c,
    ref = id || key;
  let leaveQueue: undefined | (() => void);
  const audit = () => [a.uid, a.role, a.loc, a.device, a.shift, op, ref, rid];
  try {
    const origin = req.get("Origin");
    const expectedHost = guest ? process.env.GUEST_HOST : process.env.STAFF_HOST;
    if (hosted) check(req.get("Host") === expectedHost, "HOST", 403);
    const token =
      req.get("Authorization")?.replace(/^Bearer /, "") ||
      req.headers.cookie
        ?.split("; ")
        .find((x) => x.startsWith(cookie + "="))
        ?.slice(cookie.length + 1) ||
      "";
    if (origin || (!req.get("Authorization") && schema && token))
      check(
        hosted ? origin === "https://" + expectedHost : ["127.0.0.1", "localhost"].some(
          (host) =>
            origin === "http://" + host + ":" + (guest ? "4102" : "4101"),
        ),
        "ORIGIN",
        403,
      );
    const limiter = [req.ip, op, roles === "PUBLIC" ? "" : digest(token)].join(
      ":",
    );
    const n = (limits.get(limiter) || 0) + 1;
    limits.set(limiter, n);
    check(
      n <=
        (sensitiveOps.has(op)
          ? 15
          : op === "login"
            ? 150
            : 600),
      "RATE_LIMIT",
      429,
    );
    if (schema)
      check(
        /^[a-zA-Z0-9_.-]{1,100}$/.test(key) &&
          req.get("X-Request-ID") &&
          req.is("application/json"),
        "HEADERS_REQUIRED",
        422,
      );
    const b: any = schema ? schema.parse(req.body) : {};
    if (versioned)
      check(Number.isSafeInteger(v) && v > 0, "STALE_VERSION", 412);
    const reportQuery={...req.query};
    if(documentOps.has(op)) delete reportQuery.lang;
    if(documentOps.has(op) && req.query.lang!==undefined)
      check(typeof req.query.lang==="string" && ["en","hi","bn"].includes(req.query.lang),"INVALID_PRINT_LANGUAGE",422);
    if(op==="guestSession")leaveQueue=await newGuest();
    c = await pool.connect();
    const db = sql(c),
      { one, all } = db;
    // Persist sensitive operation limits independently of the business transaction.
    // Recoveries follow the order across session changes and service restarts.
    if(sensitiveOps.has(op)){
      const scope=op==="recover"?String(b.id).toLowerCase():digest(token);
      await throttle(db,"sensitive:"+op+":"+scope,15,60);
    }
    if(op==='stepUp')await throttle(db,'step:'+digest(token));
    if (op === "activate" || (op==="login" && (hosted || b.otp || b.deviceSecret))) {
      await throttle(db,op==="login" ? "account:"+b.userId : "activate:"+req.ip);
    }
    await all(
      // Product reads use the same snapshot for staff authorization and stock.
      // No queued row lock or mutable business data on a cashier lookup.
      ["saveSchoolQuotation","statementArchive","freezeStatement","verifyStatement","partyStatement","products","paymentExcel","gateStatus","controlDesk","dockDesk","schoolFulfilment","schoolWorkflow","deliveryDesk","returnInventory","routeChecks","routeAgreements","collectionDesk","saleCosts","tradeSchools","schoolDirectory","schoolProfit","profitExcel","accountingDesk","attributionDesk","schoolRegister","schoolExcel","excel","financialExcel","settlementExcel","creditPickExcel","challanExcel","creditQuoteExcel","packingSlipExcel","requisitionPdf","requisitionExcel","purchasePdf","purchaseExcel","supplierDesk","editionHistory","stockHistory","packingDesk","supplyPlan","supplierBank","dockDesk","schoolFulfilment","schoolRoutes","schoolSetup","checkImport","publisherDirectory","schoolWorkflow","deliveryDesk","returnInventory","routeChecks","routeAgreements","collectionDesk","saleCosts","tradeSchools","schoolDirectory","schoolProfit","accountingDesk","attributionDesk","familyRegister","familyReport"].includes(op) ? "begin isolation level repeatable read" : "begin",
    );
    let result: any;
    let sessionCookie: string | undefined;
    const session = async (uid: string) => {
      const raw = secret();
      await all(
        "insert into sessions values($1,$2,now()+interval '8 hours')",
        digest(raw),
        uid,
      );
      if(a.verified) await all("insert into staff_sessions(hash,binding) values($1,$2)",digest(raw),a.binding);
      sessionCookie=raw;
      return raw;
    };
    const me = () => ({
      userId: a.uid,
      role: a.role,
      locations: [a.loc],
      activeShiftId: a.shift ?? null,
      deviceId: a.device,
      permissions: paths
        .filter((x) => x.roles.split(" ").includes(a.role))
        .map((x) => x.op),
    });
    if(op==="activate"||op==="recover")await permit(db,op,b);
    // Retire the previous family session only if replacement succeeds.
    if(token&&(op==="guestSession"||op==="recover"))
      await all("delete from sessions s using users u where s.hash=$1 and s.uid=u.uid and u.role='GUEST'",digest(token));
    if(op==="deviceCheck"){
      const row=await one(`select 1 from offline_grants g join staff_identity i using(uid) join users u using(uid)
        join shifts s on s.id=g.shift where g.id=$1 and g.state='OPEN' and g.expires>now()
        and s.closed is null and i.binding=$2 and i.revoked_at is null and u.active and exists(select from service_gate where singleton and mode='OPEN')`,b.grantId,digest(b.deviceSecret));
      result={active:!!row};
    } else if (op==="activate") {
      a=await activate(db,b);
      ref=a.uid;
      result={activated:true,userId:a.uid};
    } else if (op==="guestSession") {
      sessionCookie=secret();
      a=await one(`with visitor as (
        insert into users(uid,role,loc,device,password) values($1,'GUEST','guest','browser','')
        returning uid,role,loc,device
      ), issued as (
        insert into sessions(hash,uid,expires) select $2,uid,now()+interval '8 hours' from visitor returning uid
      ) select * from visitor join issued using(uid)`,uuid(),digest(sessionCookie));
      result={...me(),...(!origin?{token:sessionCookie}:{})};
    } else if (op === "login" || op === "recover") {
      if (op === "login") {
        const identity=await authenticate(db,b);
        if(identity) a=identity;
        else {
        check(!hosted && !(await one("select 1 from staff_identity where uid=$1",b.userId)),"SIGN_IN_FAILED",401);
        a =
          (await one(
            "select * from users where uid=$1 and active and role<>$2",
            b.userId,
            "GUEST",
          )) ?? {};
        const hash = (await promisify(scrypt)(
          b.password,
          b.userId,
          32,
        )) as Buffer;
        check(
          a.password && timingSafeEqual(hash, Buffer.from(a.password, "hex")),
          "SIGN_IN_FAILED",
          401,
        );
        }
      } else {
        const uid = uuid();
        a = await one(
          "insert into users values($1,'GUEST','guest','browser','') returning *",
          uid,
        );
        if (op === "recover") {
          const o = await one(
            "update orders set owner=$1,secret=$2,proof=null,version=version+1,assisted_until=null where id=$3 and secret=$4 and not (detail ? 'accessHold') and (assisted_until is null or assisted_until>clock_timestamp()) returning *",
            uid,
            digest(key + uid),
            b.id,
            digest(b.secret),
          );
          check(o, "INVALID_RECOVERY", 403);
          if(o.assisted_request)await all("insert into guest_access_redemptions(request) values($1)",o.assisted_request);
          await all("insert into outbox(loc,op,resource,actor) values($1,'recover',$2,$3)",o.event,b.id,uid);
          const rotated = secret();
          await all(
            "update orders set secret=$2,assisted_request=null where id=$1",
            b.id,
            digest(rotated),
          );
          result = {
            ...(await orders(db, "track", a, {}, b.id, 0)),
            secret: rotated,
          };
        }
      }
      if(a.role!=="GUEST")a.shift = (
        await one(
          "select id from shifts where uid=$1 and closed is null",
          a.uid,
        )
      )?.id;
      const raw = await session(a.uid);
      result = { ...(result ?? me()), ...(!origin ? { token: raw } : {}) };
    } else {
      if (roles !== "PUBLIC") {
        a =
          (await one(
            "select u.uid,u.role,u.device,u.loc,ss.authenticated,ss.binding is not null and ss.binding=i.binding as paired from users u join sessions s using(uid) left join staff_sessions ss on ss.hash=s.hash left join staff_identity i on i.uid=u.uid where s.hash=$1 and s.expires>now() and active and (i.uid is null or (ss.hash is not null and i.revoked_at is null))" + (op==="products"?"":" for share of u"),
            digest(token),
          )) ?? {};
        check(a.uid, "UNAUTHENTICATED", 401);
        if(hosted && !guest) check(a.authenticated,"INVITATION_REQUIRED",401);
        if(a.role==="ADMIN" && schema && op!=="staffGuide" && op!=="logout" && op!=="stepUp" && (hosted || a.authenticated))
          check(a.authenticated && Date.now()-a.authenticated.getTime()<300000,"FRESH_MFA_REQUIRED",403);
        if(["allocateOffline","offlineStatus","syncOffline","returnOffline"].includes(op))
          check(a.paired,"PAIRED_DEVICE_REQUIRED",403);
        check(roles.split(" ").includes(a.role), "FORBIDDEN", 403);
        if (a.role === "CASHIER" && (schema || op==="payeeStatus" || op === "cashDesk" || op === "heldCarts" || op === "me" || op === "offlineStatus"))
          a.shift = (
            await one(
              "select id from shifts where uid=$1 and closed is null" +
                (schema ? " for update" : ""),
              a.uid,
            )
          )?.id;
      }
      if(op==="simulateQuotation"){
        // An authenticated calculation, not an ERP command. Audit the access
        // without persisting the proposed terms, result or an outbox event.
        result=await simulateQuotation(db,b);
      }else if(op==="staffGuide"||op==="guestGuide"){
        ref="guide";
        result=await taskGuide(b.phrase,op==="guestGuide",me().permissions,a.loc);
        ref=result.intent;
      }else{
      const fingerprint = digest(JSON.stringify([op, id, v, op==='stepUp'?digest(token):b]));
      if (schema) {
        await all("select pg_advisory_xact_lock(hashtextextended($1,0))", key);
        const prev = await one("select * from commands where key=$1", key);
        if (prev) {
          check(
            prev.uid === a.uid && prev.role === a.role && prev.loc === a.loc,
            "FORBIDDEN",
            403,
          );
          if (a.role === "GUEST")
            check(
              await one(
                "select 1 from orders where id=$1 and owner=$2 for share",
                prev.result.id,
                a.uid,
              ),
              "FORBIDDEN",
              403,
            );
          check(prev.digest === fingerprint, "KEY_REUSED");
          result = prev.result;
        }
      }
      if (!result) {
        if(schema)await permit(db,op,b);
        if(op==="saveSchoolQuotation")result=await saveSchoolCopy(db,a.uid,b);
        else if(op==="schoolQuotations")result=await savedSchoolCopies(db,req.query);
        else if(op==="schoolQuotationPdf")result=await readSchoolCopy(db,id,req.query);
        else if(op==="counterMode"||op==="schoolMode"){
          result=await one("select mode from service_gate where singleton");
          check(result,"GATE_UNAVAILABLE",503);
          res.set("Cache-Control","no-store");
        }else if(op==="gateStatus"||op==="changeGate")result=await gate(db,op,a.uid,id,v,b);
        else if(op==="stepUp") result=await verifySession(db,a.uid,digest(token),b.otp);
        else if(op==="serviceBacklog")result=await serviceBacklog(db);
        else if (["guestAccessDesk","holdGuestAccess","reviewGuestAccess"].includes(op))result=await guestAccess(db,op,a.uid,id,b);
        else if (["payeeDesk","proposePayee","decidePayee","clearPayeeHold","verifyPayee","payeeStatus"].includes(op))result=await payee(db,op,a,id,b);
        else if(["claimDesk","recordClaim","proposeClaim","decideClaim"].includes(op)) result=await claims(db,op,a,id,b,v,key);
        else if(op==="paymentExcel"){
          const range=paymentScope(reportQuery);
          const data=await paymentCases(db,"paymentDesk",a.uid,id,b);
          result={...data,range,stamp:(await one("select transaction_timestamp() as stamp")).stamp};
        }
        else if (["paymentDesk","openPaymentCase","decidePaymentCase"].includes(op))result=await paymentCases(db,op,a.uid,id,b);
        else if (["controlDesk","requestSweep","proposeBatch","reviewBatch","reviewAlert"].includes(op))result=await controls(db,op,a.uid,b,id);
        else if (op === "me") result = me();
        else if (op === "logout" || op === "guestLogout") {
          await all("delete from sessions where hash=$1", digest(token));
          res.clearCookie(cookie, { path: "/api/v1" });
          result = { signedOut: true };
        } else if (["inviteStaff","staffAccess","manageStaff"].includes(op)) {
          result=await staff(db,op,a,b,id);
        } else if (["allocateOffline","offlineStatus","syncOffline","returnOffline","escalateOffline","resolveOffline","offlineReview","requestRecovery","decideRecovery"].includes(op)) {
          result=await offline(db,op,a,b,id,key);
        } else if (["correctDeposit","decideDepositCorrection","requestPayout","reviewPayout","finishPayout","investigateShift","signShift"].includes(op)) result=await shiftControl(db,op,a,b,id,v);
        else if (["depositCash","reviewDeposit","cashDesk","offerCash","signCash","recountCash"].includes(op)) result=await custody(db,op,a,b,id,v);
        else if (op==="previewGuestChange"||op==="confirmGuestChange")result=await guestChanges(db,op,a,b,id,v,key);
        else if (op==="guestUpdates") result=await sales(db,op,a,b,id,v,key,req.query);
        else if (["A16", "A17", "A18"].includes(group))
          result = await orders(db, op, a, b, id, v, req.query);
        else if (pickupOps.has(op)) result = await pickup(db, op, a, b, id, v);
        else if(op==="schoolFulfilment")result=await schoolFulfilment(db,a);
        else if(routeOps.has(op))result=await schoolRoutes(db,op,a.uid,b,id);
        else if(setupOps.has(op))result=await schoolSetup(db,op,a.uid,b,id);
        else if(deliveryOps.has(op))result=await deliveries(db,op,a,b,id);
        else if(returnOps.has(op))result=await returnInventory(db,op,a,b,id,v);
        else if(op==="schoolWorkflow")result=await schoolWorkflow(db,a);
        // Fixed synthetic capture. Never read or seed operational stock for a replay.
        else if(op==="trainingReplay")result={workflow:trainingWorkflow,report:trainingReport};
        else if(packingOps.has(op))result=await packing(db,op,a,b,id);
        else if(curriculumOps.has(op))result=await curriculum(db,op,a,b,id,v);
        else if(sampleOps.has(op))result=await samples(db,op,a,b,id,v);
        else if(sealOps.has(op))result=await sealCounts(db,op,a,b,id,v);
        else if(adjustmentOps.has(op))result=await adjustments(db,op,a,b,id,v);
        else if(bankOps.has(op))result=await bank(db,op,a.uid,b,id,v,req.query);
        else if(supplierOps.has(op))result=await suppliers(db,op,a,b,id,v);
        else if(inspectionOps.has(op))result=await inspection(db,op,a,b,id,v);
        else if (dockOps.has(op)) result = await dock(db, op, a, b, id, v);
        else if (deskOps.has(op)) result = await stockDesk(db, op, a, b, id, v);
        else if(["saleCosts","requestSaleCost","reviewSaleCost"].includes(op))result=await saleCosts(db,op,a.uid,b,id,v);
        else if(["tradeSchools","proposeTradeLink","reviewTradeLink"].includes(op))result=await tradeLinks(db,op,a.uid,b,id,v);
        else if(["changeCommission","decideCommissionChange","schoolDirectory","linkSchool","decideSchoolLink"].includes(op))result=await commissionControl(db,op,a.uid,b,id,v);
        else if(op==="schoolProfit"||op==="profitExcel")result=await schoolProfit(db,reportQuery,op==="profitExcel",op==="profitExcel" ? req.query.lang as "hi"|"bn"|"en"|undefined : "en");
        else if(op==="schoolRegister"||op==="schoolExcel")result=await schoolRegister(db,reportQuery,op==="schoolExcel");
        else if(op==="seasonalReport")result=await seasonalReport(db,req.query);
        else if(["statementArchive","freezeStatement","verifyStatement"].includes(op))result=await archive(db,op,a.uid,op==="statementArchive"?req.query:b);
        else if(op==="partyStatement")result=await statement(db,req.query);
        else if(op==="financialBooks"||op==="financialExcel")result=await financialBooks(db,reportQuery);
        else if(["attributionDesk","addCostBill","reviewCostBill","proposeCostPlan","reviewCostPlan"].includes(op))result=await attribution(db,op,a,b,id,v);
        else if(costOps.has(op))result=await costing(db,op,a,b,id,v);
        else if(accountingOps.has(op))result=await accounting(db,op,a,b,id,v);
        else if(financeOps.has(op))result=await finance(db,op,a,b,id,v);
        else if(actionOps.has(op))result=await customerActions(db,op,a,b,id,v);
        else if(settlementOps.has(op))result=await settlements(db,op,a,b,id,v);
        else if(workOps.has(op))result=await workOrders(db,op,a,b,id,v);
        else if (group==="A05"&&op.toLowerCase().includes("requisition"))result=await requisition(db,op,a,b,id,v);
        else if(["routeChecks","checkRepresentative","mapRoutePublisher","reviewRouteCheck"].includes(op))result=await routeCheck(db,op,a.uid,b,id,v);
        else if(["routeAgreements","proposeRouteTerms","reviewRouteTerms"].includes(op))result=await routeAgreement(db,op,a.uid,b,id,v);
        else if(["disputeRoute","resolveRoute","collectionDesk","declineCollection","reverseCollection","reviewCollectionReversal"].includes(op))result=await collectionChange(db,op,a.uid,b,id,v);
        else if (["A09", "A10"].includes(group))
          result = await trade(db, op, a, b, id, v);
        else if (
          [
            "report",
            "excel",
            "audit",
            "economics",
            "stage", "reviseImport", "importHistory", "checkImport", "publisherDirectory",
            "imports",
            "publish",
            "lookupReturn","proposePayoutProof","decidePayoutProof","returnHistory","returnVoucher","confirmReturnPayment","returnEligibility","refund","withdrawReturn","myExchanges","completeExchange","declineReturn",
            "requests",
            "authorize",
          ].includes(op)
        )
          result = await office(db, op, a, b, id, v);
        else result = await sales(db, op, a, b, id, v, key, req.query);
        if (schema) {
          ref = id || result.invoiceId || result.id || key;
          const { secret: omit, proof: omit2, ...safe } = result;
          await all(
            `with recorded as (
              insert into commands values($1,$2,$3,$4,$5,$6) returning uid
            ) insert into outbox(loc,op,resource,actor) select $7,$8,$9,uid from recorded`,
            key,a.uid,a.role,a.loc,fingerprint,safe,result.eventId || a.loc,op,ref,
          );
        }
      }
    }
    }
    if (responses[op]) {
      const parsed = responses[op].safeParse(
        JSON.parse(JSON.stringify(result)),
      );
      if (!parsed.success && process.env.APP_ENV==="test")
        console.error("Contract mismatch",op,parsed.error.issues.slice(0,3).map(i=>[i.path,i.code]));
      check(parsed.success, "RESPONSE_CONTRACT", 500);
      result = parsed.data;
    }
    if (schema || a.role === "ADMIN" || ["guestReceipt","stationReceipt","packingSlipExcel","purchasePdf","purchaseExcel"].includes(op))
      await all(
        "insert into audit(actor,role,loc,device,shift,op,ref,rid,outcome,reason) values($1,$2,$3,$4,$5,$6,$7,$8,'OK',$9)",
        ...audit(),
        b.reason,
      );
    await all("commit");
    if(sessionCookie)res.cookie(cookie,sessionCookie,{
      sameSite:"strict",httpOnly:true,secure:hosted,path:"/api/v1",maxAge:28800000,
    });
    if (op==="schoolQuotationPdf") return await sendSchoolCopy(result,res,req.query.download==="1");
    if (documentOps.has(op)) return await sendFile(op, result, res);
    if (schema || a.role==="ADMIN" || op==="guestCashHistory" || op==="returnHistory" || op==="lookupReturn" || op==="schoolFulfilment" || op==="schoolWorkflow" || op==="deliveryDesk" || op==="returnInventory" || result.proof || result.secret || pickupOps.has(op))
      res.set("Cache-Control", "no-store");
    return res.json({ ...result, requestId: rid, serverTime: new Date() });
  } catch (e: any) {
    if (c) {
      await c.query("rollback").catch(() => {});
      // Only validated, authenticated allocation failures reach this allowlist.
      // Never store the device secret, cash payload or raw exception.
      if (a.paired && ["syncOffline","returnOffline"].includes(op) &&
          ["GRANT_BLOCKED","SEQUENCE_MISMATCH","COUNT_MISMATCH","CLOCK_OR_LEASE_INVALID",
           "ALLOCATION_EXCEEDED","INVALID_LINES","CASH_MISMATCH","BAG_CONFLICT"].includes(e.code)) {
        await c.query(`insert into offline_conflicts(grant_id,seq,intent,operation,code)
          select id,$5,$6,$7,$8 from offline_grants where id=$1 and uid=$2 and device=$3 and shift=$4 and state<>'CLOSED'
          for share on conflict do nothing`,[id,a.uid,a.device,a.shift,req.body.sequence,
          op==="syncOffline"?req.body.saleIntentId:null,op,e.code])
          .catch(()=>console.error({rid,op,code:"CONFLICT_RECORD_FAILED"}));
      }
      await c
        .query(
          "insert into audit(actor,role,loc,device,shift,op,ref,rid,outcome,reason) values($1,$2,$3,$4,$5,$6,$7,$8,'DENIED',$9)",
          [...audit(), ["receiveBag","returnOffline","requestRecovery","decideRecovery"].includes(op)
            && ["WRONG_SECURITY_SEAL","WRONG_SEAL","ALREADY_RECEIVED","CHECK_EVERY_INTACT_BAG","RETURN_EVIDENCE_CHANGED"].includes(e.code) ? e.code : null],
        )
        .catch(() => {});
    }
    const status =
      e.status ??
      (e.name === "ZodError" || e.code === "22P02"
        ? 422
        : ["23505","P9047"].includes(e.code)
          ? 409
          : 500);
    if (status === 500)
      console.error({ rid, op, code: e.code, at: e.stack?.split("\n")[1] });
    const code = e.status
      ? e.code
      : status === 422
        ? "INVALID_INPUT"
        : status === 409
          ? e.code==="P9047"?"PERIOD_CLOSED":"DUPLICATE"
          : "OUTCOME_UNKNOWN";
    if (!res.headersSent)
      res.status(status).json({
        code,
        message: code==="OUT_OF_SCOPE"?"I can only help with NAVIN BHARATI BOOK HOUSE orders and services.":code,
        fieldErrors: [],
        requestId: rid,
        retryable: status >= 500 || status === 429,
      });
  } finally {
    if(c)releaseConnection(c);
    leaveQueue?.();
  }
}
import { json } from "express";
// Up to 10,000 bag IDs paired with separate physical serials.
app.use("/api/v1/seal-counts/:id/reading", json({ limit: "2200kb" }));
app.use(json({ limit: "1500kb" }));
app.use(handler);
if(!await compatible(pool,hosted))throw Error("API schema or role mismatch");
await app.listen(
  Number(process.env.PORT || 4100),
  process.env.CONTAINER === "yes" ? "0.0.0.0" : "127.0.0.1",
);
process.on("SIGTERM", async () => {
  await app.close();
  await pool.end();
});
