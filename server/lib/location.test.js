import test from "node:test";
import assert from "node:assert/strict";
import { EMERGENCY_BROADCAST_RADIUS_KM, isWithinEmergencyBroadcast } from "./location.js";

const sameCityAndArea = {
  donorCity: "Pune",
  requestCity: "Pune",
  donorArea: "Baner",
  requestArea: "Baner",
};

test("emergency broadcast always includes donors in the same city and area", () => {
  assert.equal(isWithinEmergencyBroadcast(sameCityAndArea), true);
});

test("emergency broadcast includes consenting mapped donors within the radius", () => {
  const longitudeOffset = 0.1;
  assert.equal(isWithinEmergencyBroadcast({
    donorCity: "Pune",
    requestCity: "Pune",
    donorArea: "Aundh",
    requestArea: "Baner",
    donorCoordinates: [73.8567 + longitudeOffset, 18.5204],
    requestLatitude: 18.5204,
    requestLongitude: 73.8567,
  }), true);
});

test("emergency broadcast excludes mapped donors outside the radius and other areas without a pin", () => {
  assert.equal(isWithinEmergencyBroadcast({
    donorCity: "Mumbai",
    requestCity: "Pune",
    donorArea: "Colaba",
    requestArea: "Baner",
    donorCoordinates: [72.8777, 19.076],
    requestLatitude: 18.5204,
    requestLongitude: 73.8567,
  }), false);
  assert.equal(isWithinEmergencyBroadcast({
    donorCity: "Pune",
    requestCity: "Pune",
    donorArea: "Aundh",
    requestArea: "Baner",
  }), false);
});

test("emergency broadcast radius is explicitly bounded", () => {
  assert.equal(EMERGENCY_BROADCAST_RADIUS_KM, 25);
});
