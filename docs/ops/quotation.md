# Projecting profit on a school quotation

Open **Staff desk → Accounts → Quotation simulator** as an administrator. Only the ADMIN role can use the calculation endpoint. Navigating away discards unsaved inputs. You can save the proposed school terms separately.

1. Select an open school and published booklists for one academic year. Enter the expected number of collected sets for each class. Avoid counting the same families twice. Include optional items only for sets expected to contain them. For a school without a list, choose **Manual quotation** and enter price and landed cost per set. For **Books only**, enter the book portion of the full price before discount.
2. Check the commission basis, proposed percentage, comparison percentage and net margin target. **Books only** uses the ERP product category `books`. **All items** also includes notebooks and other supplies. A blank cap means no limit. A zero cap prevents commission. The defaults are illustrative, independent of any existing agreement.
3. Enter the projected selling discount, expenses per set and total fixed expenses. Include packing, delivery, staffing and allocated overhead where applicable. Avoid counting a cost twice. Existing expenses and commissions are not automatically added.
4. Compare the two offers, inspect the profit calculation and select a scenario to try that rate. If the target is unreachable even without commission, revisit the price and costs.

## How to read the numbers

- Net sales equal the full projected selling value less the entered discount. Published prices and current product costs are read together. Missing costs block the result.
- Gross profit equals net sales less the cost of goods. Commission changes net profit while gross profit stays the same.
- Commission is the rate applied to eligible sales after the same discount, limited by the optional quotation cap. Discount and commission are rounded on aggregate amounts to the nearest paisa, half up. This is a new percentage offer, independent of previous accruals, returns, special SKU exclusions and fixed-fee agreements.
- Projected net operating profit equals gross profit less school commission, per-set expenses times sets and fixed expenses. Both margin percentages use net sales. This estimate excludes income tax and any costs not entered. It is not an audited company profit or a settlement.
- Rate limits use 0.01 percentage point increments. Maximum without loss means the highest rate that leaves zero or positive profit. Maximum for the target uses unrounded net profit divided by net sales. A cap may keep a target feasible even at 100%.

For example, 100 sets at ₹1,200 with ₹890 cost and ₹800 eligible books per set produce ₹31,000 gross profit. At 10% commission on books, the fee is ₹8,000. Allowing ₹20 per set and ₹2,000 in fixed costs leaves ₹19,000 net operating profit. A 15% commission leaves ₹15,000. At these assumptions, 18.75% is the highest commission that preserves a 10% net margin.

## Save a quotation and prepare the school PDF

Only administrators can save a quotation, view its history or generate a school PDF. Manual estimates stay in the simulator. Save a published school booklist so the school name, classes and prices come from the ERP.

1. Review the **proposed** percentage and amount. The comparison rate is for the administrator only. Select **Save quotation**. Check the school name shown with the preview. If the ERP detects a change in the school, published list or terms, reset the selection and review the calculation again.
2. Find the numbered record under **Saved quotations**. Choose **View saved** when you return later. Every save creates a fixed offer. For a revision, save a new quotation and use its new reference.
3. Select **Generate school PDF**, check the classes, quantities, prices, discount and proposed commission, then **Download PDF**. Share only the downloaded file. The staff screen contains confidential figures and the preview link requires an administrator session.

If a save cannot be confirmed, check **Saved quotations** first. Use **Retry quotation history** if the list failed to load. Retrying the same reviewed terms in the same tab reuses the pending request. With browser storage disabled, keep the simulator open until you confirm the reference. A new tab, changed preview or closed session can start a new request.

The PDF uses the saved terms even if the catalogue later changes. The record and PDF exclude purchase costs, expenses, profit, margins, comparisons and break-even figures. Saving does not email the school, create an order, reserve inventory, enter a commission agreement or post a financial transaction.

For the example of 100 Class 5 sets at ₹1,000 and 15 Class 6 sets at ₹1,200, the quotation is ₹1,18,000. With ₹95,000 in eligible books, 15% gives the school ₹14,250. The commission is shown separately from the price of the sets.
