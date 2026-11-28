import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createAsyncRouter } from "./asyncRouter.js";

test("async route failures reach Express error middleware", async () => {
  const app = express();
  const router = createAsyncRouter();
  router.get("/reject", async () => {
    throw new Error("route failed");
  });
  app.use(router);
  app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/reject`);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "route failed" });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("async middleware failures reach Express error middleware", async () => {
  const app = express();
  const router = createAsyncRouter();
  router.use(async () => {
    throw new Error("middleware failed");
  });
  router.get("/blocked", (_req, res) => res.sendStatus(204));
  app.use(router);
  app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/blocked`);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "middleware failed" });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
