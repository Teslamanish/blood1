import test from "node:test";
import assert from "node:assert/strict";
import {
  canTransitionRequestStatus,
  getPublicRequestFilter,
  getVerifiedEmergencyRequestFilter,
  isOpenRequest,
} from "./requestLifecycle.js";

const now = new Date("2026-11-27T12:00:00.000Z");

test("open requests must be active and have a future needed-by time", () => {
  assert.equal(isOpenRequest({ status: "Pending", neededBy: "2026-11-27T12:01:00Z" }, now), true);
  assert.equal(isOpenRequest({ status: "In Progress", neededBy: "2026-11-27T12:01:00Z" }, now), true);
  assert.equal(isOpenRequest({ status: "Pending", neededBy: now }, now), false);
  assert.equal(isOpenRequest({ status: "Pending", neededBy: "invalid" }, now), false);
  assert.equal(isOpenRequest({ status: "Fulfilled", neededBy: "2026-11-28T12:00:00Z" }, now), false);
  assert.equal(isOpenRequest({ status: "Cancelled", neededBy: "2026-11-28T12:00:00Z" }, now), false);
  assert.equal(isOpenRequest({ status: "Pending", verificationStatus: "removed", neededBy: "2026-11-28T12:00:00Z" }, now), false);
});

test("request status transitions cannot reopen or change a terminal request", () => {
  assert.equal(canTransitionRequestStatus("Pending", "In Progress"), true);
  assert.equal(canTransitionRequestStatus("Pending", "Cancelled"), true);
  assert.equal(canTransitionRequestStatus("In Progress", "Fulfilled"), true);
  assert.equal(canTransitionRequestStatus("In Progress", "Pending"), false);
  assert.equal(canTransitionRequestStatus("Fulfilled", "Pending"), false);
  assert.equal(canTransitionRequestStatus("Cancelled", "In Progress"), false);
  assert.equal(canTransitionRequestStatus("Cancelled", "Cancelled"), true);
});

test("public request filters exclude removed, closed, and expired requests", () => {
  assert.deepEqual(getPublicRequestFilter(now, "In Progress"), {
    verificationStatus: { $ne: "removed" },
    status: "In Progress",
    neededBy: { $gt: now },
  });
  assert.deepEqual(getPublicRequestFilter(now, "Fulfilled"), {
    verificationStatus: { $ne: "removed" },
    status: { $in: ["Pending", "In Progress"] },
    neededBy: { $gt: now },
  });
});

test("public emergency details require a verified active request with a future deadline", () => {
  assert.deepEqual(getVerifiedEmergencyRequestFilter("request-id", now), {
    _id: "request-id",
    verificationStatus: "verified",
    status: { $in: ["Pending", "In Progress"] },
    neededBy: { $gt: now },
  });
});
