// These reports combine data from multiple queries. All reads for a report
// must describe one instant, including the product and stock lookup.
const snapshotReads = new Set([
  "accountingDesk",
  "attributionDesk",
  "bagTransfers",
  "bankDesk",
  "cashDesk",
  "challanExcel",
  "checkImport",
  "collectionDesk",
  "controlDesk",
  "costDesk",
  "creditPickExcel",
  "creditQuoteExcel",
  "curriculum",
  "customerActions",
  "deliveryDesk",
  "dockDesk",
  "editionHistory",
  "excel",
  "familyRegister",
  "familyReport",
  "financialBooks",
  "financialExcel",
  "gateStatus",
  "inspectionCases",
  "invoice",
  "offlineReview",
  "packingDesk",
  "packingHistory",
  "packingSlipExcel",
  "partyStatement",
  "payeeDesk",
  "paymentExcel",
  "pdf",
  "products",
  "profitExcel",
  "publisherDirectory",
  "purchaseExcel",
  "purchasePdf",
  "recovery",
  "report",
  "requisitionExcel",
  "requisitionPdf",
  "returnInventory",
  "routeAgreements",
  "routeChecks",
  "saleCosts",
  "schoolDirectory",
  "schoolExcel",
  "schoolFulfilment",
  "schoolProfit",
  "schoolRegister",
  "schoolRoutes",
  "schoolSetup",
  "schoolWorkflow",
  "settlementDesk",
  "settlementExcel",
  "statementArchive",
  "stockDesk",
  "stockHistory",
  "supplierBank",
  "supplierDesk",
  "supplyPlan",
  "tradeList",
  "tradeSchools",
]);

export function transactionPolicy(operation: string, command: boolean) {
  if (command) {
    // Commands must see prior commits for the same idempotency key. Only
    // statement writes need a full report snapshot after that wait.
    return operation === "freezeStatement" || operation === "verifyStatement"
      ? "lockedSnapshot"
      : "standard";
  }
  return snapshotReads.has(operation) ? "snapshot" : "standard";
}
