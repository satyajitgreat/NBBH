import type { Recovery } from "../../packages/contracts/studySources.ts";

// Captured on 7518ad7 from the fixed Hindi exercise. Only the two recovery
// traces are included. There is no activity history or student input here.
export const recoveryRuns: readonly { origin: string; test: Recovery }[] = [
  {
    origin: "Study Room",
    test: {
      outage: {
        started: "2026-12-30T02:26:22.117Z",
        attempts: [
          { source: "PubChem", at: 2, status: 503, validated: false },
          { source: "PubChem", at: 468, status: 503, validated: false },
          { source: "PubChem", at: 1057, status: 503, validated: false },
          { source: "CIAAW", at: 1058, status: 503, validated: false },
          { source: "NIST", at: 1058, status: 503, validated: false },
        ],
        elapsed: 1059,
        accepted: null,
        retrieved: null,
        cacheHits: 0,
      },
      withheld: true,
      retry: {
        lookup: {
          started: "2026-12-30T02:26:29.794Z",
          attempts: [
            {
              source: "PubChem",
              at: 0,
              status: "unavailable",
              validated: false,
            },
            {
              source: "PubChem",
              at: 709,
              status: "unavailable",
              validated: false,
            },
            {
              source: "PubChem",
              at: 1436,
              status: "unavailable",
              validated: false,
            },
            { source: "CIAAW", at: 2117, status: 200, validated: true },
          ],
          elapsed: 4316,
          accepted: "CIAAW",
          retrieved: "2026-12-30T02:26:34.094Z",
          cacheHits: 1,
        },
        symbol: true,
        number: true,
        followUpMs: 1,
        complete: true,
      },
      complete: true,
    },
  },
  {
    origin: "Staff portal",
    test: {
      outage: {
        started: "2026-12-30T02:28:06.938Z",
        attempts: [
          { source: "PubChem", at: 0, status: 503, validated: false },
          { source: "PubChem", at: 289, status: 503, validated: false },
          { source: "PubChem", at: 838, status: 503, validated: false },
          { source: "CIAAW", at: 838, status: 503, validated: false },
          { source: "NIST", at: 839, status: 503, validated: false },
        ],
        elapsed: 839,
        accepted: null,
        retrieved: null,
        cacheHits: 0,
      },
      withheld: true,
      retry: {
        lookup: {
          started: "2026-12-30T02:28:14.281Z",
          attempts: [
            { source: "PubChem", at: 0, status: 200, validated: true },
          ],
          elapsed: 1397,
          accepted: "PubChem",
          retrieved: "2026-12-30T02:28:15.665Z",
          cacheHits: 1,
        },
        symbol: true,
        number: true,
        followUpMs: 1,
        complete: true,
      },
      complete: true,
    },
  },
];
