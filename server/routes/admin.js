import { z } from "zod";
import AccountReport from "../models/AccountReport.js";
import BloodRequest from "../models/BloodRequest.js";
import User from "../models/User.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();
router.use(authenticate, requireRole("superAdmin"));

const donorGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const donorSearchSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  search: z.string().trim().max(100).default(""),
  bloodGroup: z.enum(["Any", ...donorGroups]).default("Any"),
  status: z.enum(["all", "available", "unavailable", "pending", "verified", "suspended"]).default("all"),
});

router.get("/donors", async (req, res) => {
  const parsed = donorSearchSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid donor filters." });

  const { page, search, bloodGroup, status } = parsed.data;
  const filter = { role: "donor" };
  if (bloodGroup !== "Any") filter.bloodGroup = bloodGroup;
  if (status === "available") Object.assign(filter, { isAvailable: true, isActive: true });
  if (status === "unavailable") filter.isAvailable = false;
  if (status === "pending") filter.isVerified = false;
  if (status === "verified") filter.isVerified = true;
  if (status === "suspended") filter.isActive = false;
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(escaped, "i");
    filter.$or = ["name", "email", "phone", "city", "area"].map((field) => ({ [field]: match }));
  }

  const pageSize = 50;
  const [donors, total] = await Promise.all([
    User.find(filter)
      .select("name email age bloodGroup city area lastDonationAt isAvailable isVerified isActive createdAt +phone")
      .sort({ createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    User.countDocuments(filter),
  ]);
  res.json({
    donors: donors.map(({ _id, ...donor }) => ({ id: _id, ...donor })),
    page,
    total,
    hasMore: page * pageSize < total,
  });
});

router.patch("/donors/:id", async (req, res) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(7).max(30),
    age: z.number().int().min(1).max(120),
    bloodGroup: z.enum(donorGroups),
    city: z.string().trim().min(1).max(80),
    area: z.string().trim().min(1).max(80),
    lastDonationAt: z.iso.datetime().optional().or(z.literal("")),
    isAvailable: z.boolean(),
  }).superRefine((data, ctx) => {
    if (data.lastDonationAt && new Date(data.lastDonationAt) > new Date()) {
      ctx.addIssue({ code: "custom", message: "Last donation date cannot be in the future.", path: ["lastDonationAt"] });
    }
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check the donor details." });

  const donor = await User.findOneAndUpdate(
    { _id: req.params.id, role: "donor" },
    { $set: { ...parsed.data, lastDonationAt: parsed.data.lastDonationAt || null } },
    { new: true, runValidators: true }
  ).select("name email age bloodGroup city area lastDonationAt isAvailable isVerified isActive createdAt +phone").lean();
  if (!donor) return res.status(404).json({ error: "Donor account not found." });
  const { _id, ...details } = donor;
  res.json({ donor: { id: _id, ...details } });
});

router.get("/users", async (req, res) => {
  const parsed = z.object({ page: z.coerce.number().int().min(1).default(1) }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid account page." });
  const pageSize = 100;
  const [users, total] = await Promise.all([User.find({})
    .select("name email role city area organizationType isVerified isActive checkupPartner createdAt")
    .sort({ createdAt: -1 })
    .skip((parsed.data.page - 1) * pageSize)
    .limit(pageSize)
    .lean(), User.countDocuments()]);
  res.json({
    users: users.map(({ _id, ...user }) => ({ id: _id, ...user })),
    page: parsed.data.page,
    hasMore: parsed.data.page * pageSize < total,
  });
});

router.patch("/users/:id", async (req, res) => {
  const parsed = z.object({ action: z.enum(["verify", "suspend", "activate", "enableCheckups", "disableCheckups"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose a valid account action." });
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ error: "Account not found." });
  if (target.role === "superAdmin") return res.status(403).json({ error: "Super-admin accounts cannot be changed here." });
  if (parsed.data.action === "verify" && !["donor", "hospital"].includes(target.role)) {
    return res.status(400).json({ error: "Only donor and hospital accounts require verification." });
  }
  if (["enableCheckups", "disableCheckups"].includes(parsed.data.action) &&
      (target.role !== "hospital" || !target.isVerified)) {
    return res.status(400).json({ error: "Only verified hospitals can be designated as checkup partners." });
  }
  const update = parsed.data.action === "verify"
    ? { isVerified: true }
    : parsed.data.action === "enableCheckups" || parsed.data.action === "disableCheckups"
      ? { checkupPartner: parsed.data.action === "enableCheckups" }
      : { isActive: parsed.data.action === "activate" };
  const updated = await User.findByIdAndUpdate(target.id, { $set: update }, { new: true, runValidators: true });
  res.json({ user: { id: updated.id, role: updated.role, isVerified: updated.isVerified, isActive: updated.isActive, checkupPartner: updated.checkupPartner } });
});

router.get("/reports", async (_req, res) => {
  const reports = await AccountReport.find({ status: "pending" })
    .populate("reporter", "name email")
    .populate("target", "name email role city organizationType isVerified isActive")
    .sort({ createdAt: 1 })
    .limit(300)
    .lean();
  res.json({
    reports: reports.filter((report) => report.reporter && report.target).map((report) => ({
      id: report._id,
      reason: report.reason,
      createdAt: report.createdAt,
      reporter: { name: report.reporter.name, email: report.reporter.email },
      target: {
        id: report.target._id,
        name: report.target.name,
        email: report.target.email,
        role: report.target.role,
        city: report.target.city,
        organizationType: report.target.organizationType,
        isVerified: report.target.isVerified,
        isActive: report.target.isActive,
      },
    })),
  });
});

router.patch("/reports/:id", async (req, res) => {
  const parsed = z.object({ action: z.enum(["resolve", "dismiss", "suspend"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose resolve, dismiss, or suspend." });
  const report = await AccountReport.findById(req.params.id);
  if (!report || report.status !== "pending") return res.status(404).json({ error: "Pending account report not found." });
  if (parsed.data.action === "suspend") {
    const target = await User.findById(report.target);
    if (!target || target.role === "superAdmin") return res.status(409).json({ error: "This account cannot be suspended from a report." });
    await User.findByIdAndUpdate(target.id, { $set: { isActive: false } }, { runValidators: true });
  }
  report.status = parsed.data.action === "dismiss" ? "dismissed" : "resolved";
  await report.save();
  res.json({ id: report.id, status: report.status });
});

router.get("/stats", async (_req, res) => {
  const [patientCount, donorCount, hospitalCount, pendingVerification, activeRequests, pendingReports] = await Promise.all([
    User.countDocuments({ role: "patient", isActive: true }),
    User.countDocuments({ role: "donor", isActive: true }),
    User.countDocuments({ role: "hospital", isActive: true }),
    User.countDocuments({ role: { $in: ["donor", "hospital"] }, isVerified: false }),
    BloodRequest.countDocuments({ status: { $in: ["Pending", "In Progress"] }, verificationStatus: { $ne: "removed" } }),
    AccountReport.countDocuments({ status: "pending" }),
  ]);
  res.json({ patients: patientCount, donors: donorCount, hospitals: hospitalCount, pendingVerification, activeRequests, pendingReports });
});

export default router;
