import test from "node:test";
import assert from "node:assert/strict";
import { canHospitalPostEmergencyRequest } from "./requestPermissions.js";

test("only verified hospital accounts can post emergency requests", () => {
  assert.equal(canHospitalPostEmergencyRequest({ role: "hospital", isVerified: true }), true);
  assert.equal(canHospitalPostEmergencyRequest({ role: "hospital", isVerified: false }), false);
  assert.equal(canHospitalPostEmergencyRequest({ role: "patient", isVerified: true }), false);
});
