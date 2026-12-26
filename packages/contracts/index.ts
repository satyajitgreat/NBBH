import { z } from "zod";
import { issue } from "./deliveries.ts";
import { publishNotice } from "./bookshop.ts";
import {condition} from "./returns.ts";
const deliveryCounts=z.array(z.strictObject({skuId:z.string().min(1).max(100),quantity:z.int().min(0).max(100000)})).max(200);
const id = z.string().regex(/^[\w.-]{1,100}$/),
  amount = z.int().min(0).max(1e12),
  quantity = z.int().positive().max(100000),
  ids = z.array(id).max(100);
const line = z.strictObject({
  skuId: id,
  quantity,
  disposition: z.enum(["HAND_OVER", "EXCLUDE", "LATER"]),
});
const groups = z
  .array(
    z.strictObject({
      groupId: id,
      items: z.array(line).min(1).max(100),
      bagId: id.optional(),
    }),
  )
  .min(1)
  .max(10);
const pieces=z.array(z.strictObject({valuePaise:amount.positive(),quantity:z.int().positive().max(10000000)})).max(15);
const shiftId = id,
  saleIntentId = id,
  skuId = id,
  reference = id,
  reason = z.string().trim().min(3).max(300);
const fingerprint=z.string().regex(/^[0-9a-f]{64}$/);
const routeEvidence={issuer:reason,issued:z.iso.date(),fingerprint};
const checkEvidence={...routeEvidence,reference,proof:id,reason,revision:z.int().nonnegative()};
const routeReview=z.strictObject({approve:z.boolean(),reason,fingerprint:fingerprint.optional()});
const publisherParts=z.array(z.strictObject({publisher:id,amountPaise:amount.positive()})).min(1).max(100);
const paymentSplits=z.array(z.strictObject({invoiceId:z.uuid(),amountPaise:amount.positive()})).max(100);
const tradeLine={skuId,quantity,unitPaise:amount.positive(),costPaise:amount.positive()};
const tradeHeader={stockFrom:z.enum(["warehouse","shop"]).optional(),debtor:id,channel:z.enum(["ROUTED","WHOLESALE","SCHOOL"]),reference,dueDate:z.iso.date(),proof:id,authority:id};
const supplierFields={reference,amountPaise:amount.positive(),reason};
const issueLine=z.int().min(1).max(100);
const issueFields={lineNo:issueLine,quantity,reason,reference,checked:z.literal(true)};
const staff = "ADMIN CASHIER MANAGER WAREHOUSE REVIEWER PACKER",
  admin = "ADMIN",
  cash = "CASHIER",
  guest = "GUEST";
const returnedBags = z.array(z.strictObject({
  bagId: id, seal: id.optional(), intact: z.literal(true)
})).max(10).optional();
const offlineEntry=z.strictObject({
    shiftId,sequence:quantity,quantities:z.array(z.int().min(0).max(100)).max(100).optional(),saleIntentId:z.uuid(),soldAt:z.iso.datetime(),quantity,totalPaise:amount,tenderPaise:amount,
    handoverConfirmed:z.literal(true)
  });
const tender = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("CASH"), amountPaise: amount.positive() }),
  z.strictObject({ kind: z.literal("CARD"), amountPaise: amount.positive(), reference }),
]);
const cashCommand = {
  saleIntentId,
  quoteId: id,
  shiftId,
  tenders: z.array(tender).min(1).max(2),
};
const pickupCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-f0-9]{16}$/);
export const routes: Record<
  string,
  [string, string, string, z.ZodType?, boolean?]
> = {
  setPrices: ["A07", "admin/set-prices", admin],
  proposePrice: [
    "A07",
    "admin/set-prices",
    admin,
    z.strictObject({
      recipeId: id,
      rateBps: z.int().min(0).max(9999),
      reason,
      previous: id.nullable(),
    }),
  ],
  decidePrice: [
    "A07",
    "admin/set-prices/{id}/decision",
    admin,
    z.strictObject({ approve: z.boolean() }),
    true,
  ],
  stockDesk: ["A04", "inventory/desk", "WAREHOUSE MANAGER ADMIN"],
  dockDesk:["A04","dock/{id}/desk","WAREHOUSE ADMIN MANAGER"],
  proposeDockIssue:["A04","dock/{id}/exceptions","WAREHOUSE",z.union([
    z.strictObject({...issueFields,action:z.enum(["CARRIER_RETURN","PUBLISHER_RETURN"])}),
    z.strictObject({...issueFields,action:z.literal("RECOUNT"),skuId}),
  ]),true],
  reviewDockIssue:["A04","dock/{id}/exceptions/review","ADMIN MANAGER",z.strictObject({
    lineNo:issueLine,proposalId:z.uuid(),approve:z.boolean(),reason,checked:z.literal(true)
  }),true],
  draftShortagePurchase:["A04","dock/{id}/shortage-purchase",admin,z.strictObject({
    reference,publisher:id,expectedAt:z.iso.datetime({offset:true}),
    lines:z.array(z.strictObject({skuId,quantity})).min(1).max(100)
  })],
  addBin:["A04","dock/{id}/bins",admin,z.strictObject({
    label:z.string().regex(/^[A-Za-z0-9-]{1,16}$/),recipeId:id,sets:z.int().min(1).max(10000),due:z.iso.date()
  })],
  updateCarrierEta:["A04","dock/{id}/eta","ADMIN WAREHOUSE",z.strictObject({
    eta:z.iso.datetime({offset:true}),reason
  }),true],
  addLoad:["A04","dock/{id}/loads","ADMIN WAREHOUSE",z.strictObject({
    carrier:z.string().trim().min(1).max(90),lr:z.string().trim().min(1).max(80),mode:z.enum(["DELIVERY","PICKUP"]),
    eta:z.iso.datetime({offset:true}),cartons:z.int().min(1).max(500)
  }),true],
  checkCarton:["A04","dock/{id}/check","WAREHOUSE",z.strictObject({
    checked:z.literal(true),lines:z.array(z.strictObject({skuId,quantity})).max(100),
    exceptions:z.array(z.strictObject({description:reason,quantity})).max(100)
  }),true],
  routeStock:["A04","dock/{id}/place","WAREHOUSE",z.strictObject({
    skuId,quantity,carton:z.uuid().nullable(),label:id,checked:z.literal(true)
  }),true],
  shelfStock:["A04","dock/{id}/shelf","WAREHOUSE",z.strictObject({skuId,quantity,reason,checked:z.literal(true)}),true],
  releaseBin:["A04","dock/{id}/release","WAREHOUSE",z.strictObject({skuId,quantity,reason,label:id,checked:z.literal(true)}),true],
  sendBin:["A04","dock/{id}/transfer","WAREHOUSE",z.strictObject({skuId,quantity,reference,label:id,expectedAt:z.iso.datetime({offset:true}),checked:z.literal(true)}),true],
  dispatch: [
    "A04",
    "transfers",
    "WAREHOUSE",
    z.strictObject({
      skuId,
      quantity,
      destination: id,
      reference,
      expectedAt: z.iso.datetime({ offset: true }),
    }),
  ],
  acknowledge: [
    "A04",
    "transfers/{id}/receive",
    "WAREHOUSE",
    z.strictObject({ quantity, reference }),
    true,
  ],
  countStart: ["A04", "counts", "WAREHOUSE MANAGER", z.strictObject({ skuId })],
  countSubmit: [
    "A04",
    "counts/{id}/submit",
    "WAREHOUSE MANAGER",
    z.strictObject({ quantity: z.int().min(0).max(10000000) }),
    true,
  ],
  countReview: [
    "A04",
    "counts/{id}/review",
    "MANAGER ADMIN",
    z.strictObject({ quantity: z.int().min(0).max(10000000), reason }),
    true,
  ],
  disposeClaim:["A04","inventory/inspections/{id}/disposal",admin,z.strictObject({quantity,reference,reason,certified:z.literal(true)}),true],
  sampleDesk:["A06","sample-openings","WAREHOUSE MANAGER ADMIN"],
  requestOpening:["A06","sample-openings","WAREHOUSE",z.strictObject({bagId:id,destination:id})],
  checkOpening:["A06","sample-openings/{id}/inspect","MANAGER ADMIN",z.strictObject({bagId:id,observed:z.array(z.strictObject({skuId,quantity:z.int().min(0).max(100000)})).min(1).max(200),intact:z.boolean(),seal:id.nullable(),reason,opened:z.literal(true)}),true],
  cancelOpening:["A06","sample-openings/{id}/cancel","WAREHOUSE ADMIN",z.strictObject({reason}),true],
  rejectClaim:["A04","inventory/inspections/{id}/rejection",admin,z.strictObject({reference,reason}),true],
  receiveRejected:["A04","inventory/inspections/{id}/returned","WAREHOUSE",z.strictObject({reference,quantity,reason,checked:z.literal(true)}),true],
  amendPurchase:["A04","procurement/{id}/amend",admin,z.strictObject({reference,reason,cancel:z.boolean(),expectedAt:z.iso.datetime({offset:true}).nullable(),lines:z.array(z.strictObject({skuId,quantity:z.int().min(0).max(100000)} )).max(100)}),true],
  packingRequests:["A05","packing-requests","ADMIN WAREHOUSE"],
  requestPacking:["A05","packing-requests","WAREHOUSE",z.union([z.strictObject({reference,reason,recipeId:id,target:z.int().positive().max(5000),expires:z.iso.datetime({offset:true})}),z.strictObject({reference,reason,plans:z.array(z.strictObject({recipeId:id,target:z.int().positive().max(5000)})).min(1).max(50),expires:z.iso.datetime({offset:true})})])],
  packingDecision:["A05","packing-requests/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  fulfilPacking:["A05","packing-requests/{id}/seal","WAREHOUSE",z.strictObject({checked:z.literal(true)}),true],
  cancelPacking:["A05","packing-requests/{id}/cancel","ADMIN WAREHOUSE",z.strictObject({reason}),true],
  creditQuoteExcel:["A09","credit-quotes/{id}/quotation.xlsx",admin],
  packingSlipExcel:["A05","packing-requests/{id}/slip.xlsx","ADMIN WAREHOUSE"],
  creditQuotes:["A09","credit-quotes",admin],
  quoteCredit:["A09","credit-quotes",admin,z.strictObject({debtor:id,channel:tradeHeader.channel,stockFrom:tradeHeader.stockFrom,reference,reason,expires:z.iso.datetime({offset:true}),dueDate:z.iso.date(),authority:id,lines:z.array(z.strictObject(tradeLine)).min(1).max(100)})],
  quoteDecision:["A09","credit-quotes/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  acceptCreditQuote:["A09","credit-quotes/{id}/accept",admin,z.strictObject({customerOrder:id,reason}),true],
  cancelCreditQuote:["A09","credit-quotes/{id}/cancel",admin,z.strictObject({reason}),true],
  creditPickExcel:["A09","credit-quotes/{id}/pick.xlsx",admin],
  challanExcel:["A09","credit-deliveries/{id}/challan.xlsx",admin],
  requestCreditException:["A09","credit-quotes/{id}/exceptions",admin,z.strictObject({amountPaise:amount.positive(),expires:z.iso.datetime({offset:true}),reason}),true],
  reviewCreditException:["A09","credit-quotes/{id}/exceptions/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  reserveCredit:["A09","credit-quotes/{id}/reserve",admin,z.strictObject({reason,lines:z.array(z.strictObject({skuId,quantity})).min(1).max(100).optional()}),true],
  releaseCredit:["A09","credit-quotes/{id}/release",admin,z.strictObject({reason}),true],
  deliverCreditQuote:["A09","credit-quotes/{id}/delivery",admin,z.strictObject({reference,proof:id,cartons:z.array(z.strictObject({reference:id,lines:z.array(z.strictObject({skuId,quantity})).min(1).max(100)})).min(1).max(50).optional(),lines:z.array(z.strictObject({skuId,quantity})).min(1).max(100).optional()}),true],
  changeRate:["A04","procurement/{id}/rate",admin,z.strictObject({reference,reason,skuId,unitPaise:amount.positive()}),true],
  sealCounts:["A06","seal-counts","WAREHOUSE MANAGER ADMIN"],
  beginSeals:["A06","seal-counts","WAREHOUSE MANAGER",z.strictObject({reference})],
  countSeals:["A06","seal-counts/{id}/reading","WAREHOUSE MANAGER ADMIN",z.strictObject({scanned:z.array(id).max(10000),serials:z.array(id.nullable()).max(10000).optional(),reason,checked:z.literal(true)}),true],
  abandonSeals:["A06","seal-counts/{id}/abandon",admin,z.strictObject({reason}),true],
  supplierChanges:["A04","admin/supplier-changes",admin],
  negotiateCredit:["A04","inventory/inspections/{id}/negotiation",admin,z.strictObject({reference,quantity,creditPaise:amount.positive(),reason}),true],
  reverseInvoice:["A04","procurement/{id}/reversals",admin,z.strictObject({splitId:z.uuid().nullable(),reason}),true],
  reviewChange:["A04","admin/supplier-changes/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  supplierDesk:["A11","admin/supplier-ledger",admin],
  supplierBank:["A11","admin/supplier-bank",admin],
  importSupplierStatement:["A11","admin/supplier-bank/statements",admin,z.strictObject({
    reference,csv:z.string().min(1).max(240000),reason,checked:z.literal(true)})],
  reviewBankDebit:["A11","admin/supplier-bank/{id}/decision",admin,z.discriminatedUnion("decision",[
    z.strictObject({decision:z.literal("MATCH"),entryId:z.uuid(),reason,checked:z.literal(true),dateChecked:z.boolean()}),
    z.strictObject({decision:z.literal("VOID"),entryId:z.null(),reason,checked:z.literal(true)})
  ]),true],
  supplierEntry:["A11","admin/supplier-ledger",admin,z.discriminatedUnion("kind",[
    z.strictObject({...supplierFields,kind:z.literal("ADVANCE"),publisher:id}),
    z.strictObject({...supplierFields,kind:z.literal("PAYMENT"),purchaseReference:id,expectedInvoice:z.string().min(1).max(500).optional()}),
    z.strictObject({...supplierFields,kind:z.literal("ALLOCATE"),purchaseReference:id,advanceReference:id})
  ])],
  supplierDecision:["A11","admin/supplier-ledger/{id}/decision",admin,z.strictObject({approve:z.boolean(),verified:z.boolean(),reason}),true],
  stockHistory:["A04","admin/inventory/{id}/history",admin],
  inspectionCases:["A04","inventory/inspections","ADMIN WAREHOUSE"],
  isolateStock:["A04","inventory/inspections","WAREHOUSE",z.strictObject({reference,skuId,quantity,origin:z.enum(["LOOSE","CUSTOMER_RETURN"]),reason})],
  decideInspection:["A04","inventory/inspections/{id}/decision",admin,z.union([
    z.strictObject({outcome:z.enum(["RESTOCK","WRITE_OFF"]),reason}),
    z.strictObject({outcome:z.literal("RETURN"),purchaseReference:id,reason})]),true],
  dispatchReturn:["A04","inventory/inspections/{id}/dispatch","WAREHOUSE",z.strictObject({reference}),true],
  verifyCredit:["A04","inventory/inspections/{id}/credit",admin,z.strictObject({reference,creditPaise:amount,quantity:quantity.optional(),reason}),true],
  receivePublisherReplacement:["A04","inventory/inspections/{id}/replacements","WAREHOUSE",
    z.strictObject({reference,quantity,barcode:z.string().trim().min(1).max(150),reason,checked:z.literal(true)}),true],
  reviewPublisherReplacement:["A04","inventory/inspections/{id}/replacements/review",admin,
    z.strictObject({receipt:z.uuid(),approved:z.boolean(),reason,checked:z.literal(true)}),true],
  resendPublisherReplacement:["A04","inventory/inspections/{id}/replacements/resend","WAREHOUSE",
    z.strictObject({receipt:z.uuid(),reference,checked:z.literal(true)}),true],
  purchasePdf:["A04","procurement/{id}/document.pdf","ADMIN WAREHOUSE"],
  purchaseExcel:["A04","procurement/{id}/document.xlsx","ADMIN WAREHOUSE"],
  proposeCorrection:["A04","procurement/{id}/corrections",admin,z.strictObject({reference,reason,
    lines:z.array(z.strictObject({skuId,quantity,unitPaise:amount})).min(1).max(100)}),true],
  reviewCorrection:["A04","procurement/{id}/corrections/review",admin,z.strictObject({correctionId:z.uuid(),approve:z.boolean(),reason}),true],
  resolveCount:["A04","counts/{id}/resolve",admin,z.strictObject({action:z.enum(["ADJUST","RECOUNT"]),reason}),true],
  purchase: [
    "A04",
    "procurement",
    "ADMIN",
    z.union([
      z.strictObject({reference,skuId,edition:id.optional(),quantity,destination:id,publisher:id,expectedAt:z.iso.datetime({offset:true})}),
      z.strictObject({reference,destination:id,publisher:id,expectedAt:z.iso.datetime({offset:true}),
        lines:z.array(z.strictObject({skuId,edition:id.optional(),quantity})).min(1).max(100)})
    ]),
  ],
  closePurchaseDraft: [
    "A04",
    "procurement/{id}/close-draft",
    "ADMIN",
    z.strictObject({reason}),
    true,
  ],
  signPurchase: [
    "A04",
    "procurement/{id}/approve",
    "ADMIN",
    z.strictObject({}),
    true,
  ],
  acceptGoods: [
    "A04",
    "procurement/{id}/receive",
    "WAREHOUSE",
    z.union([z.strictObject({reference,quantity}),
      z.strictObject({reference,lines:z.array(z.strictObject({skuId,quantity})).min(1).max(100)})]),
    true,
  ],
  splitInvoice:["A04","procurement/{id}/invoices",admin,z.strictObject({reference,invoiceDate:z.iso.date(),
    lines:z.array(z.strictObject({skuId,quantity,unitPaise:amount.positive()})).min(1).max(100)}),true],
  matchInvoice: [
    "A04",
    "procurement/{id}/match",
    "ADMIN",
    z.union([
      z.strictObject({reference,quantity,unitPaise:amount,invoiceDate:z.iso.date()}),
      z.strictObject({reference,invoiceDate:z.iso.date(),lines:z.array(z.strictObject({skuId,quantity,unitPaise:amount})).min(1).max(100)})
    ]),
    true,
  ],
  serviceEvents: ["A13", "admin/events", "ADMIN"],
  schoolSetup: ["A13", "admin/school-setup", admin],
  proposeSchool: ["A13", "admin/school-setup", admin, z.strictObject({
    code:z.string().regex(/^[A-Z][A-Z0-9-]{1,29}$/),name:z.string().trim().min(2).max(140),
    commissionBps:z.int().min(0).max(10000),expensePaise:amount,reason,checked:z.literal(true)
  })],
  decideSchool: ["A13", "admin/school-setup/{id}/decision", admin, z.strictObject({
    approve:z.boolean(),reason,checked:z.literal(true)
  })],
  eventSwitch: [
    "A13",
    "admin/events/{id}/status",
    "ADMIN",
    z.strictObject({ active: z.boolean(), reason }),
    true,
  ],
  returnPolicies:["A09","return-policies",admin],
  proposeReturnPolicy:["A09","return-policies",admin,z.strictObject({debtor:id,days:z.int().min(0).max(3650),effective:z.iso.date(),allowException:z.boolean(),reason,reference})],
  reviewReturnPolicy:["A09","return-policies/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  correctExpense:["A11","accounting/corrections",admin,z.strictObject({reference,reason,journalId:z.string().regex(/^[1-9][0-9]{0,18}$/),replacementPaise:amount})],
  financialBooks:["A12","reports/financial-books",admin],
  schoolRegister:["A12","reports/school-register",admin],
  schoolExcel:["A12","reports/school-register.xlsx",admin],
  financialExcel:["A12","reports/financial-books.xlsx",admin],
  accountingDesk:["A11","accounting",admin],
  changeCommission:["A11","accounting/commission-vouchers/{id}/changes",admin,z.strictObject({reference,reason,kind:z.enum(["RECOVERY","CORRECTION","RECEIPT"]),recovery:z.uuid().optional(),amountPaise:amount,proof:id.optional()}),true],
  decideCommissionChange:["A11","accounting/commission-changes/{id}/review",admin,z.strictObject({reason,approve:z.boolean()}),true],
  saleCosts:["A20","reports/sale-costs",admin],
  requestSaleCost:["A20","reports/sale-costs/requests",admin,z.strictObject({reference,reason,parts:z.array(z.strictObject({purchase:z.uuid(),units:quantity})).min(2).max(100).optional(),source:z.string().min(1).max(300),line:z.string().regex(/^[1-9][0-9]{0,17}$/).optional(),purchase:z.uuid().optional()})],
  reviewSaleCost:["A20","reports/sale-costs/requests/{id}/review",admin,z.strictObject({reason,approve:z.boolean()}),true],
  tradeSchools:["A20","reports/trade-schools",admin],
  proposeTradeLink:["A20","reports/trade-schools/links",admin,z.strictObject({reference,reason,debtor:z.string().trim().min(1).max(150),invoice:z.uuid().optional(),event:id.optional(),schoolCode:id.optional(),unlink:z.boolean().optional(),revision:z.int().positive(),accountVersion:z.int().positive(),eventVersion:z.int().positive().optional()})],
  reviewTradeLink:["A20","reports/trade-schools/links/{id}/review",admin,z.strictObject({reason,approve:z.boolean()}),true],
  schoolDirectory:["A20","reports/school-directory",admin],
  linkSchool:["A20","reports/events/{id}/school",admin,z.strictObject({reference,reason,schoolCode:id.optional(),name:z.string().trim().min(2).max(150).optional(),year:z.int().min(1900).max(2199).optional(),unlink:z.boolean().optional()}),true],
  decideSchoolLink:["A20","reports/school-links/{id}/review",admin,z.strictObject({reason,approve:z.boolean()}),true],
  schoolProfit:["A20","reports/school-profit",admin],
  profitExcel:["A20","reports/school-profit.xlsx",admin],
  requestCommissionPayment:["A11","accounting/commission-vouchers",admin,z.strictObject({reference,agreement:z.uuid(),legacyPayee:z.string().trim().min(2).max(100).optional(),amountPaise:amount.positive(),reason})],
  reviewCommissionPayment:["A11","accounting/commission-vouchers/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  finishCommissionPayment:["A11","accounting/commission-vouchers/{id}/finish",admin,z.strictObject({paid:z.boolean(),proof:id.optional(),reason}),true],
  proposeCommission:["A11","accounting/agreements",admin,z.strictObject({reference,reason,school:id,predecessor:z.uuid().optional(),payee:z.string().trim().min(2).max(100).optional(),additional:ids.optional(),starts:z.iso.date(),ends:z.iso.date(),bps:z.int().min(1).max(10000).optional(),fixedPaise:amount.positive().optional(),capPaise:amount.positive().optional(),excluded:z.array(skuId).max(200)})],
  requestPeriodClose:["A11","accounting/periods",admin,z.strictObject({reference,reason,ends:z.iso.date()})],
  reviewAccounting:["A11","accounting/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  splitBankMatch:["A11","bank-statements/rows/{id}/allocate",admin,z.strictObject({reason,feePaise:amount.optional(),portions:z.array(z.strictObject({journalId:z.string().regex(/^[1-9][0-9]{0,18}$/),amountPaise:amount.positive()})).min(1).max(100)}),true],
  correctBankMap:["A11","bank-statements/journals/{id}/correct",admin,z.strictObject({reason,reference,account:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{1,31}$/),rail:z.enum(["BANK","UPI"])}),true],
  undoBankMatch:["A11","bank-statements/rows/{id}/undo",admin,z.strictObject({reason,reference}),true],
  reviewBankChange:["A11","bank-statements/changes/{id}/review",admin,z.strictObject({reason,approve:z.boolean()}),true],
  matchSettlement:["A11","bank-statements/rows/{id}/settle",admin,z.strictObject({reason,feePaise:amount.optional(),journalIds:z.array(z.string().regex(/^[1-9][0-9]{0,18}$/)).min(1).max(100)}),true],
  allocateLegacyCost:["A20","costs/allocations",admin,z.strictObject({invoice:z.uuid(),source:z.string().min(1).max(300).optional(),reference,reason,lines:z.array(z.strictObject({sku:id,cost:amount})).min(1).max(1000)})],
  reviewLegacyCost:["A20","costs/allocations/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  attributionDesk:["A20","costs/attribution",admin],
  addCostBill:["A20","costs/bills",admin,z.strictObject({reference,proof:id,payee:z.string().trim().min(2).max(100),amountPaise:amount.positive(),reason})],
  reviewCostBill:["A20","costs/bills/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  proposeCostPlan:["A20","costs/sources/{id}/plans",admin,z.strictObject({reference,reason,category:z.enum(["FREIGHT","HANDLING","WAGES","DELIVERY","PACKING","OTHER"]),basis:z.enum(["MANUAL","UNITS","VALUE"]),lines:z.array(z.strictObject({kind:z.enum(["DIRECT","SHARED","LANDED"]),target:id,amountPaise:amount.positive().optional(),estimate:id.optional()})).max(100)}),true],
  reviewCostPlan:["A20","costs/plans/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  costDesk:["A20","costs",admin],
  proposePublisherTerm:["A20","costs/terms",admin,z.strictObject({reference,reason,alternate:z.boolean().optional(),publisher:id,sku:id.optional(),edition:id.optional(),starts:z.iso.date(),ends:z.iso.date(),minimum:quantity,maximum:quantity,fixedPaise:amount.positive().optional(),discountBps:z.int().min(0).max(9999).optional()})],
  reviewPublisherTerm:["A20","costs/terms/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  mapBankEntries:["A11","bank-statements/mappings",admin,z.strictObject({reason,account:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{1,31}$/),rail:z.enum(["BANK","UPI"]),journalIds:z.array(z.string().regex(/^[1-9][0-9]{0,18}$/)).min(1).max(100)})],
  reviewBankMap:["A11","bank-statements/mappings/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  bankDesk:["A11","bank-statements",admin],
  importBankStatement:["A11","bank-statements",admin,z.strictObject({reference,account:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{1,31}$/),rows:z.array(z.strictObject({date:z.iso.date(),rail:z.enum(["BANK","UPI"]),direction:z.enum(["IN","OUT"]),reference,amountPaise:amount.positive(),reversalOf:id.optional()})).min(1).max(500)})],
  reviewBankRow:["A11","bank-statements/rows/{id}/review",admin,z.strictObject({approve:z.boolean(),reason,feeRefundPaise:amount.optional(),journalId:z.string().regex(/^[1-9][0-9]{0,18}$/).optional()}),true],
  customerActions:["A09","customer-actions",admin],
  receiveCustomerReturn:["A09","trade/{id}/returns",admin,z.strictObject({reference,reason,proof:id,exception:reason.optional(),replacement:z.strictObject({reference,proof:id,dueDate:z.iso.date(),lines:z.array(z.strictObject({skuId,quantity,unitPaise:amount.positive()})).min(1).max(100)}).optional(),lines:z.array(z.strictObject({skuId,quantity,damaged:z.int().nonnegative().max(100000)})).min(1).max(100)}),true],
  requestDisbursement:["A09","customer-settlements/{id}/refund",admin,z.strictObject({reference,reason,proof:id,amountPaise:amount.positive()}),true],
  requestSettlementReversal:["A09","customer-settlements/{id}/reverse",admin,z.strictObject({reference,reason,proof:id,amountPaise:amount.positive().optional()}),true],
  reviewCustomerAction:["A09","customer-actions/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  finishCustomerRefund:["A09","customer-actions/{id}/finish",admin,z.strictObject({paid:z.boolean(),reference,reason}),true],
  settlementDesk:["A09","customer-settlements",admin],
  settlementExcel:["A09","customer-settlements/{id}/document.xlsx",admin],
  customerReceipt:["A09","customer-settlements/receipts",admin,z.strictObject({debtor:id,reference,proof:id,reason,amountPaise:amount.positive(),allocations:paymentSplits})],
  applyCustomerBalance:["A09","customer-settlements/{id}/apply",admin,z.strictObject({reference,reason,allocations:paymentSplits.min(1)}),true],
  customerCreditNote:["A09","trade/{id}/credit-notes",admin,z.strictObject({reference,reason,proof:id,lines:z.array(z.strictObject({skuId,amountPaise:amount.positive()})).min(1).max(100)}),true],
  reviewSettlement:["A09","customer-settlements/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  routeChecks:["A10","route-checks",admin],
  checkRepresentative:["A10","route-checks/representative",admin,z.strictObject({...checkEvidence,debtor:id,authority:id,representative:id,displayName:z.string().trim().min(2).max(100),expires:z.iso.date(),disabled:z.boolean()})],
  mapRoutePublisher:["A10","route-checks/publisher",admin,z.strictObject({...checkEvidence,invoice:z.uuid(),sku:id,publisher:id})],
  reviewRouteCheck:["A10","route-checks/{id}/review",admin,routeReview,true],
  routeAgreements:["A10","route-agreements",admin],
  proposeRouteTerms:["A10","route-agreements/proposals",admin,z.strictObject({...routeEvidence,reference,debtor:id,authority:id,representative:id,methods:z.array(z.enum(["BANK","REMIT","SETOFF"])).max(3),publishers:ids,expires:z.iso.date(),revision:z.int().nonnegative(),proof:id,reason})],
  reviewRouteTerms:["A10","route-agreements/{id}/review",admin,routeReview,true],
  disputeRoute:["A10","trade/{id}/disputes",admin,z.strictObject({reason,proof:id,reference}),true],
  resolveRoute:["A10","trade/disputes/{id}/resolution",admin,z.strictObject({reason,proof:id}),true],
  collectionDesk:["A10","collections/history",admin],
  declineCollection:["A10","collections/{id}/decline",admin,z.strictObject({reason}),true],
  reverseCollection:["A10","collections/{id}/reversals",admin,z.strictObject({allocations:publisherParts.optional(),reason,reference,proof:id,amountPaise:amount.positive()}),true],
  reviewCollectionReversal:["A10","collection-reversals/{id}/decision",admin,z.strictObject({reason,approve:z.boolean()}),true],
  tradeList: ["A09", "trade", admin],
  tradeDraft: [
    "A09",
    "trade",
    admin,
    z.union([z.strictObject({...tradeHeader,...tradeLine}),z.strictObject({...tradeHeader,lines:z.array(z.strictObject(tradeLine)).min(1).max(100)})]),
  ],
  tradeConfirm: ["A09", "trade/{id}/confirm", admin, z.strictObject({}), true],
  collection: [
    "A10",
    "trade/{id}/collections",
    admin,
    z.strictObject({
      kind: z.enum(["BANK", "COLLECT", "REMIT","SETOFF"]),
      publisher:id.optional(),agreement:id.optional(),allocations:publisherParts.optional(),
      amountPaise: amount,
      reference,
      proof: id,
    }),
    true,
  ],
  verifyCollection: [
    "A10",
    "collections/{id}/verify",
    admin,
    z.strictObject({}),
    true,
  ],
  activate: ["A01","staff/activate","PUBLIC",z.strictObject({
    invitation:z.string().regex(/^[a-f0-9]{64}$/), password:z.string().min(15).max(128),
    seed:z.string().regex(/^[A-Z2-7]{32}$/),otp:z.string().regex(/^[0-9]{6}$/)
  })],
  inviteStaff: ["A01","admin/staff/invite",admin,z.strictObject({
    userId:id, email:z.email().max(254),locationId:id,
    role:z.enum(["CASHIER","WAREHOUSE","MANAGER","REVIEWER","PACKER","ADMIN"])
  })],
  staffAccess:["A01","admin/staff",admin],
  manageStaff:["A01","admin/staff/{id}",admin,z.strictObject({action:z.enum(["REVOKE","RESEND"]),reason})],
  allocateOffline:["A08","offline/grants",cash,z.union([z.strictObject({shiftId,skuId,quantity:z.int().min(1).max(100)}),z.strictObject({shiftId,loose:z.array(z.strictObject({skuId,quantity})).max(100),bagIds:z.array(id).max(10)})])],
  offlineStatus:["A08","offline/current",cash],
  deviceCheck:["A08","offline/check","PUBLIC",z.strictObject({grantId:z.uuid(),deviceSecret:z.string().regex(/^[a-f0-9]{64}$/)})],
  stepUp:["A01","sessions/verify",admin,z.strictObject({otp:z.string().regex(/^[0-9]{6}$/)})],
  requestRecovery:["A08","admin/offline/{id}/recovery",admin,z.strictObject({
    returnedBags,
    sequence:quantity,entries:z.array(offlineEntry).max(100),counts:z.array(z.int().min(0).max(100)).min(1).max(100),
    cashPaise:amount,pieces,deviceSecured:z.boolean(),verified:z.literal(true),reason
  })],
  decideRecovery:["A08","admin/recovery/{id}/decision",admin,z.strictObject({approve:z.boolean(),reason})],
  offlineReview:["A08","admin/offline",admin],
  syncOffline:["A08","offline/grants/{id}/sales",cash,offlineEntry],
  returnOffline:["A08","offline/grants/{id}/return",cash,z.strictObject({
    returnedBags,
    shiftId,sequence:quantity,counts:z.array(z.int().min(0).max(100)).max(100).optional(),remaining:z.int().min(0).max(100),countConfirmed:z.literal(true)
  })],
  login: [
    "A01",
    "sessions",
    "PUBLIC",
    z.strictObject({ userId: id, password: z.string().min(1).max(128), otp:z.string().regex(/^[0-9]{6}$/).optional(),deviceSecret:z.string().regex(/^[a-f0-9]{64}$/).optional() }),
  ],
  logout: ["A01", "logout", staff, z.strictObject({})],
  me: ["A01", "me", staff],
  openShift: [
    "A01",
    "shifts",
    cash,
    z.strictObject({ locationId: id, deviceId: id, openingCashPaise: amount }),
  ],
  requestPayout:["A12","cash-payouts",cash,z.strictObject({shiftId:z.uuid(),reference,payee:z.string().trim().min(2).max(100),amountPaise:amount.positive(),reason})],
  reviewPayout:["A12","cash-payouts/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  finishPayout:["A12","cash-payouts/{id}/result","CASHIER ADMIN",z.strictObject({paid:z.boolean(),proof:id.optional(),reason}),true],
  investigateShift:["A12","shifts/{id}/investigation",admin,z.strictObject({action:z.enum(["TAKE","NOTE","FINDING","RETURN"]),proof:id,reason}),true],
  signShift:["A12","shifts/{id}/sign",admin,z.strictObject({proof:id,reason,verified:z.literal(true),variancePaise:z.int()}),true],
  correctDeposit:["A12","safe-deposits/{id}/corrections",admin,z.strictObject({reference,reason}),true],
  decideDepositCorrection:["A12","deposit-corrections/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  depositCash:["A12","safe-deposits",admin,z.strictObject({reference:z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),reason,moveIds:z.array(z.uuid()).min(1).max(100),amountPaise:amount.positive()})],
  reviewDeposit:["A12","safe-deposits/{id}/review",admin,z.strictObject({approve:z.boolean(),reason}),true],
  cashDesk:["A12","cash-custody","CASHIER ADMIN"],
  offerCash:["A12","cash-custody/offers",cash,z.strictObject({reference,reason,amountPaise:amount.positive(),recipient:z.uuid().nullable(),shiftId:z.uuid()})],
  signCash:["A12","cash-custody/{id}/sign","CASHIER ADMIN",z.strictObject({accept:z.boolean(),reason}),true],
  recountCash:["A12","cash-custody/{id}/counts",cash,z.strictObject({pieces,reason}),true],
  closeShift: [
    "A12",
    "shifts/{id}/close",
    cash,
    z.strictObject({ countPaise: amount, pieces }),
    true,
  ],
  aliases:["A02","admin/catalogue/aliases",admin],
  addAlias:["A02","admin/catalogue/aliases",admin,z.strictObject({skuId,label:z.string().trim().min(2).max(120),kind:z.enum(["NAME","ISBN"]),reason})],
  retireAlias:["A02","admin/catalogue/aliases/{id}/retire",admin,z.strictObject({reason}),true],
  products: ["A02", "products", staff],
  availability: ["A04", "inventory/availability", staff],
  receive: [
    "A04",
    "receipts-of-goods",
    "WAREHOUSE",
    z.strictObject({ skuId, quantity, reference }),
  ],
  requisitionPdf:["A05","requisitions/{id}/slip.pdf",admin],
  requisitionExcel:["A05","requisitions/{id}/slip.xlsx",admin],
  requisitions:["A05","requisitions","ADMIN WAREHOUSE"],
  submitRequisition:["A05","shortages/{id}/submit",admin,z.strictObject({kind:z.enum(["PURCHASE","TRANSFER"]),expectedAt:z.iso.datetime({offset:true}),reason,quantity,planVersion:z.int().positive()}),true],
  reviewRequisition:["A05","requisitions/{id}/review",admin,z.strictObject({decision:z.enum(["APPROVED","REJECTED","CANCELLED","SUPERSEDED"]),reason}),true],
  convertRequisition:["A05","requisitions/{id}/convert","ADMIN WAREHOUSE",z.strictObject({confirmed:z.literal(true)}),true],
  supplyPlan: ["A05","shortages/{id}/plan","ADMIN MANAGER"],
  revisePlan: ["A05","shortages/{id}/plan",admin,z.strictObject({
    target:z.int().min(0).max(100000),pack:quantity,minimum:z.int().min(0).max(100000),
    neededBy:z.iso.datetime({offset:true}).nullable(),reason
  }),true],
  restock: ["A05", "shortages", staff],
  schoolFulfilment:["A06","school-fulfilment","WAREHOUSE MANAGER ADMIN"],
  schoolRoutes:["A06","admin/school-routes",admin],
  proposeSchoolRoute:["A06","admin/school-routes",admin,z.strictObject({
    school:id,previous:z.uuid().nullable(),destinations:ids,reason,checked:z.literal(true)
  })],
  decideSchoolRoute:["A06","admin/school-routes/{id}/decision",admin,z.strictObject({
    approve:z.boolean(),reason,checked:z.literal(true)
  })],
  schoolWorkflow:["A06","school-workflow","WAREHOUSE MANAGER ADMIN"],
  trainingReplay:["A06","training/eastern-carrier","WAREHOUSE MANAGER ADMIN"],
  bagTransfers:["A06","sealed-transfers","WAREHOUSE"],
  sendBag:["A06","sealed-transfers","WAREHOUSE",z.strictObject({bagId:id,seal:id,reference,destination:id,expectedAt:z.iso.datetime({offset:true}),checked:z.literal(true)})],
  receiveBag:["A06","sealed-transfers/{id}/receive","WAREHOUSE",z.strictObject({bagId:id,seal:id,reference,checked:z.literal(true),contentsChecked:z.literal(true).optional()})],
  deliveryDesk:["A06","delivery-exceptions","WAREHOUSE MANAGER ADMIN"],
  returnInventory:["A04","inventory/returns","WAREHOUSE MANAGER ADMIN"],
  searchReturn:["A04","inventory/returns/{id}/search","WAREHOUSE",z.strictObject({place:z.string().trim().min(1).max(100),reason,checked:z.literal(true)}),true],
  inspectReturn:["A04","inventory/returns/{id}/inspect","WAREHOUSE",z.strictObject({quantity,barcode:z.string().trim().min(1).max(150),condition,reason,checked:z.literal(true)}),true],
  proposeReturnLoss:["A04","inventory/returns/{id}/loss","WAREHOUSE",z.strictObject({quantity,reason,checked:z.literal(true)}),true],
  reviewReturnLoss:["A04","inventory/returns/{id}/decision",admin,z.strictObject({loss:z.uuid(),approved:z.boolean(),reason,checked:z.literal(true)}),true],
  rejectDelivery:["A06","delivery-exceptions/{id}/reject","WAREHOUSE",z.strictObject({bagId:id,kind:issue,expected:id,observed:deliveryCounts,reason,checked:z.literal(true)})],
  returnDelivery:["A06","delivery-exceptions/{id}/return","WAREHOUSE",z.strictObject({bagId:id,reference,counted:deliveryCounts,checked:z.literal(true)})],
  packReplacement:["A06","delivery-exceptions/{id}/pack","WAREHOUSE",z.strictObject({recipeId:id,checked:z.literal(true)})],
  packingDesk:["A06","packing","WAREHOUSE"],
  packingHistory:["A06","packing/{id}/history","WAREHOUSE"],
  bulkPack:["A06","packing","WAREHOUSE",z.strictObject({reason,checked:z.literal(true),
    plans:z.array(z.strictObject({recipeId:id,quantity:z.int().positive().max(50)})).min(1).max(50)})],
  breakBag:["A06","packing/{id}/open","WAREHOUSE",z.strictObject({reason,checked:z.literal(true),recipeId:id.nullable()})],
  curriculum:["A06","admin/curriculum",admin],
  proposeRecipe:["A06","admin/curriculum",admin,z.strictObject({
    eventId:id,previous:id.nullable(),reason,academicYear:z.string().regex(/^20\d{2}-\d{2}$/).refine(s=>(Number(s.slice(0,4))+1)%100===Number(s.slice(-2))),
    classLabel:z.string().trim().min(1).max(40),section:z.string().trim().min(1).max(40).nullable(),
    language2:z.string().trim().min(1).max(50).nullable(),language3:z.string().trim().min(1).max(50).nullable(),
    kind:z.enum(["COMBINED","BOOKS","STATIONERY"]),
    items:z.array(z.strictObject({skuId,quantity:z.int().min(1).max(100),edition:z.string().trim().min(1).max(80),optional:z.boolean()})).min(1).max(100)
  })],
  decideRecipe:["A06","admin/curriculum/{id}/decision",admin,z.strictObject({approve:z.boolean(),reason}),true],
  seal: [
    "A06",
    "bags",
    "WAREHOUSE",
    z.strictObject({ recipeId: id, bagId: id }),
  ],
  bag: ["A06", "bags/{id}", staff],
  heldCarts:["A07","sales/held",cash],
  holdCart:["A07","sales/held",cash,z.strictObject({saleIntentId,shiftId,cartRevision:quantity,
    fulfilmentMode:z.enum(["IMMEDIATE","SEPARATE"]),groups})],
  cancelCart:["A07","sales/held/{id}/cancel",cash,z.strictObject({shiftId}),true],
  quote: [
    "A07",
    "sales/quotes",
    cash,
    z.strictObject({
      saleIntentId,
      cartRevision: quantity,
      shiftId,
      fulfilmentMode: z.enum(["IMMEDIATE", "SEPARATE"]),
      groups,
    }),
  ],
  counterDiscounts: ["A07", "admin/counter-discounts", admin],
  proposeCounterDiscount: [
    "A07",
    "admin/counter-discounts",
    admin,
    z.discriminatedUnion("kind", [
      z.strictObject({
        locationId: id,
        kind: z.literal("PERCENT"),
        value: z.int().min(0).max(5000),
        minimumPaise: amount,
        reason,
        previous: id.nullable(),
      }),
      z.strictObject({
        locationId: id,
        kind: z.literal("AMOUNT"),
        value: amount,
        minimumPaise: amount,
        reason,
        previous: id.nullable(),
      }),
    ]),
  ],
  decideCounterDiscount: [
    "A07",
    "admin/counter-discounts/{id}/decision",
    admin,
    z.strictObject({ approve: z.boolean() }),
    true,
  ],
  checkout: [
    "A07",
    "sales/checkout",
    cash,
    z.union([
      z.strictObject({ ...cashCommand, handoverConfirmed: z.literal(true) }),
      z.strictObject({
        ...cashCommand,
        reservationConfirmed: z.literal(true),
        backorderConfirmed: z.literal(true).optional(),
      }),
    ]),
    true,
  ],
  pickupWatch: ["A07", "admin/pickup-watch", "ADMIN"],
  reviewPickup: [
    "A07",
    "admin/pickup-watch/{id}",
    "ADMIN",
    z.strictObject({ reason, pickupVersion: z.int().positive() }),
    true,
  ],
  myPickups: ["A07", "sales/pickups", cash],
  requestCancellation: ["A07","sales/pickups/{id}/refund-request",cash,z.strictObject({reason}),true],
  decideCancellation: ["A07","admin/pickup-refunds/{id}/decision",admin,z.strictObject({approve:z.boolean(),reason}),true],
  cancelPickup: [
    "A07",
    "sales/pickups/{id}/cancel",
    cash,
    z.strictObject({ requestId:z.uuid(), countConfirmed:z.literal(true) }),
    true,
  ],
  replacePickup: [
    "A07",
    "sales/pickups/{id}/replace",
    cash,
    z.strictObject({ reason }),
    true,
  ],
  inspectPickup: [
    "A07",
    "sales/pickups/check",
    "PACKER WAREHOUSE",
    z.strictObject({ proof: pickupCode }),
  ],
  issuePickup: [
    "A07",
    "sales/pickups/{id}/issue",
    "PACKER WAREHOUSE",
    z.strictObject({
      proof: pickupCode,
      confirmed: z.literal(true),
      lines: z
        .array(z.strictObject({ line: quantity, quantity }))
        .min(1)
        .max(1000)
        .optional(),
    }),
    true,
  ],
  command: ["A08", "commands/{id}", staff],
  invoice: ["A07", "invoices/{id}", staff],
  pdf: ["A07", "receipts/{id}/pdf", staff],
  recovery: ["A07", "sales/intents/{id}/recovery", cash],
  updates: ["A08", "events", staff],
  report: ["A12", "reports/shift-control", admin],
  excel: ["A12", "reports/shift-control.xlsx", admin],
  audit: ["A13", "audit", admin],
  economics: ["A20", "admin/school-results", admin],
  shopDesk: ["A17", "admin/bookshop", admin],
  familyRegister: ["A17", "admin/bookshop/{id}/orders", admin],
  familyReport: ["A17", "admin/bookshop/{id}/order-report", admin],
  shopLists: ["A17", "admin/bookshop/lists", admin],
  publishNotice: ["A17", "admin/bookshop/{id}/collection",admin,publishNotice,true],
  events: ["A16", "public/events", "PUBLIC"],
  findBooklists: ["A16", "public/booklists", "PUBLIC"],
  catalogue: ["A16", "public/events/{id}/catalogue", "PUBLIC"],
  guestSession: ["A16", "guest/sessions", "PUBLIC", z.strictObject({})],
  guestLogout: ["A16", "guest/logout", guest, z.strictObject({})],
  familyOrders: ["A16", "guest/orders", guest],
  restoreToFamily: [
    "A16", "guest/restore", guest,
    z.strictObject({ id: z.uuid(), secret: z.string().min(12).max(128) }),
  ],
  replaceRestoreSecret: ["A16", "guest/orders/{id}/restore-secret", guest, z.strictObject({}), true],
  draft: ["A16", "guest/orders", guest, z.strictObject({ eventId: id })],
  estimate: [
    "A16",
    "guest/orders/{id}/quotes",
    guest,
    z.strictObject({ recipeId: id, exclude: ids }),
    true,
  ],
  submit: [
    "A16",
    "guest/orders/{id}/submit",
    guest,
    z.strictObject({ quoteId: id }),
    true,
  ],
  withdraw: [
    "A16",
    "guest/orders/{id}/withdraw",
    guest,
    z.strictObject({ reason }),
    true,
  ],
  recover: [
    "A16",
    "guest/recover",
    "PUBLIC",
    z.strictObject({ id, secret: z.string().min(12).max(128) }),
  ],
  guestUpdates: ["A16","guest/updates",guest],
  track: ["A16", "guest/orders/{id}", guest],
  queue: ["A17", "events/{id}/orders", "REVIEWER CASHIER PACKER"],
  claim: ["A17", "orders/{id}/claim", "REVIEWER", z.strictObject({}), true],
  approve: ["A17", "orders/{id}/approve", "REVIEWER", z.strictObject({}), true],
  revise: [
    "A17",
    "orders/{id}/revise",
    "REVIEWER",
    z.strictObject({ remove: ids, reason }),
    true,
  ],
  amend: [
    "A16",
    "guest/orders/{id}/amend",
    guest,
    z.strictObject({ remove: ids.min(1) }),
    true,
  ],
  reject: [
    "A17",
    "orders/{id}/reject",
    "REVIEWER",
    z.strictObject({ reason }),
    true,
  ],
  tender: ["A18", "guest/orders/{id}/tender", guest, z.strictObject({}), true],
  cash: [
    "A18",
    "orders/{id}/cash",
    cash,
    z.strictObject({ amountPaise: amount }),
    true,
  ],
  pack: [
    "A18",
    "orders/{id}/pack",
    "PACKER",
    z.strictObject({
      books: z.literal(true),
      notebooks: z.literal(true),
      stationery: z.literal(true),
    }),
    true,
  ],
  proof: ["A18", "guest/orders/{id}/proof", guest, z.strictObject({}), true],
  handover: [
    "A18",
    "fulfilments/{id}/handover",
    "PACKER",
    z.strictObject({ proof: z.string().min(6).max(64), skuIds: ids.min(1) }),
    true,
  ],
  stage: [
    "A03",
    "imports",
    staff,
    z.strictObject({ csv: z.string().max(1200000) }),
  ],
  imports: ["A03", "imports", staff],
  reviseImport: ["A03","imports/{id}/revisions",staff,z.strictObject({csv:z.string().max(1200000),reason}),true],
  importHistory: ["A03","imports/{id}/history",staff],
  checkImport: ["A03", "imports/{id}/check", admin],
  publisherDirectory: ["A03", "admin/publishers", admin],
  publish: ["A03", "imports/{id}/post", admin, z.strictObject({reviewKey:z.string().regex(/^[a-f0-9]{64}$/).optional()}), true],
  refund: [
    "A11",
    "returns",
    cash,
    z.strictObject({ invoiceId: id, skuId, quantity, reason }),
  ],
  requests: ["A13", "approvals", admin],
  authorize: ["A13", "approvals/{id}/confirm", admin, z.strictObject({}), true],
};
