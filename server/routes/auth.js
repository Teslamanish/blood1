import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import User from "../models/User.js";
import { authenticate } from "../middleware/auth.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: "Too many sign-in attempts. Please wait a few minutes and try again." }),
});
const groups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(100),
  role: z.enum(["donor", "patient", "hospital"]),
  phone: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().trim().min(7).max(30).optional()
  ),
  age: z.number().int().min(1).max(120).optional(),
  organizationType: z.enum(["hospital", "blood-bank"]).optional(),
  publicContactPhone: z.boolean().optional(),
  bloodGroup: z.enum(groups).optional(),
  city: z.string().trim().max(80).optional(),
  area: z.string().trim().max(80).optional(),
  lastDonationAt: z.iso.datetime().optional().or(z.literal("")),
  mapConsent: z.boolean().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
}).superRefine((data, ctx) => {
  if (data.role === "donor" && (!data.age || !data.bloodGroup || !data.city || !data.area || !data.phone)) {
    ctx.addIssue({ code: "custom", message: "Donors need an age, blood group, city, area, and phone number.", path: ["role"] });
  }
  if (data.role === "hospital" && (!data.organizationType || !data.city || !data.area || !data.phone)) {
    ctx.addIssue({ code: "custom", message: "Hospital accounts need a facility type, phone number, city, and area.", path: ["role"] });
  }
  if ((data.latitude === undefined) !== (data.longitude === undefined)) {
    ctx.addIssue({ code: "custom", message: "Provide both map coordinates or neither.", path: ["latitude"] });
  }
  if (data.mapConsent && (data.latitude === undefined || data.longitude === undefined)) {
    ctx.addIssue({ code: "custom", message: "Add a location before consenting to appear on the map.", path: ["mapConsent"] });
  }
  if (data.lastDonationAt && new Date(data.lastDonationAt) > new Date()) {
    ctx.addIssue({ code: "custom", message: "Last donation date cannot be in the future.", path: ["lastDonationAt"] });
  }
});

function sessionToken(user) {
  return jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "7d" });
}
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    bloodGroup: user.bloodGroup,
    city: user.city,
    area: user.area,
    organizationType: user.organizationType,
    isVerified: user.isVerified,
    checkupPartner: user.checkupPartner,
    publicContactPhone: user.role === "hospital" && user.publicContactPhone === true,
  };
}

router.post("/register", loginRateLimit, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check your details." });
  const data = parsed.data;
  const email = data.email.toLowerCase();
  if (await User.exists({ email })) return res.status(409).json({ error: "An account with that email already exists." });
  const location = data.mapConsent ? { type: "Point", coordinates: [data.longitude, data.latitude] } : undefined;
  const user = await User.create({
    name: data.name,
    email,
    passwordHash: await bcrypt.hash(data.password, 12),
    role: data.role,
    phone: data.phone,
    age: data.age,
    organizationType: data.organizationType,
    publicContactPhone: data.role === "hospital" && data.publicContactPhone === true,
    bloodGroup: data.bloodGroup,
    city: data.city,
    area: data.area,
    lastDonationAt: data.lastDonationAt || undefined,
    isVerified: data.role === "patient",
    mapConsent: Boolean(data.mapConsent && location),
    location,
  });
  res.status(201).json({ token: sessionToken(user), user: publicUser(user) });
});

router.post("/login", loginRateLimit, async (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(1).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid email and password." });
  const user = await User.findOne({ email: parsed.data.email.toLowerCase() }).select("+passwordHash");
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  if (!user.isActive) return res.status(403).json({ error: "This account has been suspended. Contact platform support." });
  res.json({ token: sessionToken(user), user: publicUser(user) });
});

router.get("/me", authenticate, async (req, res) => {
  const user = await User.findById(req.user.id).select("+phone +location.coordinates");
  res.json({
    user: {
      ...publicUser(user),
      phone: user.phone,
      age: user.age,
      organizationType: user.organizationType,
      lastDonationAt: user.lastDonationAt,
      isAvailable: user.isAvailable,
      isVerified: user.isVerified,
      isActive: user.isActive,
      publicContactPhone: user.publicContactPhone === true,
      mapConsent: user.mapConsent,
      latitude: user.location?.coordinates?.[1],
      longitude: user.location?.coordinates?.[0],
    },
  });
});

router.patch("/me", authenticate, async (req, res) => {
  if (req.user.role === "hospital") {
    const parsed = z.object({ publicContactPhone: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Choose whether your facility phone may appear on public stock listings." });
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: { publicContactPhone: parsed.data.publicContactPhone } },
      { new: true, runValidators: true }
    );
    if (!user) return res.status(404).json({ error: "Facility profile not found." });
    return res.json({ user: { ...publicUser(user), publicContactPhone: user.publicContactPhone } });
  }
  if (req.user.role !== "donor") return res.status(403).json({ error: "Only donor profiles can be updated here." });
  const schema = z.object({
    phone: z.string().trim().min(7).max(30),
    age: z.number().int().min(1).max(120),
    city: z.string().trim().min(1).max(80),
    area: z.string().trim().min(1).max(80),
    bloodGroup: z.enum(groups),
    lastDonationAt: z.iso.datetime().optional().or(z.literal("")),
    isAvailable: z.boolean(),
    mapConsent: z.boolean(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  }).superRefine((data, ctx) => {
    if ((data.latitude === undefined) !== (data.longitude === undefined)) {
      ctx.addIssue({ code: "custom", message: "Provide both map coordinates or neither.", path: ["latitude"] });
    }
    if (data.mapConsent && (data.latitude === undefined || data.longitude === undefined)) {
      ctx.addIssue({ code: "custom", message: "Add a location before consenting to appear on the map.", path: ["mapConsent"] });
    }
    if (data.lastDonationAt && new Date(data.lastDonationAt) > new Date()) {
      ctx.addIssue({ code: "custom", message: "Last donation date cannot be in the future.", path: ["lastDonationAt"] });
    }
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check your profile." });
  const data = parsed.data;
  const update = {
    phone: data.phone,
    age: data.age,
    city: data.city,
    area: data.area,
    bloodGroup: data.bloodGroup,
    lastDonationAt: data.lastDonationAt || null,
    isAvailable: data.isAvailable,
    mapConsent: data.mapConsent,
  };
  const updateOperation = { $set: update };
  if (data.mapConsent) update.location = { type: "Point", coordinates: [data.longitude, data.latitude] };
  else updateOperation.$unset = { location: 1 };
  const user = await User.findByIdAndUpdate(req.user.id, updateOperation, { new: true, runValidators: true }).select("+phone");
  res.json({ user: { ...publicUser(user), phone: user.phone, age: user.age, lastDonationAt: user.lastDonationAt, isAvailable: user.isAvailable, mapConsent: user.mapConsent } });
});

export default router;
