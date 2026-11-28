import test from "node:test";
import assert from "node:assert/strict";
import { getEmergencyAlertChannels } from "./emergencyAlerts.js";

test("existing donors keep in-app emergency alerts enabled by default", () => {
  assert.deepEqual(getEmergencyAlertChannels(undefined), { inApp: true, email: false });
  assert.deepEqual(getEmergencyAlertChannels({}), { inApp: true, email: false });
});

test("emergency email is sent only after explicit opt-in", () => {
  assert.deepEqual(
    getEmergencyAlertChannels({ emergencyInApp: false, emergencyEmail: true }),
    { inApp: false, email: true }
  );
  assert.deepEqual(
    getEmergencyAlertChannels({ emergencyInApp: false, emergencyEmail: false }),
    { inApp: false, email: false }
  );
});
