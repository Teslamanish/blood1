import test from "node:test";
import assert from "node:assert/strict";
import { getAnniversaryDate, getAnniversaryMessage, getNextDonationAnniversary } from "./anniversaries.js";

test("anniversary dates preserve UTC month and day across regular years", () => {
  assert.equal(getAnniversaryDate("2020-06-14T20:45:00.000Z", 2027).toISOString(), "2027-06-14T00:00:00.000Z");
});

test("February 29 donations use February 28 in non-leap years", () => {
  assert.equal(getAnniversaryDate("2024-02-29T11:00:00.000Z", 2025).toISOString(), "2025-02-28T00:00:00.000Z");
  assert.equal(getAnniversaryDate("2024-02-29T11:00:00.000Z", 2028).toISOString(), "2028-02-29T00:00:00.000Z");
});

test("next anniversary chooses the closest upcoming verified donation date", () => {
  const next = getNextDonationAnniversary([
    { donatedAt: "2025-12-10T00:00:00.000Z" },
    { donatedAt: "2024-07-18T00:00:00.000Z" },
  ], new Date("2026-07-01T10:00:00.000Z"));
  assert.equal(next.toISOString(), "2026-07-18T00:00:00.000Z");
});

test("anniversary message is personalized", () => {
  assert.match(getAnniversaryMessage("Asha"), /^Dear Asha,/);
  assert.match(getAnniversaryMessage("Asha"), /Happy Blood Donation Anniversary/);
});
