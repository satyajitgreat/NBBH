# Compare isolated legacy exports

Supply valid UTF-8 for every file. Source digests include an optional leading BOM. Updated numeric handling preserves large integers and fractional metadata that earlier previews could round or replace with null. Recompute both snapshots with the same revision before comparing checksums.

Use two complete JSON exports from the same source. Keep both read-only in restricted storage. Each row must match the historical summary format in [the synthetic input](../../demo/legacy.json). Amounts are rupees. Preserve string IDs with leading zeroes. Never replace a missing file with an empty list. Comparing a partial export would make missing rows appear removed.

Run the [archive preview](../../scripts/history.mjs) on each file when you need the original payload and individual record checksums. Those reports can contain customer data and must remain private. Keep them out of release logs.

Create a review file for both snapshots. Use the actual export boundary identifiers and exact school spellings. Each alias needs an existing school identifier and the reference for a separately reviewed decision.

```json
{
  "source": "Synthetic legacy export",
  "fromWatermark": "snapshot-100",
  "toWatermark": "snapshot-107",
  "mappings": [
    {
      "alias": "Sample",
      "schoolId": "S1",
      "proposedBy": "training-maker",
      "reviewedBy": "training-reviewer",
      "reference": "TRAIN-01"
    }
  ]
}
```

From the project directory run the following command with the appropriate isolated paths. Use a new output name each time.

```sh
node scripts/archive-delta.mjs baseline.json current.json review.json comparison.json
```

- Exit 0 produces REVIEW_ONLY. Compare IDs and row checksums for added, changed and removed summaries. Controls are in paise by mapped school, date and method. UPI remains unverified. Overall totals can stay unchanged when a source ID changes.
- Exit 2 produces RESOLVE_EXCEPTIONS. Read the exceptions under each snapshot. No delta or control totals are issued until malformed, duplicate, conflicting or unmapped entries are resolved in a corrected export or mapping.
- An invalid mapping, unreadable input or existing output fails the command. Verify paths and retain prior outputs. Rerun using identical input files and compare the two output files byte for byte.

The comparison checks that reviewer labels differ. It cannot authenticate people, validate a source watermark or confirm that either export is complete. Verify these details against source evidence. Original key ordering affects row checksums. Review changed rows before interpreting them as business changes. The comparison cannot post inventory, payments, opening balances or journals and does not authorize cutover.
