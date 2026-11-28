import test from "node:test";
import assert from "node:assert/strict";
import { getDonorBenefitSummary } from "./donorBenefits.js";

test("verified donations award 100 points and unlock milestone prizes", () => {
  const summary = getDonorBenefitSummary([
    { donatedAt: "2026-03-01T10:00:00Z" },
    { donatedAt: "2025-03-01T10:00:00Z" },
    { donatedAt: "2024-03-01T10:00:00Z" },
  ], 2026);
  assert.equal(summary.points, 300);
  assert.equal(summary.donationCount, 3);
  assert.equal(summary.milestones.find(({ count }) => count === 3).unlocked, true);
  assert.equal(summary.milestones.find(({ count }) => count === 5).unlocked, false);
  assert.equal(summary.milestones.find(({ count }) => count === 3).prize, "Donor wellness kit");
});

test("checkup allowance is three per calendar year after a verified donation", () => {
  assert.equal(getDonorBenefitSummary([{ donatedAt: "2026-01-01T00:00:00Z" }], 2026).annualCheckups, 3);
  assert.equal(getDonorBenefitSummary([{ donatedAt: "2025-12-31T23:59:59Z" }], 2026).annualCheckups, 0);
  assert.equal(getDonorBenefitSummary([], 2026).annualCheckups, 0);
});
