import test from "node:test";
import assert from "node:assert/strict";
import { bloodGroupsMatch, compatibleDonorGroups, donorGroupsForSearch, getEligibility } from "./eligibility.js";

test("donor interval is a preliminary 90-day check", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  assert.equal(getEligibility("2025-10-03T00:00:00Z", now).eligible, true);
  const pending = getEligibility("2025-10-04T00:00:00Z", now);
  assert.equal(pending.eligible, false);
  assert.equal(pending.nextEligibleDate.toISOString(), "2026-01-02T00:00:00.000Z");
});

test("missing donation date is eligible and invalid dates are not", () => {
  assert.equal(getEligibility(null).eligible, true);
  assert.equal(getEligibility("not-a-date").eligible, false);
});

test("blood group filter uses red-cell compatibility", () => {
  assert.equal(bloodGroupsMatch("O+", "O+"), true);
  assert.equal(bloodGroupsMatch("O-", "A+"), true);
  assert.equal(bloodGroupsMatch("AB+", "O-"), false);
  assert.equal(bloodGroupsMatch("AB+", "Any"), true);
  assert.deepEqual(compatibleDonorGroups("A+"), ["O-", "O+", "A-", "A+"]);
  assert.deepEqual(donorGroupsForSearch("A+", true), ["O-", "O+", "A-", "A+"]);
  assert.deepEqual(donorGroupsForSearch("A+", false), ["A+"]);
  assert.deepEqual(donorGroupsForSearch("Any", false), ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"]);
});
