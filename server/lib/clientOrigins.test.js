import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedClientOrigin } from "./clientOrigins.js";

const configuredOrigins = new Set(["https://lifeline.example"]);

test("configured CORS origins remain allowed", () => {
  assert.equal(isAllowedClientOrigin("https://lifeline.example", configuredOrigins, "production"), true);
});

test("Vite fallback loopback ports are allowed in development", () => {
  assert.equal(isAllowedClientOrigin("http://localhost:5175", configuredOrigins, "development"), true);
  assert.equal(isAllowedClientOrigin("http://127.0.0.1:5199", configuredOrigins, "development"), true);
});

test("unconfigured external origins and Vite fallback ports are rejected in production", () => {
  assert.equal(isAllowedClientOrigin("http://localhost:5175", configuredOrigins, "production"), false);
  assert.equal(isAllowedClientOrigin("https://attacker.example", configuredOrigins, "development"), false);
  assert.equal(isAllowedClientOrigin("http://localhost:5200", configuredOrigins, "development"), false);
});
