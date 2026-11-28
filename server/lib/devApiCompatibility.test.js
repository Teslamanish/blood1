import test from "node:test";
import assert from "node:assert/strict";
import { classifyExistingApi, DEV_API_REVISION } from "./devApiCompatibility.js";

test("only the current LifeLine API revision can be reused", () => {
  assert.equal(classifyExistingApi({
    service: "LifeLine API",
    apiRevision: DEV_API_REVISION,
  }), "compatible");
  assert.equal(classifyExistingApi({ service: "LifeLine API" }), "outdated");
});

test("health responses from other applications are not reused", () => {
  assert.equal(classifyExistingApi({ service: "Other API" }), "other");
  assert.equal(classifyExistingApi(null), "other");
});
