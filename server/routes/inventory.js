import { z } from "zod";
import BloodInventory from "../models/BloodInventory.js";
import BloodTransfer from "../models/BloodTransfer.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { BloodTransferError, resolveBloodTransfer } from "../lib/bloodTransfers.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();
const groups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

router.get("/", async (req, res) => {
  const entries = await BloodInventory.find({
    units: { $gt: 0 },
    expiresAt: { $gt: new Date() },
    ...(req.query.bloodGroup && groups.includes(req.query.bloodGroup) ? { bloodGroup: req.query.bloodGroup } : {}),
  })
    .sort({ expiresAt: 1 })
    .limit(500)
    .populate("hospital", "name city area organizationType isVerified isActive publicContactPhone +phone")
    .lean();
  const city = typeof req.query.city === "string" ? req.query.city.trim().toLowerCase() : "";
  const inventory = entries
    .filter(({ hospital }) => hospital?.isVerified && hospital.isActive &&
      (!city || hospital.city?.toLowerCase().includes(city)))
    .map(({ _id, hospital, bloodGroup, units, expiresAt }) => ({
      id: _id,
      hospitalId: hospital._id,
      hospitalName: hospital.name,
      contactPhone: hospital.publicContactPhone ? hospital.phone : null,
      organizationType: hospital.organizationType,
      city: hospital.city,
      area: hospital.area,
      bloodGroup,
      units,
      expiresAt,
    }));
  res.json({ inventory });
});

router.get("/mine", authenticate, requireRole("hospital"), async (req, res) => {
  const inventory = await BloodInventory.find({ hospital: req.user.id }).sort({ expiresAt: 1 }).lean();
  res.json({ inventory: inventory.map(({ _id, bloodGroup, units, expiresAt }) => ({ id: _id, bloodGroup, units, expiresAt })) });
});

router.post("/", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before managing inventory." });
  const parsed = z.object({
    bloodGroup: z.enum(groups),
    units: z.coerce.number().int().min(0).max(100000),
    expiresAt: z.iso.datetime(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check the inventory details." });
  const expiresAt = new Date(parsed.data.expiresAt);
  if (expiresAt <= new Date()) return res.status(400).json({ error: "Expiry date must be in the future." });
  const entry = await BloodInventory.findOneAndUpdate(
    { hospital: req.user.id, bloodGroup: parsed.data.bloodGroup, expiresAt },
    { $set: { units: parsed.data.units } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  res.status(201).json({ inventory: { id: entry.id, bloodGroup: entry.bloodGroup, units: entry.units, expiresAt: entry.expiresAt } });
});

router.patch("/:id", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before managing inventory." });
  const parsed = z.object({
    units: z.coerce.number().int().min(0).max(100000),
    expiresAt: z.iso.datetime(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Provide valid stock units and an expiry date." });
  if (new Date(parsed.data.expiresAt) <= new Date()) return res.status(400).json({ error: "Expiry date must be in the future." });
  const entry = await BloodInventory.findOneAndUpdate(
    { _id: req.params.id, hospital: req.user.id },
    { $set: { units: parsed.data.units, expiresAt: new Date(parsed.data.expiresAt) } },
    { new: true, runValidators: true }
  );
  if (!entry) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ inventory: { id: entry.id, bloodGroup: entry.bloodGroup, units: entry.units, expiresAt: entry.expiresAt } });
});

router.delete("/:id", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before managing inventory." });
  const entry = await BloodInventory.findOneAndDelete({ _id: req.params.id, hospital: req.user.id });
  if (!entry) return res.status(404).json({ error: "Inventory record not found." });
  res.json({ id: entry.id, deleted: true });
});

router.post("/:id/transfer", authenticate, requireRole("hospital"), async (req, res, next) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before requesting blood transfers." });
  const parsed = z.object({
    units: z.coerce.number().int().min(1).max(100000),
    note: z.string().trim().max(300).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid number of units." });

  const inventory = await BloodInventory.findOne({
    _id: req.params.id,
    units: { $gt: 0 },
    expiresAt: { $gt: new Date() },
  }).populate("hospital", "name city area isVerified isActive");
  if (!inventory || !inventory.hospital?.isVerified || !inventory.hospital.isActive) {
    return res.status(404).json({ error: "Available inventory was not found." });
  }
  if (inventory.hospital.id === req.user.id) return res.status(400).json({ error: "You cannot transfer blood to your own facility." });
  if (parsed.data.units > inventory.units) return res.status(409).json({ error: `Only ${inventory.units} units are currently available in this batch.` });

  const existing = await BloodTransfer.findOne({
    inventory: inventory.id,
    requestingHospital: req.user.id,
    status: "Pending",
  });
  if (existing) return res.status(409).json({ error: "A pending transfer request already exists for this stock batch." });

  let transfer;
  try {
    transfer = await BloodTransfer.create({
      inventory: inventory.id,
      sourceHospital: inventory.hospital.id,
      requestingHospital: req.user.id,
      bloodGroup: inventory.bloodGroup,
      units: parsed.data.units,
      expiresAt: inventory.expiresAt,
      note: parsed.data.note,
    });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: "A pending transfer request already exists for this stock batch." });
    return next(error);
  }
  res.status(201).json({ message: "Blood transfer request sent. The source hospital must approve it.", transfer: { id: transfer.id, status: transfer.status } });
});

router.get("/transfers/mine", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified) return res.json({ incoming: [], outgoing: [] });
  const [incoming, outgoing] = await Promise.all([
    BloodTransfer.find({ sourceHospital: req.user.id }).sort({ createdAt: -1 }).populate("requestingHospital", "name city area +phone").lean(),
    BloodTransfer.find({ requestingHospital: req.user.id }).sort({ createdAt: -1 }).populate("sourceHospital", "name city area +phone").lean(),
  ]);
  const format = (transfer, counterpartyField) => ({
    id: transfer._id,
    bloodGroup: transfer.bloodGroup,
    units: transfer.units,
    expiresAt: transfer.expiresAt,
    status: transfer.status,
    note: transfer.note,
    createdAt: transfer.createdAt,
    facility: transfer[counterpartyField] ? {
      id: transfer[counterpartyField]._id,
      name: transfer[counterpartyField].name,
      city: transfer[counterpartyField].city,
      area: transfer[counterpartyField].area,
      phone: transfer[counterpartyField].phone,
    } : null,
  });
  res.json({
    incoming: incoming.map((transfer) => format(transfer, "requestingHospital")),
    outgoing: outgoing.map((transfer) => format(transfer, "sourceHospital")),
  });
});

router.patch("/transfers/:id/status", authenticate, requireRole("hospital"), async (req, res, next) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before managing transfer requests." });
  const parsed = z.object({ status: z.enum(["Approved", "Rejected", "Cancelled"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose Approved, Rejected, or Cancelled." });

  try {
    const transfer = await resolveBloodTransfer({
      transferId: req.params.id,
      hospitalId: req.user.id,
      status: parsed.data.status,
    });
    const message = parsed.data.status === "Approved"
      ? "Transfer approved. Stock has moved to the requesting facility."
      : `Transfer request ${parsed.data.status.toLowerCase()}.`;
    res.json({ message, transfer: { id: transfer.id, status: transfer.status } });
  } catch (error) {
    if (error instanceof BloodTransferError) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

export default router;
