import { z } from "zod";
import {deliveryDeskResponse,deliveryResult} from "./deliveries.ts";
import {returnInventory,returnAction,publisherClaim} from "./returns.ts";
import { fulfilmentResponse } from "./fulfilment.ts";
import { workflowResponse } from "./workflow.ts";
const id = z.string(),
  qty = z.int().nonnegative(),
  date = z.iso.datetime({ offset: true }),
  page = { nextCursor: id.nullable() };
const version = z.int().positive();
const bankControl=z.object({statementPaise:qty,bankPaise:qty,matched:qty,openDebits:qty,openPayments:qty,invalid:qty});
const product = z.object({
  skuId: id,
  title: id,
  pricePaise: qty,
  available: qty,
  barcode: id.nullable(),
  suggestion: z.boolean().optional(),
});
const line = z.object({
  pickupLine: version.optional(),edition:id.optional(),recipeVersion:version.optional(),
  skuId: id,
  title: id,
  pricePaise: qty,
  quantity: qty,
  available: qty,
  discountPaise: qty.optional(),
  netPaise: qty.optional(),
  disposition: z.enum(["HAND_OVER", "EXCLUDE", "LATER"]),
});
const groups = z.array(
  z.object({
    groupId: id,
    bagId: id.optional(),
    recipeId: id.optional(),
    pricing: z
      .object({
        ruleId: id.nullable(),
        rateBps: qty,
        eligible: z.boolean(),
        discountPaise: qty,
        fullSetPaise: qty,
        netPaise: qty,
        reductionPaise: z.int(),
      })
      .optional(),
    items: z.array(line),
  }),
);
const outstanding = z
  .array(
    z.object({
      skuId: id,
      units: qty,
      location: id,
      ready: qty.optional(),
      waiting: qty.optional(),
    }),
  )
  .optional();
const counterDiscount = z.object({
  ruleId: id.nullable(),
  kind: z.enum(["PERCENT", "AMOUNT"]).nullable(),
  value: qty,
  minimumPaise: qty,
  eligible: z.boolean(),
  discountPaise: qty,
  netPaise: qty,
});
const receiptTender = z.object({
  kind: z.enum(["CASH", "CARD"]),
  amountPaise: qty,
  reference: id.optional(),
});
const ticket = z.object({
  outstandingLines: outstanding,
  invoiceId: id,
  invoiceNumber: id,
  receiptId: id,
  commandId: id,
  paymentStatus: z.literal("PAID"),
  fulfilmentStatus: z.enum(["FULFILLED", "RESERVED"]),
  proof: id.optional(),
  groups,
  counterDiscount: counterDiscount.optional(),
  tenders: z.array(receiptTender).optional(),
  totalPaise: qty,
  changePaise: qty,
});
const transferBase = {
  id,
  reference: id,
  skuId: id,
  quantity: qty,
  received: qty,
  remaining: qty,
  destination: id,
  expectedAt: date,
  version,
  state: id,
};
const transfer = z.object({ ...transferBase, origin: id, sender: id });
const booklist=z.object({recipeId:id,recipeVersion:version.optional(),academicYear:id.optional(),classLabel:id,
 section:id.nullable().optional(),language2:id.nullable().optional(),language3:id.nullable().optional(),kind:id.optional(),
 items:z.array(z.object({skuId:id,title:id,quantity:version,pricePaise:qty,category:id.nullable().optional(),edition:id.optional(),optional:z.boolean().optional()}).passthrough())});
const packed=z.object({id,recipeId:id,items:booklist.shape.items});
const proposal=z.object({id,eventId:id,previous:id.nullable(),proposer:id,reason:id,detail:booklist,created:date,
 reviewer:id.nullable(),decision:id.nullable(),approved:z.boolean().nullable(),version});
const supplierEntry=z.object({id,reference:id,publisher:id,kind:id,amountPaise:qty,proposer:id,reason:id,
  paymentInvoice:id.nullable().optional(),documentSource:id.nullable().optional(),
  purchaseReference:id.nullable(),advanceReference:id.nullable(),created:date,reviewer:id.nullable(),decision:id.nullable(),state:id,version});
const sealResult=z.object({count:qty,missing:z.array(id),unexpected:z.array(id),serialIssues:z.array(id).nullable()});
const sealCount=z.object({id,loc:id,reference:id,counter:id,reviewer:id.nullable(),state:id,version,reason:id.nullable(),
  created:date,expected:qty.optional(),serialsOnFile:qty.nullable().optional(),first:sealResult.optional(),second:sealResult.optional()});
const adjustment=z.object({id,version,state:id,proposer:id,created:date,reviewer:id.nullable(),decision:id.nullable(),
 snapshot:z.object({kind:id,source:id,reference:id,publisher:id,valuePaise:qty,creditPaise:qty.optional(),reason:id,
 invoiceDate:id.optional(),matched:z.boolean().optional(),purchase:id.optional(),quantity:qty.optional(),
 lines:z.array(z.object({skuId:id,quantity:qty,unitPaise:qty,previousPaise:qty.optional(),received:qty.optional(),through:qty.optional()}))})});
const sealedTransfer=z.object({id,bagId:id,reference:id,origin:id,destination:id,sender:id,expectedAt:date,replacement:z.boolean().optional(),
 created:date,receipt:id.nullable(),receiver:id.nullable(),received:date.nullable()});
const sample=z.object({id,stage:id,loc:id,bagId:id,requester:id,destination:id.nullable(),state:id,version,created:date,
 reviewer:id.nullable(),recorded:date.nullable(),seal:id.nullable(),reason:id.nullable(),members:z.array(id),recipeId:id,
 items:booklist.shape.items,observed:z.array(z.object({skuId:id,quantity:qty})).nullable()});
const parcels=z.array(z.object({reference:id,quantity:qty})).nullable();
const inspection=z.object({id,reference:id,loc:id,skuId:id,quantity:qty,origin:id,reportedBy:id,reason:id,
  state:id,version,reviewer:id.nullable(),outcome:id.nullable(),purchaseReference:id.nullable(),publisher:id.nullable(),
  dispatchReference:id.nullable(),created:date,decision:id.nullable().optional(),creditReference:id.nullable().optional(),
  credited:qty.optional(),history:z.array(z.object({reference:id,units:qty,amountPaise:qty,verifiedBy:id,reason:id})).nullable().optional(),
  returned:qty,disposed:qty,outstanding:qty,parcels,certificates:parcels.optional(),claim:publisherClaim,
  rejected:qty.nullable().optional(),rejectionReference:id.nullable().optional(),returnReceipt:id.nullable().optional(),
  verifiedBy:id.nullable().optional(),valuePaise:qty.optional()});
const purchase = z.object({
  schoolDraft:z.boolean().optional(),
  closure:z.object({actor:id,reason:id,closedAt:date}).nullable().optional(),
  splits:z.array(z.object({id,reference:id,invoiceDate:id,amountPaise:qty,matched:z.boolean(),
    lines:z.array(z.object({skuId:id,quantity:qty,unitPaise:qty,through:qty}))})).optional(),
  lines:z.array(z.object({skuId:id,quantity:qty,received:qty,remaining:qty,unitCostPaise:qty.optional(),
    invoiced:qty.nullable().optional(),invoiceCostPaise:qty.nullable().optional()})),
  correction:z.object({id,proposer:id,document:id,reason:id}).nullable().optional(),
  totalCostPaise:qty.optional(),
  ...transferBase,
  publisher: id,
  creator: id,
  approver: id.nullable(),
  unitCostPaise: qty.optional(),
  invoice: id.nullable().optional(),
  invoiced: qty.nullable().optional(),
  invoiceCostPaise: qty.nullable().optional(),
});
const count = z.object({
  id,
  loc: id,
  skuId: id,
  counter: id,
  state: id,
  version,
  created: date,
  expected: qty.nullable().optional(),
  counted: qty.nullable().optional(),
  recount: qty.nullable().optional(),
  reason: id.nullable().optional(),
  cutoff: id.optional(),
  reviewer:id.nullable().optional(), resolvedBy:id.nullable().optional(), resolution:id.nullable().optional(),
  delta:z.int().nullable().optional(),replacement:id.nullable().optional(),
});
const event = z.object({ id, name: id, active: z.boolean(), version });
const pickupTicket = z.object({
  id,
  invoiceNumber: id,
  version,
  groups,
  totalPaise: qty,
  state: z.enum([
    "RESERVED",
    "ISSUED",
    "PART_RELEASED",
    "WAITING",
    "CANCELLED",
  ]),
  waiting: z.array(z.object({ skuId: id, quantity: qty })).optional(),
  proof: id.optional(),
  remainingPaise: qty.optional(),
  releasePaise: qty.optional(),
  refundPaise: qty.optional(),
  issuedAt: date.optional(),
  issuedBy: id.optional(),
  cancelledAt: date.optional(),
  cancelledBy: id.optional(),
  alreadyIssued: z.boolean().optional(),
});
const grant=z.object({lines:z.array(z.object({skuId:id,title:id,pricePaise:qty,quantity:version,remaining:qty,bagId:id.optional(),recipeId:id.optional(),edition:id.optional(),recipeVersion:version.optional(),opened:z.boolean().optional(),ruleId:id.nullable().optional(),rateBps:qty.optional()})).optional(),id,skuId:id,title:id,pricePaise:qty,locationId:id,deviceId:id,shiftId:id,
 quantity:version,remaining:qty,nextSequence:version,issuedAt:date,expiresAt:date,state:id});
const status=z.object({id,status:id});
const feed=z.object({resetRequired:z.boolean(),nextCursor:id.nullable(),items:z.array(z.object({
  eventId:id,cursor:id,type:id,aggregateId:id,revision:id,occurredAt:date
}))});
export const responses: Record<string, z.ZodType> = {
  schoolFulfilment:fulfilmentResponse,
  schoolRoutes:z.object({
    sites:z.array(id),requireApproval:z.boolean(),
    schools:z.array(z.object({id,name:id,routeId:id.nullable(),destinations:z.array(id)})),
    requests:z.array(z.object({id,school:id,destinations:z.array(id),proposer:id,reason:id,created:date,
      reviewer:id.nullable(),approved:z.boolean().nullable(),reviewNote:id.nullable(),decided:date.nullable()}))
  }),
  proposeSchoolRoute:status,decideSchoolRoute:status,
  schoolWorkflow:workflowResponse,
  proposeDockIssue:z.object({id}),
  reviewDockIssue:z.object({id,receipt:id.nullable()}),
  dockDesk:z.object({
    location:id,today:id,
    issues:z.array(z.object({carton:id,lineNo:version,ordinal:version,carrier:id,lr:id,publisher:id,purchaseReference:id,
      description:id,quantity:version,remaining:qty,version,reportedBy:id,checkedAt:date,
      history:z.array(z.object({id,action:id,quantity:version,skuId:id.nullable(),reference:id,reason:id,actor:id,created:date,
        reviewer:id.nullable(),approved:z.boolean().nullable(),decision:id.nullable(),decided:date.nullable(),receipt:id.nullable()})),
      outstanding:z.array(z.object({skuId:id,title:id,remaining:version}))})),
    recipes:z.array(z.object({id,school:id,variant:id})),
    bins:z.array(z.object({id,label:id,school:id,variant:id,recipeId:id,active:z.boolean(),due:id,sets:qty,version,
      items:z.array(z.object({skuId:id,title:id,edition:id,quantity:qty,placed:qty,sent:qty}))})),
    orders:z.array(z.object({id,reference:id,publisher:id,version,lines:z.array(z.object({skuId:id,title:id,barcode:id.nullable(),remaining:qty}))})),
    cartons:z.array(z.object({id,ordinal:version,loadId:id,carrier:id,lr:id,mode:id,eta:date,cartons:version,
      originalEta:date,etaVersion:version,etaReason:id.nullable(),etaActor:id.nullable(),
      purchaseId:id,reference:id,checked:date.nullable(),receipt:id.nullable(),lines:z.array(z.object({skuId:id,quantity:qty,staged:qty})),
      exceptions:z.array(z.object({description:id,quantity:qty}))})),
    stacks:z.array(z.object({carton:id,skuId:id,units:qty,version})),
    supply:z.array(z.object({skuId:id,publisher:id,free:qty,pending:qty,incoming:z.array(z.object({quantity:qty,eta:id}))}))
  }),
  updateCarrierEta:z.object({id,version}),
  addBin:z.object({id}), addLoad:z.object({id}), checkCarton:z.object({id,reference:id}),
  routeStock:z.object({id}), shelfStock:z.object({id}), releaseBin:z.object({id}), sendBin:z.object({id}),
  aliases:z.object({items:z.array(z.object({id,skuId:id,label:id,kind:id,version}))}),
  addAlias:z.object({id,version}),
  retireAlias:z.object({id,retired:z.literal(true)}),
  heldCarts:z.object({items:z.array(z.object({id,version,fulfilmentMode:id,groups:z.array(z.object({
    groupId:id,bagId:id.optional(),recipeId:id.optional(),items:z.array(line)
  }))}))}),
  holdCart:z.object({id,version}),
  cancelCart:z.object({id,cancelled:z.literal(true)}),
  updates:feed, guestUpdates:feed,
  guestLogout:z.object({signedOut:z.literal(true)}),
  familyOrders:z.object({items:z.array(z.object({
    id:z.uuid(),eventId:id,school:id,state:id,classLabel:id.nullable(),
    language2:id.nullable(),language3:id.nullable(),createdAt:date,
  }))}),
  replaceRestoreSecret:z.object({id,version,secret:id.optional()}),
  stage:z.object({id,version}),
  reviseImport:z.object({id,version}),
  importHistory:z.object({id,posted:z.boolean(),items:z.array(z.object({version,author:id,hash:id,original:id,reason:id}))}),
  imports:z.object({items:z.array(z.object({id,uid:id,hash:id,version,items:z.array(z.object({skuId:id,title:id,pricePaise:id,publisher:id}))}))}),
  publish:z.object({id,posted:version}),
  checkImport:z.object({version,extended:z.boolean(),additions:qty,completions:qty,issueCount:qty,reviewKey:id,
    rows:z.array(z.object({skuId:id,title:id,pricePaise:id,publisher:id,publisherName:id.optional(),category:id.optional(),
      costPaise:id.optional(),barcode:id.optional()})),
    issues:z.array(z.object({skuId:id,reason:id})),
    publishers:z.array(z.object({code:id,name:id,action:z.enum(["CREATE","NAME","EXISTING"])}))}),
  publisherDirectory:z.object({items:z.array(z.object({id,name:id.nullable(),titles:qty,incomplete:qty,
    batch:id.nullable(),reviewer:id.nullable(),created:date.nullable()}))}),
  setPrices: z.object({
    items: z.array(
      z.object({
        id,
        previous: id.nullable(),
        rateBps: qty,
        draftId: id.nullable(),
        draftBps: qty.nullable(),
        reason: id.nullable(),
        creator: id.nullable(),
      }),
    ),
  }),
  proposePrice: z.object({ id, version }),
  decidePrice: z.object({ id, approved: z.boolean(), version }),
  counterDiscounts: z.object({
    items: z.array(
      z.object({
        locationId: id,
        previous: id.nullable(),
        kind: z.enum(["PERCENT", "AMOUNT"]).nullable(),
        value: qty,
        minimumPaise: qty,
        draftId: id.nullable(),
        draftKind: z.enum(["PERCENT", "AMOUNT"]).nullable(),
        draftValue: qty.nullable(),
        draftMinimumPaise: qty.nullable(),
        reason: id.nullable(),
        creator: id.nullable(),
      }),
    ),
  }),
  proposeCounterDiscount: z.object({ id, version }),
  decideCounterDiscount: z.object({ id, approved: z.boolean(), version }),
  me: z.object({
    userId: id,
    role: id,
    locations: z.array(id),
    activeShiftId: id.nullable(),
    deviceId: id,
    permissions: z.array(id),
  }),
  openShift: z.object({ id, shiftId: id, activeShiftId: id, version }),
  revisePlan:z.object({id,version}),
  supplyPlan:z.object({
    id,version,locationId:id,skuId:id,target:qty.nullable(),pack:version,minimum:qty,
    neededBy:date.nullable(),pending:z.boolean(),inbound:qty,
    sources:z.array(z.object({kind:id,reference:id,remaining:version,expectedAt:date,status:id})),
    changes:z.array(z.object({version,actor:id,reason:id,changed:date,target:qty,minimum:qty,pack:version,neededBy:date.nullable()})),
    history:z.array(z.object({revision:version,updated:date,need:qty.nullable(),transfer:qty.nullable(),purchase:qty.nullable(),timely:qty,uncertain:qty}))
  }),
  products: z.object({ items: z.array(product), ...page }),
  availability: z.object({
    usable: qty,
    committed: qty,
    available: qty,
    asOf: date,
    version: z.union([id, qty]),
  }),
  quote: z.object({
    fulfilmentMode: z.enum(["IMMEDIATE", "SEPARATE"]).optional(),
    quoteId: id,
    version,
    expiresAt: date,
    currency: z.literal("INR"),
    groups,
    totalPaise: qty,
    counterDiscount: counterDiscount.optional(),
    discounts: z.array(z.unknown()),
    warnings: z.array(z.unknown()),
  }),
  activate:z.object({activated:z.literal(true),userId:id}),
  inviteStaff:status,manageStaff:status,
  staffAccess:z.object({items:z.array(status.extend({userId:id,locationId:id,role:id,paired:z.boolean()}))}),
  allocateOffline:grant,
  offlineStatus:z.object({grant:grant.nullable()}),
  deviceCheck:z.object({active:z.boolean()}),stepUp:z.object({verified:z.literal(true)}),
  requestRecovery:status,decideRecovery:status,
  offlineReview:z.object({items:z.array(grant.extend({userId:id,recovery:z.object({id,proposer:id,evidence:z.record(id,z.unknown())}).nullable()}))}),
  returnOffline:status,
  syncOffline:ticket.extend({offlineNumber:id}),
  checkout: ticket,
  pickupWatch: z.object({
    items: z.array(
      z.object({
        paymentShift:id.optional(), refundShift:id.nullable().optional(), refundRequest:id.nullable().optional(), refundStatus:id.nullable().optional(), refundReason:id.nullable().optional(),
        id,
        invoiceNumber: id,
        version,
        pickupVersion: version,
        remainingPaise: qty,
        locationId: id,
        outstandingLines: outstanding,
        created: date,
        dueAt: date,
        escalateAt: date,
        priority: z.enum(["OPEN", "DUE", "ESCALATED"]),
        reviewer: id.nullable(),
        note: id.nullable(),
        reviewedAt: date.nullable(),
      }),
    ),
  }),
  reviewPickup: z.object({ id, version }),
  myPickups: z.object({
    items: z.array(
      z.object({
        paymentShift:id.optional(), refundShift:id.nullable().optional(), refundRequest:id.nullable().optional(), refundStatus:id.nullable().optional(), refundReason:id.nullable().optional(),
        id,
        invoiceNumber: id,
        version,
        totalPaise: qty,
        remainingPaise: qty.optional(),
        dueAt: date,
        priority: z.enum(["OPEN", "DUE", "ESCALATED"]),
        outstandingLines: outstanding,
        created: date,
      }),
    ),
  }),
  requestCancellation:z.object({id,state:z.literal("REVIEW")}),
  decideCancellation:z.object({id,state:z.enum(["APPROVED","DECLINED"])}),
  cancelPickup: z.object({
    id,
    invoiceNumber: id,
    state: z.literal("CANCELLED"),
    refundPaise: qty,
    cancelledAt: date,
  }),
  replacePickup: z.object({ id, version, proof: id.optional() }),
  inspectPickup: pickupTicket,
  issuePickup: pickupTicket,
  stockDesk: z.object({
    destinations: z.array(id),
    transfers: z.array(transfer),
    purchases: z.array(purchase),
    checks: z.array(count),
    asOf: date,
  }),
  dispatch: transfer,
  acknowledge: transfer,
  purchase,
  packingDesk:z.object({recipes:z.array(z.object({id,detail:booklist,sealed:qty,buildable:qty})),stock:z.array(z.object({sku:id,free:qty}))}),
  packingHistory:packed.extend({used:z.boolean(),destinations:z.array(id).optional(),routeState:id.optional(),events:z.array(z.object({action:id,replacement:id.nullable(),actor:id,reason:id,created:date}))}),
  disposeClaim:adjustment,sampleDesk:z.object({items:z.array(sample)}),requestOpening:sample,checkOpening:sample,cancelOpening:sample,
  rejectClaim:adjustment,receiveRejected:inspection,changeRate:adjustment,
  sealCounts:z.object({items:z.array(sealCount)}),beginSeals:sealCount,countSeals:sealCount,abandonSeals:sealCount,
  supplierChanges:z.object({items:z.array(adjustment)}),reverseInvoice:adjustment,negotiateCredit:adjustment,reviewChange:adjustment,
  bagTransfers:z.object({items:z.array(sealedTransfer),destinations:z.array(id)}),sendBag:sealedTransfer,receiveBag:sealedTransfer,
  deliveryDesk:deliveryDeskResponse,rejectDelivery:deliveryResult,returnDelivery:deliveryResult,packReplacement:deliveryResult,
  bulkPack:z.object({items:z.array(packed)}),breakBag:z.object({items:z.array(packed)}),
  curriculum:z.object({recipes:z.array(z.object({id,eventId:id,detail:booklist,successor:id.nullable()})),proposals:z.array(proposal)}),
  proposeRecipe:proposal,decideRecipe:proposal,
  supplierEntry,supplierDecision:supplierEntry,
  importBankStatement:z.object({id,count:qty,amountPaise:qty}),
  reviewBankDebit:z.object({id,state:z.enum(["MATCHED","VOID"])}),
  report:z.object({
    salesPaise:z.int(),costPaise:z.int(),cashPaise:z.int(),cardPaise:qty,reservedPickupPaise:qty,
    supplier:z.object({payablePaise:qty,creditPaise:qty,advancePaise:qty}),bank:bankControl,
    physical:z.object({
      attempts:qty, originals:qty, rejections:qty, inTransit:qty, acknowledged:qty, verified:qty,
      replacementsReceived:qty, awaitingReturn:qty, awaitingReplacement:qty,
      quarantined:qty, missing:qty, inspecting:qty, publisherCases:qty,
      cartons:qty, unchecked:qty, openCartons:qty, openCopies:qty, toPlace:qty,
      consistentCounts:z.boolean(),handoverComplete:z.boolean(),returnsClear:z.boolean(),dockClear:z.boolean()
    }),
    counts:z.array(z.object({id,loc:id,counted:qty,shortage:z.int(),cashier:id,closed:date.nullable()})),
    items:z.array(z.object({invoiceNumber:id,totalPaise:qty,locationId:id,postedAt:date,separatePickup:id.nullable()}))
  }),
  supplierBank:z.object({
    page:version,paymentsPage:version,hasMore:z.boolean(),morePayments:z.boolean(),
    control:bankControl,
    lines:z.array(z.object({id,statement:id,reference:id,importer:id,valueDate:id,publisher:id,invoice:id.nullable(),
      amountPaise:qty,state:id,entryId:id.nullable(),entryPublisher:id.nullable(),entryInvoice:id.nullable(),
      entryPaise:qty.nullable(),proposer:id.nullable(),approver:id.nullable(),reviewer:id.nullable(),
      reviewed:date.nullable(),reason:id.nullable(),postedDate:id.nullable()})),
    unmatched:z.array(z.object({reference:id,publisher:id,amountPaise:qty,invoice:id.nullable()}))
  }),
  supplierDesk:z.object({
    orders:z.array(z.object({reference:id,publisher:id,invoice:id,creator:id,billedPaise:qty,creditedPaise:qty,paidPaise:qty,balancePaise:z.int(),returnPending:z.boolean()})),
    advances:z.array(z.object({reference:id,publisher:id,amountPaise:qty,balancePaise:qty})),
    entries:z.array(supplierEntry)
  }),
  stockHistory:z.object({skuId:id,title:id,nextCursor:id.nullable(),
    balances:z.array(z.object({loc:id,condition:id,units:qty,held:qty,free:qty,rebuilt:z.int(),rebuiltHeld:z.int()})),
    movements:z.array(z.object({position:id,loc:id,units:z.int(),held:z.int(),source:id,at:date}))}),
  inspectionCases:z.object({items:z.array(inspection)}),
  returnInventory,searchReturn:returnAction,inspectReturn:returnAction,proposeReturnLoss:returnAction,reviewReturnLoss:returnAction,
  isolateStock:inspection,decideInspection:inspection,dispatchReturn:inspection,verifyCredit:inspection,
  receivePublisherReplacement:inspection,reviewPublisherReplacement:inspection,resendPublisherReplacement:inspection,
  proposeCorrection:purchase, reviewCorrection:purchase,
  signPurchase: purchase,
  closePurchaseDraft: purchase,
  draftShortagePurchase: purchase,
  acceptGoods: purchase,
  splitInvoice:purchase,
  matchInvoice: purchase,
  countStart: count,
  countSubmit: count,
  countReview: count,
  resolveCount: count,
  eventSwitch: event,
  schoolSetup:z.object({
    schools:z.array(z.object({id,active:z.boolean(),version,lists:qty,missing:z.array(id),packing:z.boolean(),receiving:z.array(id)})),
    requests:z.array(z.object({id,code:id,name:id,commissionBps:qty,expensePaise:qty,proposer:id,reason:id,created:date,
      reviewer:id.nullable(),approved:z.boolean().nullable(),reviewNote:id.nullable(),decided:date.nullable()}))
  }),
  proposeSchool:status,decideSchool:status,
  serviceEvents: z.object({ items: z.array(event), ...page }),
};
