import test from "node:test";
import assert from "node:assert/strict";
import { registerSchema } from "./auth.js";

test("patient registration accepts a blank optional phone number", () => {
  const result = registerSchema.safeParse({
    name: "Patient Example",
    email: "patient@example.com",
    password: "secure-password",
    role: "patient",
    phone: "",
  });

  assert.equal(result.success, true);
  if (result.success) assert.equal(result.data.phone, undefined);
});

test("patient registration still rejects a provided phone number that is too short", () => {
  const result = registerSchema.safeParse({
    name: "Patient Example",
    email: "patient@example.com",
    password: "secure-password",
    role: "patient",
    phone: "123",
  });

  assert.equal(result.success, false);
});
