import { responses } from "../packages/contracts/responses.ts";
import { findListsQuery } from "../packages/contracts/bookshop.ts";
import { registerQuery, reportQuery } from "../packages/contracts/family-report.ts";
import { examples, replies } from "./examples.mjs";
import { routes } from "../packages/contracts/index.ts";
import { z } from "zod";
import fs from "node:fs";
import { createHash } from "node:crypto";
const paths = {},
  ops = {},
  rows = ["group,operationId,method,path,roles,revision,status"];
for (const [operationId, [group, path, roles, body, match]] of Object.entries(
  routes,
)) {
  const method = body ? "post" : "get";
  const parameters = [
    "X-Request-ID",
    ...(body ? ["Idempotency-Key"] : []),
    ...(match ? ["If-Match"] : []),
  ].map((name) => ({
    name,
    in: "header",
    required: true,
    schema: { type: "string" },
  }));
  if (path.includes("{id}"))
    parameters.push({
      name: "id",
      in: "path",
      required: true,
      schema: { type: "string" },
    });
  if (operationId === "pdf") {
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
  if (operationId === "familyRegister" || operationId === "familyReport") {
    const spec = z.toJSONSchema(operationId === "familyRegister" ? registerQuery : reportQuery);
    for (const [name,schema] of Object.entries(spec.properties))
      parameters.push({name,in:"query",required:spec.required?.includes(name) ?? false,schema});
  }
  if(operationId==="supplierBank"){
    for(const name of ["scope","q","page","paymentsPage"]) parameters.push({
      name,in:"query",required:false,schema: name==="scope"?{type:"string",enum:["open","all"],default:"all"}:
        name==="q"?{type:"string",maxLength:100}:{type:"string",pattern:"^[1-9][0-9]{0,7}$",default:"1"}
    });
  }
  if (["products", "availability","updates","guestUpdates","stockHistory"].includes(operationId)) {
    for (const name of operationId === "products"
      ? ["q", "locationId", "cursor"]
      : ["updates","guestUpdates","stockHistory"].includes(operationId) ? ["cursor"] : ["locationId", "skuId"])
      parameters.push({
        name,
        in: "query",
        required: name === "skuId",
        schema: { type: "string" },
      });
  }
  if(["schoolProfit","profitExcel"].includes(operationId))for(const [name,values] of [["channel",["RETAIL","SCHOOL","ROUTED","COMMON"]],["completeness",["COMPLETE","REVIEW"]]])parameters.push({name,in:"query",required:false,schema:{type:"string",enum:values}});
  if(["schoolProfit","profitExcel"].includes(operationId))parameters.push({name:"asOf",in:"query",required:false,schema:{type:"string",format:"date-time"}});
  if(["schoolProfit","profitExcel"].includes(operationId))for(const name of ["schoolCode","year"])parameters.push({name,in:"query",required:false,schema:name==="year"?{type:"integer",minimum:1900,maximum:2199}:{type:"string"}});
  if(["schoolProfit","profitExcel","schoolRegister","schoolExcel","financialBooks","financialExcel"].includes(operationId))for(const name of ["start","end","location"])parameters.push({name,in:"query",required:false,schema:{type:"string",...(name==="location"?{}:{format:"date"})}});
  const sample = body?.parse(examples[operationId] ?? {});
  const json = (schema) => ({ content: { "application/json": { schema } } });
  const model = responses[operationId];
  if (replies[operationId]) model.parse(replies[operationId]);
  const ok = model ? z.toJSONSchema(model) : { type: "object" };
  if (model) {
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
        ...(operationId === "pdf" && {
          headers: {
            "Content-Disposition": { description: "Inline or attachment with the receipt filename", schema: {type: "string"} },
            "Content-Length": { description: "PDF length in bytes", schema: {type: "integer", minimum: 1} },
          },
        }),
        ...(["pdf", "excel","profitExcel","schoolExcel","financialExcel","settlementExcel","creditPickExcel","challanExcel","creditQuoteExcel","packingSlipExcel","requisitionPdf","requisitionExcel","purchasePdf","purchaseExcel"].includes(operationId)
          ? {
              content: {
                [["pdf","purchasePdf","requisitionPdf"].includes(operationId)
                  ? "application/pdf"
                  : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]:
                  { schema: { type: "string", format: "binary" } },
              },
            }
          : {
              content: {
                "application/json": {
                  schema: ok,
                  example: replies[operationId],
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
        ...json({
          type: "object",
          required: ["code", "message", "requestId", "retryable"],
        }),
      },
    },
  };
  ops[operationId] = [path, method.toUpperCase()];
  rows.push(
    [group, operationId, method, path, roles, "9.34.0", "contract"].join(","),
  );
}
const api = JSON.stringify(
  {
    openapi: "3.1.0",
    info: { title: "NBBH local ERP", version: "9.34.0" },
    servers: [{ url: "/api/v1" }],
    components: {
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
  const prior=register.find(line=>line.split(",")[1]===columns[1]);
    if (["guestLogout","replaceRestoreSecret","familyOrders","restoreToFamily"].includes(columns[1])) return [...columns,"School collection","implemented","current family session","recover with latest secret","family-access.mjs"].join(",");
  if(columns[3].startsWith("admin/supplier-bank"))return [...columns,"Bank reconciliation","implemented","independent admin","refresh matching evidence","supplier-bank.mjs"].join(",");
  if(columns[1].endsWith("PublisherReplacement"))return [...columns,"Publisher returns","implemented","station receipt and independent admin review","refresh claim and verify parcel","settlement.mjs"].join(",");
  if(columns[3].startsWith("delivery-exceptions"))return [...columns,"Delivery exceptions","implemented","campus or packing station","refresh the case and verify custody","delivery-returns.mjs"].join(",");
  if(columns[3].startsWith("inventory/returns"))return [...columns,"Return inspection","implemented","origin warehouse and independent admin","refresh task and check remaining stock","delivery-returns.mjs"].join(",");
  if(columns[3].startsWith("dock/"))return [...columns,"Carton sorting","local pilot","role and receiving site","refresh and check carton","dock.mjs"].join(",");
  if(columns[1]==="schoolFulfilment")return [...columns,"Packing and dispatch / School receiving","local pilot","role and location","refresh transfers before retry","school-fulfilment.mjs"].join(",");
  if(["publisherDirectory","checkImport","publish"].includes(columns[1]))return [...columns,"Catalogue imports","implemented","independent admin","check current revision and publisher codes","catalogue-intake.mjs"].join(",");
  if(columns[3].startsWith("admin/school-setup"))return [...columns,"School setup","implemented","two administrators","refresh school setup","school-setup.mjs"].join(",");
  if(columns[3].startsWith("admin/school-routes"))return [...columns,"Receiving points","implemented","two administrators","refresh school routes","school-routes.mjs"].join(",");
  if(columns[1]==="schoolWorkflow")return [...columns,"Live workflow and replay","local pilot","role and location","return to live records","school-fulfilment.mjs"].join(",");
  if(columns[1]==="trainingReplay")return [...columns,"Eastern Carrier replay","implemented","synthetic records only","return to live records","training-replay.mjs"].join(",");
    if(columns[1]==="findBooklists")return [...columns,"Family bookshop","implemented","published and open schools","retry search","family-access.mjs"].join(",");
    if(["shopLists","shopDesk","publishNotice"].includes(columns[1]))return [...columns,"Family bookshop","implemented","admin","refresh published school details","bookshop.mjs"].join(",");
    if(["familyRegister","familyReport"].includes(columns[1]))return [...columns,"Family bookshop","implemented","admin","refresh order evidence and check shift","family-report.mjs"].join(",");
  return [...columns,...(prior?prior.split(",").slice(6):["routeChecks","checkRepresentative","mapRoutePublisher","reviewRouteCheck","routeAgreements","proposeRouteTerms","reviewRouteTerms","disputeRoute","resolveRoute","collectionDesk","declineCollection","reverseCollection","reviewCollectionReversal"].includes(columns[1])?["Trade","implemented","independent admin","refresh collections","routing.mjs"]:["saleCosts","requestSaleCost","reviewSaleCost","tradeSchools","proposeTradeLink","reviewTradeLink"].includes(columns[1])?["Economics","implemented","independent admin","refresh","profit.mjs"]:["changeCommission","decideCommissionChange","schoolDirectory","linkSchool","decideSchoolLink"].includes(columns[1])?[columns[0]==="A20"?"Economics":"Trade","implemented","independent admin","refresh","profit.mjs"]:["schoolProfit","profitExcel","requestCommissionPayment","reviewCommissionPayment","finishCommissionPayment"].includes(columns[1])?[columns[0]==="A20"?"Economics":"Trade","implemented","admin","refresh","profit.mjs"]:["attributionDesk","addCostBill","reviewCostBill","proposeCostPlan","reviewCostPlan"].includes(columns[1])?["Economics","implemented","independent admin","refresh","attribution.mjs"]:["correctDeposit","decideDepositCorrection","requestPayout","reviewPayout","finishPayout","investigateShift","signShift"].includes(columns[1])?["Cash custody","implemented","independent review","refresh","shift-control.mjs"]:["depositCash","reviewDeposit","cashDesk","offerCash","signCash","recountCash"].includes(columns[1])?["Cash custody","implemented","cashier and admin","refresh","cash-custody.mjs"]:["splitBankMatch","correctBankMap","undoBankMatch","reviewBankChange"].includes(columns[1])?["Trade","implemented","independent admin","refresh","bank-changes.mjs"]:["allocateLegacyCost","reviewLegacyCost","mapBankEntries","reviewBankMap","costDesk","proposePublisherTerm","reviewPublisherTerm"].includes(columns[1])?["Trade","implemented","independent admin","refresh","costing.mjs"]:["schoolRegister","schoolExcel"].includes(columns[1])?["Finance","implemented","admin","refresh dates","school-register.mjs"]:["financialBooks","financialExcel"].includes(columns[1])?["Trade","implemented","admin","refresh dates","accounting.mjs"]:["correctExpense","accountingDesk","matchSettlement","requestPeriodClose","proposeCommission","reviewAccounting"].includes(columns[1])?["Trade","implemented","independent admin","refresh","accounting.mjs"]:["bankDesk","importBankStatement","reviewBankRow","returnPolicies","proposeReturnPolicy","reviewReturnPolicy"].includes(columns[1])?["Trade","implemented","independent admin","refresh","exchange-bank.mjs"]:["customerActions","receiveCustomerReturn","requestDisbursement","requestSettlementReversal","reviewCustomerAction","finishCustomerRefund"].includes(columns[1])?["Trade","implemented","independent admin","refresh account","customer-actions.mjs"]:["settlementDesk","settlementExcel","customerReceipt","applyCustomerBalance","customerCreditNote","reviewSettlement"].includes(columns[1])?["Trade","implemented","independent admin","refresh balances","receivables.mjs"]:["requestCreditException","reviewCreditException"].includes(columns[1])?["Trade","implemented","independent admin","refresh order","cartons.mjs"]:["creditPickExcel","challanExcel","reserveCredit","releaseCredit"].includes(columns[1])?["Trade","implemented","admin","refresh list","fulfilment.mjs"]:["creditQuoteExcel","packingSlipExcel","packingRequests","requestPacking","packingDecision","fulfilPacking","cancelPacking","creditQuotes","quoteCredit","quoteDecision","acceptCreditQuote","cancelCreditQuote","deliverCreditQuote","amendPurchase"].includes(columns[1])?[columns[0]==="A09"?"Trade":columns[0]==="A04"?"Stock control":"Packing requests","implemented","role and revision","refresh list","work-orders.mjs"]:["requisitionPdf","requisitionExcel","requisitions","submitRequisition","reviewRequisition","convertRequisition"].includes(columns[1])?["Restock","implemented","independent admin or source warehouse","refresh requisitions","requisitions.mjs"]:["supplyPlan","revisePlan"].includes(columns[1])?["Restock","implemented","local manager or admin read / admin edit","refresh plan","planning.mjs"]:["counterDiscounts","proposeCounterDiscount","decideCounterDiscount"].includes(columns[1])?["Counter discounts","implemented","independent admin","refresh rule","counter.mjs"]:["sampleDesk","requestOpening","checkOpening","cancelOpening"].includes(columns[1])?["Sample openings","implemented","location and independent reviewer","inspect and reseal","samples.mjs"]:columns[1]==="disposeClaim"?["Supplier disposal","implemented","independent admin","check certificate","settlement.mjs"]:["sealCounts","beginSeals","countSeals","abandonSeals"].includes(columns[1])?["Physical seal counts","implemented","location and independent review","count again after movement","settlement.mjs"]:["rejectClaim","receiveRejected","changeRate"].includes(columns[1])?["Supplier claims and rates","implemented","role and location","check supplier evidence","settlement.mjs"]:["sendBag","receiveBag","bagTransfers","packingDesk","packingHistory","bulkPack","breakBag"].includes(columns[1])?["Packing","implemented","warehouse location","refresh stock","curriculum.mjs"]:columns[0]==="A06"?["Curriculum","implemented","independent admin","refresh published versions","curriculum.mjs"]:columns[1]==="stockHistory"?["Stock history","implemented","admin","refresh stock","procurement.mjs"]:columns[1].startsWith("supplier")?["Supplier balances","implemented","independent admin","refresh before approval","procurement.mjs"]:["inspectionCases","isolateStock","decideInspection","dispatchReturn","verifyCredit"].includes(columns[1])?["Damage and returns","implemented","role and location","refresh case","procurement.mjs"]:columns[0]==="A04"&&columns[1]!=="resolveCount"?["Order documents and corrections","implemented","role and destination","refresh order","procurement.mjs"]:columns[1]==="resolveCount"?["Variance decision","implemented","independent admin","recount after movement","warehouse.mjs"]:columns[0]==="A02"?["Catalogue aliases","implemented","admin location","refresh list","erp.mjs"]:["holdCart","heldCarts","cancelCart"].includes(columns[1])?["Held carts","implemented","own shift and device","reprice before tender","erp.mjs"]:columns[1]==="guestUpdates"?["Order updates","implemented","owner","refresh on reset","erp.mjs"]:columns[0]==="A03"?["Import review","implemented","owner or admin","retain draft on conflict","erp.mjs"]:[columns[0]==="A07"?"Pickup refunds":columns[0]==="A01"?"Staff access":"Offline cash","partial","role and device","review and retry",columns[0]==="A07"?"pickup.mjs":"identity-offline.mjs"])].join(",");
})].join("\n")+"\n";
for (const [file, content] of Object.entries({
  "packages/contracts/openapi.yaml": api,
  "docs/backend/operations.csv": rows.join("\n"),
  "docs/frontend/screens.csv": screens,
  "packages/api-client/index.ts":
    '// Generated by scripts/generate.mjs\nexport const fingerprint="' +
    hash +
    '"\nconst operations=' +
    JSON.stringify(ops) +
    " as const\n" +
    fs.readFileSync("scripts/client.txt", "utf8").replaceAll("\r\n","\n"),
})) {
  if (process.argv.includes("--check")) {
    if (fs.readFileSync(file, "utf8") !== content)
      throw Error("Drift: " + file);
  } else fs.writeFileSync(file, content);
}
console.log(hash);
