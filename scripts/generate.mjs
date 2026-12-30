import { legacyHashes, migrationManifest, migrationPlan } from "../database/migrations.mjs";
import { guestAccessQuery } from "../packages/contracts/guestAccessQuery.ts";
import { tradeQuery, settlementQuery, customerActionQuery } from "../packages/contracts/tradeQuery.ts";
import { workQuery } from "../packages/contracts/workQuery.ts";
import { staffQuery } from "../packages/contracts/staffQuery.ts";
import { stockQuery } from "../packages/contracts/stockQuery.ts";
import { importSummaryQuery } from "../packages/contracts/catalogue.ts";
import { responses } from "../packages/contracts/responses.ts";
import { findListsQuery } from "../packages/contracts/bookshop.ts";
import { statementQuery,archiveQuery } from "../packages/contracts/partyStatement.ts";
import { queueFilters, registerQuery, reportQuery } from "../packages/contracts/family-report.ts";
import { examples, replies } from "./examples.mjs";
import { routes } from "../packages/contracts/index.ts";
import { z } from "zod";
import fs from "node:fs";
import { createHash } from "node:crypto";
const version = "9.38.0";
const correlation = { "X-Request-ID": { $ref: "#/components/headers/RequestId" } };
const paths = {},
  ops = {},
  rows = ["group,operationId,method,path,roles,revision,status"];
for (const [operationId, [group, path, roles, body, match]] of Object.entries(
  routes,
)) {
  const method = body ? "post" : "get";
  if (paths["/"+path]?.[method]) throw Error("Duplicate operation: "+method+" "+path);
  const parameters = [
    "X-Request-ID",
    ...(body ? ["Idempotency-Key"] : []),
    ...(match ? ["If-Match"] : []),
  ].map((name) => ({
    name,
    in: "header",
    required: Boolean(body),
    schema: {
      type: "string",
      ...(name === "X-Request-ID" ? { minLength: 1 }
        : name === "Idempotency-Key" ? { pattern: "^(?!\\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$" }
        : { pattern: "^[1-9][0-9]*$", maxLength: 16, description: "Positive version up to 9007199254740991" }),
    },
  }));
  if (path.includes("{id}"))
    parameters.push({
      name: "id",
      in: "path",
      required: true,
      schema: { type: "string", pattern: ["supplyPlan","revisePlan","submitRequisition"].includes(operationId)
        ? "^[1-9][0-9]{0,17}$" : "^(?!\\.{1,2}$)[a-zA-Z0-9_.-]+$" },
    });
  const isDocument=["schoolQuotationPdf","paymentExcel","guestReceipt","stationReceipt","returnVoucher","guestBill","pdf", "excel","profitExcel","schoolExcel","financialExcel","settlementExcel","creditPickExcel","challanExcel","creditQuoteExcel","packingSlipExcel","requisitionPdf","requisitionExcel","purchasePdf","purchaseExcel"].includes(operationId);
  if (isDocument && operationId!=="schoolQuotationPdf")
    parameters.push({name:"lang",in:"query",required:false,schema:{type:"string",enum:["en","hi","bn"],default:"en"}});
  if (operationId === "tradeList" || operationId === "settlementDesk" || operationId === "guestAccessDesk" || operationId === "customerActions") {
    const filters = operationId === "customerActions" ? customerActionQuery : operationId === "guestAccessDesk" ? guestAccessQuery : operationId === "tradeList" ? tradeQuery : settlementQuery;
    for (const [name,schema] of Object.entries(z.toJSONSchema(filters).properties))
      parameters.push({name,in:"query",required:false,schema});
  }
  const workList = operationId === "creditQuotes" || operationId === "packingRequests";
  if (workList || operationId === "stockDesk" || operationId === "staffAccess") {
    const filters = workList ? workQuery : operationId === "stockDesk" ? stockQuery : staffQuery;
    for (const [name,schema] of Object.entries(z.toJSONSchema(filters).properties))
      parameters.push({name,in:"query",required:false,schema});
  }
  if (operationId === "imports") {
    for (const [name,schema] of Object.entries(z.toJSONSchema(importSummaryQuery).properties)) {
      const description = name === "after"
        ? "Requires view=summary. Continue after the final UUID on the previous page."
        : "Use summary for batch metadata only. Omit both parameters for legacy title lists.";
      parameters.push({name,in:"query",required:false,schema,description});
    }
  }
  if (operationId === "schoolQuotations") parameters.push({name:"before",in:"query",required:false,schema:{type:"string",format:"uuid"}});
  if (operationId === "pdf" || operationId === "schoolQuotationPdf") {
    parameters.push({
      name: "download", in: "query", required: false,
      description: "Use 1 for a file attachment. Omit for inline viewing.",
      schema: { type: "string", enum: ["1"] },
    });
  }
  if (["findBooklists","shopLists"].includes(operationId)) {
    for (const [name, schema] of Object.entries(z.toJSONSchema(findListsQuery).properties))
      parameters.push({name, in:"query", required:false, schema});
  }
  if (operationId === "partyStatement" || operationId === "statementArchive") {
    const spec=z.toJSONSchema(operationId==="statementArchive"?archiveQuery:statementQuery);
    for (const [name,schema] of Object.entries(spec.properties))
      parameters.push({name,in:"query",required:spec.required?.includes(name)??false,schema});
  }
  if (operationId === "queue") {
    for (const [name, schema] of Object.entries(z.toJSONSchema(queueFilters, {io:"input"}).properties))
      parameters.push({name,in:"query",required:false,schema});
  }
  if (operationId === "familyRegister" || operationId === "familyReport") {
    const spec = z.toJSONSchema(operationId === "familyRegister" ? registerQuery : reportQuery);
    for (const [name,schema] of Object.entries(spec.properties))
      parameters.push({name,in:"query",required:spec.required?.includes(name) ?? false,schema});
  }
  if(operationId==="editionChecks")for(const name of ["scope","skuId","cursor"])
    parameters.push({name,in:"query",required:false,schema:name==="scope"?{type:"string",enum:["pending","all"],default:"pending"}:
      {type:"string",pattern:name==="cursor"?"^[1-9][0-9]{0,17}$":"^[\\w.-]{1,100}$"}});
  if(operationId==="supplierBank" || operationId==="supplierDesk"){
    const keys = ["scope","q","page"];
    if(operationId==="supplierBank")keys.push("paymentsPage");
    for(const name of keys) parameters.push({
      name,in:"query",required:false,schema: name==="scope"?{type:"string",enum:["open","all"],default:"all"}:
        name==="q"?{type:"string",maxLength:100}:{type:"string",pattern:"^[1-9][0-9]{0,7}$",default:"1"}
    });
  }
  if (["products", "availability","updates","guestUpdates","editionHistory","stockHistory"].includes(operationId)) {
    for (const name of operationId === "products"
      ? ["q", "locationId", "cursor"]
      : ["updates","guestUpdates","editionHistory","stockHistory"].includes(operationId) ? ["cursor"] : ["locationId", "skuId"])
      parameters.push({
        name,
        in: "query",
        required: name === "skuId",
        schema: { type: "string",
          ...(name === "skuId" && {pattern:"\\S"}),
          ...(name === "q" && {maxLength:199}),
          ...(name === "cursor" && operationId === "products" && {pattern:"^[0-9]{1,7}$"}),
          ...(name === "cursor" && operationId === "stockHistory" && {pattern:"^[1-9][0-9]{0,18}$",description:"Positive ledger ID up to 9223372036854775807"}),
          ...(name === "cursor" && operationId === "editionHistory" && {minLength:1,maxLength:256}),
        },
      });
  }
  if(["schoolProfit","profitExcel"].includes(operationId))for(const [name,values] of [["channel",["RETAIL","SCHOOL","ROUTED","COMMON"]],["completeness",["COMPLETE","REVIEW"]]])parameters.push({name,in:"query",required:false,schema:{type:"string",enum:values}});
  if(["schoolProfit","profitExcel"].includes(operationId))parameters.push({name:"asOf",in:"query",required:false,schema:{type:"string",format:"date-time"}});
  if(["schoolProfit","profitExcel"].includes(operationId))for(const name of ["schoolCode","year"])parameters.push({name,in:"query",required:false,schema:name==="year"?{type:"integer",minimum:1900,maximum:2199}:{type:"string",minLength:1,maxLength:100}});
  if(["schoolProfit","profitExcel","schoolRegister","schoolExcel","financialBooks","financialExcel"].includes(operationId))for(const name of ["start","end","location"])parameters.push({name,in:"query",required:false,schema:{type:"string",...(name==="location"?{minLength:1,maxLength:["schoolProfit","profitExcel"].includes(operationId)?100:150}:{format:"date"})}});
  if(operationId==="paymentExcel"){
    for(const name of ["start","end"])parameters.push({name,in:"query",required:false,schema:{type:"string",format:"date"}});
    parameters.push({name:"queue",in:"query",required:false,schema:{type:"string",enum:["All","Needs investigation","Awaiting provider","Awaiting review","Escalated","Declined","Verified"]}});
  }
  if(operationId==="seasonalReport")for(const name of ["location","cutoff","after"])parameters.push({name,in:"query",required:name==="location",schema:{type:"string",...(name==="cutoff"?{format:"date"}:name==="location"?{pattern:"^[\\w.-]{1,100}$"}:{minLength:1,maxLength:100})}});
  const sample = body?.parse(examples[operationId] ?? {});
  const json = (schema) => ({ content: { "application/json": { schema } } });
  const model = responses[operationId];
  if (replies[operationId]) model.parse(replies[operationId]);
  const ok = model ? z.toJSONSchema(model) : { type: "object" };
  if (model) {
    ok.required.push("requestId", "serverTime");
    ok.properties.requestId = { type: "string" };
    ok.properties.serverTime = { type: "string", format: "date-time" };
  }
  (paths["/" + path] ??= {})[method] = {
    operationId,
    tags: [group],
    description: roles,
    parameters,
    security:
      roles === "PUBLIC"
        ? []
        : [{ [roles === "GUEST" ? "family" : "session"]: [] }, { bearer: [] }],
    requestBody: body
      ? {
          required: true,
          content: {
            "application/json": {
              schema: z.toJSONSchema(body),
              example: sample,
            },
          },
        }
      : undefined,
    responses: {
      200: {
        description: "Success",
        headers: correlation,
        ...((operationId === "pdf" || operationId === "schoolQuotationPdf") && {
          headers: {
            ...correlation,
            "Content-Disposition": { description: operationId === "pdf" ? "Inline or attachment with the receipt filename" : "Inline or attachment with the quotation filename", schema: {type: "string"} },
            "Content-Length": { description: "PDF length in bytes", schema: {type: "integer", minimum: 1} },
          },
        }),
        ...(isDocument
          ? {
              content: {
                [["schoolQuotationPdf","guestReceipt","stationReceipt","returnVoucher","guestBill","pdf","purchasePdf","requisitionPdf"].includes(operationId)
                  ? "application/pdf"
                  : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]:
                  { schema: { type: "string", format: "binary" } },
              },
            }
          : {
              content: {
                "application/json": {
                  schema: ok,
                  example: replies[operationId] && {
                    ...replies[operationId], requestId: "T1", serverTime: "2026-01-01T00:00:00.000Z",
                  },
                },
              },
            }),
      },
      ...Object.fromEntries(
        [
          [401, "UNAUTHENTICATED"],
          [403, "FORBIDDEN"],
          [409, "KEY_REUSED"],
          [412, "STALE_VERSION"],
          [422, "INVALID_INPUT"],
          [429, "RATE_LIMIT"],
          [500, "OUTCOME_UNKNOWN"],
        ].map(([status, code]) => [
          status,
          {
            description: code,
            headers: correlation,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
                example: {
                  code,
                  message: code,
                  requestId: "T1",
                  fieldErrors: [],
                  retryable: status >= 429,
                },
              },
            },
          },
        ]),
      ),
      default: {
        description: "Rejected or uncertain",
        headers: correlation,
        ...json({ $ref: "#/components/schemas/Error" }),
      },
    },
  };
  if (!model && paths["/"+path][method].responses[200].content["application/json"])
    throw Error("Missing JSON response contract for "+operationId);
  ops[operationId] = [path, method.toUpperCase()];
  rows.push(
    [group, operationId, method, path, roles, version, "contract"].join(","),
  );
}
const documentTypes = {};
for (const path of Object.values(paths)) {
  for (const operation of Object.values(path)) {
    const [media] = Object.keys(operation.responses[200].content);
    if (media !== "application/json") documentTypes[operation.operationId] = media;
  }
}
const api = JSON.stringify(
  {
    openapi: "3.1.0",
    info: { title: "NBBH local ERP", version },
    servers: [{ url: "/api/v1" }],
    components: {
      headers: {
        RequestId: { required: true, description: "Echoes the request ID or supplies one when omitted.", schema: { type: "string", minLength: 1 } },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["code", "message", "requestId", "retryable"],
          properties: {
            code: { type: "string" },
            message: { type: "string" },
            fieldErrors: { type: "array", items: {} },
            requestId: { type: "string" },
            retryable: { type: "boolean" },
          },
        },
      },
      securitySchemes: {
        family: { type: "apiKey", name: "guest", in: "cookie" },
        session: { type: "apiKey", name: "staff", in: "cookie" },
        bearer: { type: "http", scheme: "bearer" },
      },
    },
    paths,
  },
  null,
  2,
);
const hash = createHash("sha256").update(api).digest("hex");
const register=fs.readFileSync("docs/frontend/screens.csv","utf8").trimEnd().split(/\r?\n/);
const screens=[register[0],...rows.slice(1).map(row=>{
  const columns=row.split(",").slice(0,6);
  if(["escalateOffline","resolveOffline","offlineReview"].includes(columns[1]))return [...columns,"Offline conflicts","browser-exercised","admin only","reconcile receipts then refresh","recovery-ui.mjs"].join(",");
  if(["guestReceipt","stationReceipt"].includes(columns[1]))return [...columns,"School cash receipt","browser-exercised","owner or authorized counter","original payment only","service-ui.mjs"].join(",");
  if(columns[1]==="guestBill")return [...columns,"Order bill","browser-exercised","current owner only","check invoice after first release","school.mjs"].join(",");
  if(columns[1]==="inspectFamilyPickup")return [...columns,"Paid counter handover","browser-exercised","school packer only","check the latest family code","school.mjs"].join(",");
  if(["invoice","recovery","availability"].includes(columns[1]))return [...columns,"Counter lookup","browser-exercised","location and sale ownership","verify reference and retry","e2e.mjs"].join(",");
  if(["previewGuestChange","confirmGuestChange"].includes(columns[1]))return [...columns,"Guest set changes","API-tested","order owner","short expiry and fresh review","guest-service.mjs"].join(",");
  if(columns[1]==="serviceBacklog")return [...columns,"Open service cases","API-tested","admin only","refresh case list","guest-service.mjs"].join(",");
  if(["guestDispute","resumeGuestOrder"].includes(columns[1]))return [...columns,"Paid order dispute","API-tested","guest and event reviewer","resolve before new pickup","guest-service.mjs"].join(",");
  if(["gateStatus","changeGate","schoolMode","counterMode"].includes(columns[1]))return [...columns,"Incident pause","browser-exercised","independent restart approval","verify offline devices and reconcile","service-ui.mjs"].join(",");
  if(["guestCashHistory","guestRefund","decideGuestRefund","refundProof","payGuestRefund"].includes(columns[1]))return [...columns,"School refund","browser-exercised","order owner and station role","refresh case before disbursement","service-ui.mjs"].join(",");
  if(["lookupReturn","proposePayoutProof","decidePayoutProof","returnHistory","confirmReturnPayment","returnVoucher"].includes(columns[1]))return [...columns,"Return handover evidence","API-tested",columns[4]==="ADMIN"?"admin only":columns[4]==="CASHIER"?"cashier only":"cashier or admin","check history before payout","guest-service.mjs"].join(",");
  if(columns[1]==="returnEligibility")return [...columns,"Return eligibility","API-tested","location and receipt","refresh before request","guest-service.mjs"].join(",");
  if(columns[1]==="withdrawReturn")return [...columns,"Return payments and vouchers","browser-exercised","original cashier","confirm no handover before posting","service-ui.mjs"].join(",");
  if(["completeExchange","myExchanges","declineReturn"].includes(columns[1]))return [...columns,"Counter exchanges",columns[1]==="declineReturn"?"API-tested":"browser-exercised",columns[1]==="declineReturn"?"independent admin":"cashier only","recheck quote and cash",columns[1]==="declineReturn"?"guest-service.mjs":"service-ui.mjs"].join(",");
  if(columns[1]==="requestSweep")return [...columns,"Planning worker","API-tested","administrator","refresh queue","controls.mjs"].join(",");
  if(["staffGuide","guestGuide"].includes(columns[1]))return [...columns,"Task guide","API-tested","role and location","use standard forms","controls.mjs"].join(",");
  if(columns[1]==="seasonalReport")return [...columns,"Seasonal demand","API-tested","admin","recheck historical coverage","controls.mjs"].join(",");
  if(["payeeDesk","proposePayee","decidePayee","clearPayeeHold","payeeStatus","verifyPayee"].includes(columns[1]))return [...columns,"Physical QR verification","API-tested",columns[4]==="ADMIN"?"admin only":"cashier only","recheck after changes","guest-service.mjs"].join(",");
  if(["guestAccessDesk","holdGuestAccess","reviewGuestAccess"].includes(columns[1]))return [...columns,"Guest access recovery","browser-exercised","two independent administrators","refresh and verify the original case","guest-access-ui.mjs"].join(",");
  if(["recordClaim","claimDesk","proposeClaim","decideClaim"].includes(columns[1]))return [...columns,"Unverified UPI reports","API-tested","paired device or independent administrator","no handover or tender","identity-offline.mjs"].join(",");
  if(columns[1]==="paymentExcel")return [...columns,"Payment review register","browser-exercised","admin only","refresh payment desk","service-ui.mjs"].join(",");
  if(["paymentDesk","openPaymentCase","decidePaymentCase"].includes(columns[1]))return [...columns,"Payment exceptions","browser-exercised","independent admin","recheck callbacks","service-ui.mjs"].join(",");
  if(["controlDesk","proposeBatch","reviewBatch","reviewAlert"].includes(columns[1]))return [...columns,"Administration controls",["controlDesk","proposeBatch","reviewBatch"].includes(columns[1])?"browser-exercised":"API-tested","independent admin","inspect evidence before review",columns[1]==="reviewAlert"?"controls.mjs":"service-ui.mjs"].join(",");
  const prior=register.find(line=>line.split(",")[1]===columns[1]);
    if (["guestLogout","replaceRestoreSecret","familyOrders","restoreToFamily"].includes(columns[1])) return [...columns,"School collection","implemented","current family session","recover with latest secret","family-access.mjs"].join(",");
  if(columns[3].startsWith("admin/supplier-bank"))return [...columns,"Bank reconciliation","implemented","independent admin","refresh matching evidence","supplier-bank.mjs"].join(",");
  if(columns[1].endsWith("PublisherReplacement"))return [...columns,"Publisher returns","implemented","station receipt and independent admin review","refresh claim and verify parcel","settlement.mjs"].join(",");
  if(columns[3].startsWith("delivery-exceptions"))return [...columns,"Delivery exceptions","implemented","campus or packing station","refresh the case and verify custody","delivery-returns.mjs"].join(",");
  if(columns[3].startsWith("inventory/returns"))return [...columns,"Return inspection","implemented","origin warehouse and independent admin","refresh task and check remaining stock","delivery-returns.mjs"].join(",");
  if(columns[3].startsWith("dock/"))return [...columns,"Carton sorting","local pilot","role and receiving site","refresh and check carton",columns[3].includes("/exceptions")?"dock-issues.mjs":"dock.mjs"].join(",");
  if(columns[1]==="schoolFulfilment")return [...columns,"Packing and dispatch / School receiving","local pilot","role and location","refresh transfers before retry","school-fulfilment.mjs"].join(",");
  if(["publisherDirectory","checkImport","publish"].includes(columns[1]))return [...columns,"Catalogue imports","implemented","independent admin","check current revision and publisher codes","catalogue-intake.mjs"].join(",");
  if(columns[3].startsWith("admin/school-setup"))return [...columns,"School setup","implemented","two administrators","refresh school setup","school-setup.mjs"].join(",");
  if(columns[3].startsWith("admin/school-routes"))return [...columns,"Receiving points","implemented","two administrators","refresh school routes","school-routes.mjs"].join(",");
  if(columns[1]==="schoolWorkflow")return [...columns,"Live workflow and replay","local pilot","role and location","return to live records","school-fulfilment.mjs"].join(",");
  if(prior && ["receive","pdf","excel","audit","economics","withdraw","recover","reject","refund","requests","authorize"].includes(columns[1])){
    const [screen,,denial,recovery]=prior.split(",").slice(6);
    return [...columns,screen,"browser-exercised",denial,recovery,columns[1]==="excel"?"e2e.mjs":"service-ui.mjs"].join(",");
  }
  if(columns[1]==="trainingReplay")return [...columns,"Eastern Carrier replay","implemented","synthetic records only","return to live records","training-replay.mjs"].join(",");
  if(["studySources","runStudyChecks"].includes(columns[1]))return [...columns,"Study Room sources","implemented","admin only","refresh publisher checks","study-sources.mjs"].join(",");
  if(columns[1]==="studyWalkthrough")return [...columns,"Saved walkthrough","implemented","admin only","reopen saved walkthrough","study-sources-ui.mjs"].join(",");
    if(columns[1]==="findBooklists")return [...columns,"Family bookshop","implemented","published and open schools","retry search","family-access.mjs"].join(",");
    if(["simulateQuotation","schoolQuotations","saveSchoolQuotation","schoolQuotationPdf"].includes(columns[1]))return [...columns,"Quotation simulator","implemented","admin only","review costs and recalculate","quotation-ui.mjs"].join(",");
    if(["shopLists","shopDesk","publishNotice"].includes(columns[1]))return [...columns,"Family bookshop","implemented","admin","refresh published school details","bookshop.mjs"].join(",");
    if(["observeEdition","editionChecks"].includes(columns[1]))return [...columns,"Catalogue evidence","browser-exercised","admin only","compare the original page and copy marking","warehouse-ui.mjs"].join(",");
    if(columns[1]==="reviewEdition")return [...columns,"Catalogue evidence","browser-exercised","independent admin","record evidence decision without altering history","warehouse-ui.mjs"].join(",");
    if(columns[1]==="editionHistory")return [...columns,"Stock movement history","browser-exercised","admin only","load the SKU and check active and superseded editions","warehouse-ui.mjs"].join(",");
    if(["partyStatement","statementArchive","freezeStatement","verifyStatement"].includes(columns[1]))return [...columns,"Trade","browser-exercised","admin only","refresh statement and check postings","finance-ui.mjs"].join(",");
    if(["familyRegister","familyReport"].includes(columns[1]))return [...columns,"Family bookshop","implemented","admin","refresh order evidence and check shift","family-report.mjs"].join(",");
  return [...columns,...(prior?prior.split(",").slice(6):["routeChecks","checkRepresentative","mapRoutePublisher","reviewRouteCheck","routeAgreements","proposeRouteTerms","reviewRouteTerms","disputeRoute","resolveRoute","collectionDesk","declineCollection","reverseCollection","reviewCollectionReversal"].includes(columns[1])?["Trade","implemented","independent admin","refresh collections","routing.mjs"]:["saleCosts","requestSaleCost","reviewSaleCost","tradeSchools","proposeTradeLink","reviewTradeLink"].includes(columns[1])?["Economics","implemented","independent admin","refresh","profit.mjs"]:["changeCommission","decideCommissionChange","schoolDirectory","linkSchool","decideSchoolLink"].includes(columns[1])?[columns[0]==="A20"?"Economics":"Trade","implemented","independent admin","refresh","profit.mjs"]:["schoolProfit","profitExcel","requestCommissionPayment","reviewCommissionPayment","finishCommissionPayment"].includes(columns[1])?[columns[0]==="A20"?"Economics":"Trade","implemented","admin","refresh","profit.mjs"]:["attributionDesk","addCostBill","reviewCostBill","proposeCostPlan","reviewCostPlan"].includes(columns[1])?["Economics","implemented","independent admin","refresh","attribution.mjs"]:["correctDeposit","decideDepositCorrection","requestPayout","reviewPayout","finishPayout","investigateShift","signShift"].includes(columns[1])?["Cash custody","implemented","independent review","refresh","shift-control.mjs"]:["depositCash","reviewDeposit","cashDesk","offerCash","signCash","recountCash"].includes(columns[1])?["Cash custody","implemented","cashier and admin","refresh","cash-custody.mjs"]:["splitBankMatch","correctBankMap","undoBankMatch","reviewBankChange"].includes(columns[1])?["Trade","implemented","independent admin","refresh","bank-changes.mjs"]:["allocateLegacyCost","reviewLegacyCost","mapBankEntries","reviewBankMap","costDesk","proposePublisherTerm","reviewPublisherTerm"].includes(columns[1])?["Trade","implemented","independent admin","refresh","costing.mjs"]:["schoolRegister","schoolExcel"].includes(columns[1])?["Finance","implemented","admin","refresh dates","school-register.mjs"]:["financialBooks","financialExcel"].includes(columns[1])?["Trade","implemented","admin","refresh dates","accounting.mjs"]:["correctExpense","accountingDesk","matchSettlement","requestPeriodClose","proposeCommission","reviewAccounting"].includes(columns[1])?["Trade","implemented","independent admin","refresh","accounting.mjs"]:["bankDesk","importBankStatement","reviewBankRow","returnPolicies","proposeReturnPolicy","reviewReturnPolicy"].includes(columns[1])?["Trade","implemented","independent admin","refresh","exchange-bank.mjs"]:["customerActions","receiveCustomerReturn","requestDisbursement","requestSettlementReversal","reviewCustomerAction","finishCustomerRefund"].includes(columns[1])?["Trade","implemented","independent admin","refresh account","customer-actions.mjs"]:["settlementDesk","settlementExcel","customerReceipt","applyCustomerBalance","customerCreditNote","reviewSettlement"].includes(columns[1])?["Trade","implemented","independent admin","refresh balances","receivables.mjs"]:["requestCreditException","reviewCreditException"].includes(columns[1])?["Trade","implemented","independent admin","refresh order","cartons.mjs"]:["creditPickExcel","challanExcel","reserveCredit","releaseCredit"].includes(columns[1])?["Trade","implemented","admin","refresh list","fulfilment.mjs"]:["creditQuoteExcel","packingSlipExcel","packingRequests","requestPacking","packingDecision","fulfilPacking","cancelPacking","creditQuotes","quoteCredit","quoteDecision","acceptCreditQuote","cancelCreditQuote","deliverCreditQuote","amendPurchase"].includes(columns[1])?[columns[0]==="A09"?"Trade":columns[0]==="A04"?"Stock control":"Packing requests","implemented","role and revision","refresh list","work-orders.mjs"]:["requisitionPdf","requisitionExcel","requisitions","submitRequisition","reviewRequisition","convertRequisition"].includes(columns[1])?["Restock","implemented","independent admin or source warehouse","refresh requisitions","requisitions.mjs"]:["supplyPlan","revisePlan"].includes(columns[1])?["Restock","implemented","local manager or admin read / admin edit","refresh plan","planning.mjs"]:["counterDiscounts","proposeCounterDiscount","decideCounterDiscount"].includes(columns[1])?["Counter discounts","implemented","independent admin","refresh rule","counter.mjs"]:["sampleDesk","requestOpening","checkOpening","cancelOpening"].includes(columns[1])?["Sample openings","implemented","location and independent reviewer","inspect and reseal","samples.mjs"]:columns[1]==="disposeClaim"?["Supplier disposal","implemented","independent admin","check certificate","settlement.mjs"]:["sealCounts","beginSeals","countSeals","abandonSeals"].includes(columns[1])?["Physical seal counts","implemented","location and independent review","count again after movement","settlement.mjs"]:["rejectClaim","receiveRejected","changeRate"].includes(columns[1])?["Supplier claims and rates","implemented","role and location","check supplier evidence","settlement.mjs"]:["sendBag","receiveBag","bagTransfers","packingDesk","packingHistory","bulkPack","breakBag"].includes(columns[1])?["Packing","implemented","warehouse location","refresh stock","curriculum.mjs"]:columns[0]==="A06"?["Curriculum","implemented","independent admin","refresh published versions","curriculum.mjs"]:columns[1]==="stockHistory"?["Stock history","implemented","admin","refresh stock","procurement.mjs"]:columns[1].startsWith("supplier")?["Supplier balances","implemented","independent admin","refresh before approval","procurement.mjs"]:["inspectionCases","isolateStock","decideInspection","dispatchReturn","verifyCredit"].includes(columns[1])?["Damage and returns","implemented","role and location","refresh case","procurement.mjs"]:columns[0]==="A04"&&columns[1]!=="resolveCount"?["Order documents and corrections","implemented","role and destination","refresh order","procurement.mjs"]:columns[1]==="resolveCount"?["Variance decision","implemented","independent admin","recount after movement","warehouse.mjs"]:columns[0]==="A02"?["Catalogue aliases","implemented","admin location","refresh list","erp.mjs"]:["holdCart","heldCarts","cancelCart"].includes(columns[1])?["Held carts","implemented","own shift and device","reprice before tender","erp.mjs"]:columns[1]==="guestUpdates"?["Order updates","implemented","owner","refresh on reset","erp.mjs"]:columns[0]==="A03"?["Import review","implemented","owner or admin","retain draft on conflict","erp.mjs"]:[columns[0]==="A07"?"Pickup refunds":columns[0]==="A01"?"Staff access":"Offline cash","partial","role and device","review and retry",columns[0]==="A07"?"pickup.mjs":"identity-offline.mjs"])].join(",");
})].join("\n")+"\n";
const migrations=migrationPlan([]);
const ledgerAliases=Object.fromEntries(migrations.flatMap(({name:file,sql,hash},index)=>{
  return legacyHashes(index,migrations.length,sql).map(old=>[file+":"+old,hash]);
}));
const {schemaDigest}=migrationManifest(migrations);
for (const [file, content] of Object.entries({
  "database/schema.json":JSON.stringify({migrations:migrations.length,schemaDigest},null,2)+"\n",
  "apps/api/build.ts":"// Generated by scripts/generate.mjs\nexport const build = "+JSON.stringify({version:JSON.parse(api).info.version,contract:hash,migrations:migrations.length,schemaDigest},null,2)+" as const;\nexport const ledgerAliases = "+JSON.stringify(ledgerAliases,null,2)+";\n",
  "packages/contracts/openapi.yaml": api,
  "docs/backend/operations.csv": rows.join("\n"),
  "docs/frontend/screens.csv": screens,
  "packages/api-client/index.ts":
    '// Generated by scripts/generate.mjs\nexport const fingerprint="' +
    hash +
    '"\nconst operations=' +
    JSON.stringify(ops) +
    " as const\n" +
    "const documentTypes: Partial<Record<keyof typeof operations, string>> = " + JSON.stringify(documentTypes) + "\n" +
    fs.readFileSync("scripts/client.txt", "utf8").replaceAll("\r\n","\n"),
})) {
  if (process.argv.includes("--check")) {
    if (fs.readFileSync(file, "utf8") !== content)
      throw Error("Drift: " + file);
  } else fs.writeFileSync(file, content);
}
console.log(hash);
