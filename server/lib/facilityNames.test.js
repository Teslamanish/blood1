import test from "node:test";
import assert from "node:assert/strict";
import { namesSameFacility } from "./facilityNames.js";

test("facility matching ignores case and generic hospital or blood-bank suffixes", () => {
  assert.equal(namesSameFacility("Sahyadri Hospital", "Sahyadri Hospital Blood Bank"), true);
  assert.equal(namesSameFacility("apollo medical center", "Apollo Medical Centre"), true);
});

test("facility matching does not treat different organizations as the same", () => {
  assert.equal(namesSameFacility("Sahyadri Hospital", "City Care Hospital"), false);
  assert.equal(namesSameFacility("", "City Care Hospital"), false);
});
