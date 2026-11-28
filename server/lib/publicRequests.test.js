import test from "node:test";
import assert from "node:assert/strict";
import { toPublicRequest } from "./publicRequests.js";

test("public request details contain coordination data without patient details", () => {
  const result = toPublicRequest({
    _id: "request-id",
    patientName: "Private patient",
    notes: "Private medical details",
    requester: "requester-id",
    bloodGroup: "O-",
    units: 2,
    hospital: "Central Hospital",
    city: "Pune",
    area: "Baner",
    neededBy: new Date("2026-12-01T10:00:00.000Z"),
    urgency: "Critical",
    status: "Pending",
    verificationStatus: "verified",
    createdAt: new Date("2026-11-27T10:00:00.000Z"),
  });

  assert.deepEqual(Object.keys(result), [
    "id", "bloodGroup", "units", "hospital", "city", "area", "neededBy",
    "urgency", "status", "verificationStatus", "createdAt",
  ]);
  assert.equal(result.patientName, undefined);
  assert.equal(result.notes, undefined);
  assert.equal(result.requester, undefined);
});
