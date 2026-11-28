import "dotenv/config";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";
import rateLimit from "express-rate-limit";
import User from "./models/User.js";
import authRoutes from "./routes/auth.js";
import donorRoutes from "./routes/donors.js";
import requestRoutes from "./routes/requests.js";
import inventoryRoutes from "./routes/inventory.js";
import donationRoutes from "./routes/donations.js";
import adminRoutes from "./routes/admin.js";
import accountReportRoutes from "./routes/accountReports.js";
import recognitionRoutes from "./routes/recognition.js";
import { processDonationAnniversaries, syncDonationHistory } from "./lib/anniversaryDelivery.js";
import { isAllowedClientOrigin } from "./lib/clientOrigins.js";
import { DEV_API_REVISION } from "./lib/devApiCompatibility.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.startsWith("replace-with")) {
  console.error("Set JWT_SECRET to a unique random value of at least 32 characters before starting the API.");
  process.exit(1);
}

const mongoUri = process.env.MONGODB_URI || (
  process.env.NODE_ENV === "production" ? "" : "mongodb://127.0.0.1:27017/lifelink"
);
if (!mongoUri) {
  console.error("Set MONGODB_URI before starting the API in production.");
  process.exit(1);
}

const app = express();
let supportsTransactions = false;
const distPath = fileURLToPath(new URL("../dist/", import.meta.url));
app.disable("x-powered-by");
app.use(helmet());
const allowedClientOrigins = new Set(
  (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",").map((origin) => origin.trim())
);
app.use(cors({
  origin(origin, callback) {
    callback(null, isAllowedClientOrigin(origin, allowedClientOrigins, process.env.NODE_ENV));
  },
}));
app.use("/api/recognition/me/photo", express.json({ limit: "3mb" }));
app.use(express.json({ limit: "20kb" }));
app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: "Too many requests. Please wait a few minutes and try again." }),
}));
app.get("/api/health", (_req, res) => res.json({
  status: "ok",
  service: "LifeLine API",
  apiRevision: DEV_API_REVISION,
  capabilities: { bloodTransfers: supportsTransactions },
}));
app.use("/api/auth", authRoutes);
app.use("/api/donors", donorRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/donations", donationRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/account-reports", accountReportRoutes);
app.use("/api/recognition", recognitionRoutes);
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get("*", (req, res, next) => {
    if (req.path === "/api" || req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(distPath, "index.html"), (error) => {
      if (error) next(error);
    });
  });
}
app.use((err, _req, res, _next) => {
  if (err?.code === 11000) return res.status(409).json({ error: "A record with these details already exists." });
  if (err?.name === "CastError") return res.status(400).json({ error: "Invalid record identifier." });
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "The uploaded image exceeds the 2 MB limit." });
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) return res.status(400).json({ error: "The request body is not valid JSON." });
  console.error("Unhandled API error:", err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

const port = Number(process.env.PORT || 5000);
mongoose.connect(mongoUri)
  .then(async () => {
    const topology = await mongoose.connection.db.admin().command({ hello: 1 });
    supportsTransactions = Boolean(topology.setName || topology.msg === "isdbgrid");
    if (!supportsTransactions) {
      console.warn("MongoDB transactions are unavailable; hospital stock transfer approvals require a replica set.");
    }
    await Promise.all([
      User.updateMany({ role: "requester" }, { $set: { role: "patient", isVerified: true } }),
      User.updateMany({ role: "admin" }, { $set: { role: "superAdmin", isVerified: true } }),
      User.updateMany({ role: "donor", isVerified: { $exists: false } }, { $set: { isVerified: true } }),
      User.updateMany({ role: "patient", isVerified: { $exists: false } }, { $set: { isVerified: true } }),
      User.updateMany({ role: "hospital", isVerified: { $exists: false } }, { $set: { isVerified: false } }),
      User.updateMany({ isActive: { $exists: false } }, { $set: { isActive: true } }),
    ]);
    await syncDonationHistory();
    processDonationAnniversaries().catch((error) => console.error("Anniversary notification run failed:", error));
    const anniversaryTimer = setInterval(() => {
      processDonationAnniversaries().catch((error) => console.error("Anniversary notification run failed:", error));
    }, 30 * 60 * 1000);
    anniversaryTimer.unref();
    const server = app.listen(port, () => console.log(`LifeLine API listening on http://localhost:${port}`));
    server.on("error", (error) => {
      if (error.code === "EADDRINUSE") {
        console.error(`Cannot start the LifeLine API: port ${port} is already in use.`);
        console.error(`Identify the listener with: netstat -ano | findstr :${port}`);
        console.error("Stop only a confirmed LifeLine process, or configure PORT before retrying.");
      } else {
        console.error("API listener failed:", error.message);
      }
      mongoose.disconnect().finally(() => {
        process.exitCode = 1;
      });
    });
  })
  .catch((error) => {
    console.error("API startup failed:", error.message);
    process.exitCode = 1;
  });
