import { z } from "zod";
import User from "../models/User.js";
import { getEligibility, donorGroupsForSearch, RARE_BLOOD_GROUPS } from "../lib/eligibility.js";
import { authenticate } from "../middleware/auth.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();
const querySchema = z.object({
  bloodGroup: z.enum(["Any", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).default("Any"),
  includeCompatible: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  rareOnly: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  city: z.string().trim().max(80).optional(),
  area: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

router.get("/", async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid donor search filters." });
  const { bloodGroup, rareOnly, includeCompatible, city, area, page } = parsed.data;
  const filter = { role: "donor", isAvailable: true, isVerified: true, isActive: true };
  filter.bloodGroup = {
    $in: rareOnly
      ? bloodGroup === "Any" ? RARE_BLOOD_GROUPS : RARE_BLOOD_GROUPS.includes(bloodGroup) ? [bloodGroup] : []
      : donorGroupsForSearch(bloodGroup, includeCompatible),
  };
  if (city) filter.city = new RegExp(`^${escapeRegex(city)}$`, "i");
  if (area) filter.area = new RegExp(`^${escapeRegex(area)}$`, "i");
  const donors = await User.find(filter)
    .select("name bloodGroup city area lastDonationAt mapConsent")
    .sort({ createdAt: -1 })
    .skip((page - 1) * 20)
    .limit(20)
    .lean();
  const eligible = donors.map((donor) => ({ ...donor, ...getEligibility(donor.lastDonationAt) })).filter((donor) => donor.eligible);
  res.json({
    donors: eligible.map(({ _id, name, bloodGroup, city: donorCity, area: donorArea, nextEligibleDate }) => ({
      id: _id, name, bloodGroup, city: donorCity, area: donorArea, nextEligibleDate,
    })),
    page,
    includeCompatible,
    preliminaryOnly: true,
    notice: "This 90-day filter is preliminary only. Blood-bank personnel determine final eligibility.",
  });
});

router.get("/me", authenticate, async (req, res) => {
  if (req.user.role !== "donor") return res.status(403).json({ error: "Donor profile required." });
  const donor = await User.findById(req.user.id).select("+phone +location.coordinates").lean();
  res.json({
    donor: {
      id: donor._id,
      name: donor.name,
      email: donor.email,
      phone: donor.phone,
      age: donor.age,
      bloodGroup: donor.bloodGroup,
      city: donor.city,
      area: donor.area,
      lastDonationAt: donor.lastDonationAt,
      isAvailable: donor.isAvailable,
      isVerified: donor.isVerified,
      mapConsent: donor.mapConsent,
      latitude: donor.location?.coordinates?.[1],
      longitude: donor.location?.coordinates?.[0],
      ...getEligibility(donor.lastDonationAt),
    },
  });
});

router.patch("/me/availability", authenticate, async (req, res) => {
  if (req.user.role !== "donor") return res.status(403).json({ error: "Donor profile required." });
  const parsed = z.object({ isAvailable: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose whether you're available to donate." });
  const donor = await User.findByIdAndUpdate(
    req.user.id,
    { $set: { isAvailable: parsed.data.isAvailable } },
    { new: true, runValidators: true }
  ).select("isAvailable");
  if (!donor) return res.status(404).json({ error: "Donor profile not found." });
  res.json({ isAvailable: donor.isAvailable });
});

router.get("/map", async (req, res) => {
  const donors = await User.find({ role: "donor", isAvailable: true, isVerified: true, isActive: true, mapConsent: true, "location.coordinates.0": { $exists: true } })
    .select("bloodGroup city area lastDonationAt location.coordinates")
    .lean();
  const points = donors
    .map((donor) => ({ donor, eligibility: getEligibility(donor.lastDonationAt) }))
    .filter(({ eligibility }) => eligibility.eligible)
    .map(({ donor }) => {
      const [lng, lat] = donor.location.coordinates;
      const offset = (seed) => ((Math.sin(seed * 12.9898) * 43758.5453) % 1) * 0.012;
      const safeLat = lat + offset(donor._id.toString().charCodeAt(0));
      const safeLng = lng + offset(donor._id.toString().charCodeAt(1));
      return { id: donor._id, bloodGroup: donor.bloodGroup, city: donor.city, area: donor.area, latitude: safeLat, longitude: safeLng };
    });
  res.json({ donors: points, privacy: "Only approximate locations from donors who explicitly opted in are shown." });
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default router;
