import test from "node:test";
import assert from "node:assert/strict";
import { assertCanReceiveTransfer, BloodTransferError, isTransactionUnsupportedError } from "./bloodTransfers.js";

test("unsupported MongoDB transactions are recognized for a clear API response", () => {
  assert.equal(isTransactionUnsupportedError({
    code: 20,
    message: "Transaction numbers are only allowed on a replica set member or mongos",
  }), true);
  assert.equal(isTransactionUnsupportedError({ codeName: "IllegalOperation" }), true);
  assert.equal(isTransactionUnsupportedError(new Error("network timeout")), false);
});

test("blood transfer errors carry an HTTP status", () => {
  const error = new BloodTransferError(503, "Transactions are required.");
  assert.equal(error.status, 503);
  assert.equal(error.message, "Transactions are required.");
});

test("blood transfers cannot exceed the receiving stock batch limit", () => {
  assert.doesNotThrow(() => assertCanReceiveTransfer(99998, 2));
  assert.throws(
    () => assertCanReceiveTransfer(99999, 2),
    (error) => error instanceof BloodTransferError && error.status === 409
  );
});
