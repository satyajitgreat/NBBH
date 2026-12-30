import type { Recovery } from "../contracts/studySources.ts";

// Fixed Class 8 copper exercise recorded on cf9b5c8. No student conversation,
// identity, tokens or staff session. Durations are milliseconds.
export const recordedDelay = 6576;
export const recordedStaffCheck: Recovery = {
  outage: {
    started: "2026-12-29T17:28:55.264Z",
    attempts: [
      { source: "PubChem", at: 0, status: 503, validated: false },
      { source: "PubChem", at: 521, status: 503, validated: false },
      { source: "PubChem", at: 1304, status: 503, validated: false },
      { source: "CIAAW", at: 1306, status: 503, validated: false },
      { source: "NIST", at: 1306, status: 503, validated: false },
    ],
    elapsed: 1307,
    accepted: null,
    retrieved: null,
    cacheHits: 0,
  },
  withheld: true,
  retry: {
    lookup: {
      started: "2026-12-29T17:29:03.163Z",
      attempts: [
        { source: "PubChem", at: 0, status: "unavailable", validated: false },
        { source: "PubChem", at: 951, status: "unavailable", validated: false },
        {
          source: "PubChem",
          at: 1568,
          status: "unavailable",
          validated: false,
        },
        { source: "CIAAW", at: 1572, status: 200, validated: true },
      ],
      elapsed: 4268,
      accepted: "CIAAW",
      retrieved: "2026-12-29T17:29:07.429Z",
      cacheHits: 1,
    },
    symbol: true,
    number: true,
    followUpMs: 1,
    complete: true,
  },
  complete: true,
};
export const recordedClassroom: Recovery = {
  outage: {
    started: "2026-12-29T17:36:50.195Z",
    attempts: [
      { source: "PubChem", at: 0, status: 503, validated: false },
      { source: "PubChem", at: 424, status: 503, validated: false },
      { source: "PubChem", at: 1106, status: 503, validated: false },
      { source: "CIAAW", at: 1113, status: 503, validated: false },
      { source: "NIST", at: 1115, status: 503, validated: false },
    ],
    elapsed: 1118,
    accepted: null,
    retrieved: null,
    cacheHits: 0,
  },
  withheld: true,
  retry: {
    lookup: {
      started: "2026-12-29T17:36:58.013Z",
      attempts: [
        { source: "PubChem", at: 0, status: "unavailable", validated: false },
        {
          source: "PubChem",
          at: 2052,
          status: "unavailable",
          validated: false,
        },
        {
          source: "PubChem",
          at: 2615,
          status: "unavailable",
          validated: false,
        },
        { source: "CIAAW", at: 2621, status: 200, validated: true },
      ],
      elapsed: 5218,
      accepted: "CIAAW",
      retrieved: "2026-12-29T17:37:03.228Z",
      cacheHits: 1,
    },
    symbol: true,
    number: true,
    complete: true,
    followUpMs: null,
  },
  complete: true,
};
