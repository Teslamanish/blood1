import { z } from "zod";
import BloodRequest from "../models/BloodRequest.js";
import Notification from "../models/Notification.js";
import NotificationPreference from "../models/NotificationPreference.js";
import DonationResponse from "../models/DonationResponse.js";
import User from "../models/User.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { getEligibility, bloodGroupsMatch } from "../lib/eligibility.js";
import { EMERGENCY_BROADCAST_RADIUS_KM, isWithinEmergencyBroadcast } from "../lib/location.js";
import { sendMatchEmail } from "../lib/email.js";
import { getEmergencyAlertChannels } from "../lib/emergencyAlerts.js";
import { toPublicRequest } from "../lib/publicRequests.js";
import { canHospitalPostEmergencyRequest } from "../lib/requestPermissions.js";
import {
  canTransitionRequestStatus,
  getPublicRequestFilter,
  getVerifiedEmergencyRequestFilter,
  isOpenRequest,
} from "../lib/requestLifecycle.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();
const groups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Any"];
const createSchema = z.object({
  patientName: z.string().trim().min(2).max(100),
  bloodGroup: z.enum(groups),
  units: z.coerce.number().int().min(1).max(20),
  hospital: z.string().trim().min(2).max(120),
  city: z.string().trim().min(1).max(80),
  area: z.string().trim().min(1).max(80),
  neededBy: z.iso.datetime(),
  urgency: z.enum(["Routine", "Urgent", "Critical"]),
  notes: z.string().trim().max(500).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
}).superRefine((data, ctx) => {
  if ((data.latitude === undefined) !== (data.longitude === undefined)) {
    ctx.addIssue({ code: "custom", message: "Provide both location coordinates or neither.", path: ["latitude"] });
  }
});

router.get("/", async (req, res) => {
  const filter = getPublicRequestFilter(new Date(), req.query.status);
  if (req.query.city && typeof req.query.city === "string" && req.query.city.length <= 80) filter.city = new RegExp(`^${escapeRegex(req.query.city)}$`, "i");
  const requests = await BloodRequest.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  const urgencyOrder = { Critical: 0, Urgent: 1, Routine: 2 };
  requests.sort((a, b) =>
    urgencyOrder[a.urgency] - urgencyOrder[b.urgency] ||
    new Date(a.neededBy) - new Date(b.neededBy) ||
    new Date(b.createdAt) - new Date(a.createdAt)
  );
  res.json({ requests: requests.map(toPublicRequest) });
});

router.get("/:id/emergency", async (req, res) => {
  const request = await BloodRequest.findOne(getVerifiedEmergencyRequestFilter(req.params.id))
    .select("bloodGroup units hospital city area neededBy urgency status verificationStatus")
    .lean();
  if (!request) return res.status(404).json({ error: "Verified active emergency request not found." });
  res.json({
    request: {
      id: request._id,
      bloodGroup: request.bloodGroup,
      units: request.units,
      hospital: request.hospital,
      city: request.city,
      area: request.area,
      neededBy: request.neededBy,
      urgency: request.urgency,
      status: request.status,
      verificationStatus: request.verificationStatus,
    },
  });
});

router.post("/", authenticate, requireRole("patient", "hospital", "superAdmin"), async (req, res) => {
  if (req.user.role === "hospital" && !canHospitalPostEmergencyRequest(req.user)) {
    return res.status(403).json({ error: "Your facility must be verified before posting emergency requests." });
  }
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check your request details." });
  if (new Date(parsed.data.neededBy) <= new Date()) return res.status(400).json({ error: "Needed-by time must be in the future." });
  const { latitude, longitude, ...requestData } = parsed.data;
  const request = await BloodRequest.create({ ...requestData, requester: req.user.id });
  const cityFilter = { city: new RegExp(`^${escapeRegex(request.city)}$`, "i") };
  const donorFilter = {
    role: "donor",
    isAvailable: true,
    isVerified: true,
    isActive: true,
    ...(latitude === undefined ? cityFilter : {
      $or: [
        cityFilter,
        { location: { $geoWithin: { $centerSphere: [[longitude, latitude], EMERGENCY_BROADCAST_RADIUS_KM / 6378.1] } } },
      ],
    }),
  };
  const candidates = await User.find(donorFilter).select("email bloodGroup city area lastDonationAt +location.coordinates").lean();
  const matches = candidates.filter((donor) =>
    bloodGroupsMatch(donor.bloodGroup, request.bloodGroup) &&
    isWithinEmergencyBroadcast({
      donorCoordinates: donor.location?.coordinates,
      donorCity: donor.city,
      requestLatitude: latitude,
      requestLongitude: longitude,
      donorArea: donor.area,
      requestCity: request.city,
      requestArea: request.area,
    }) &&
    getEligibility(donor.lastDonationAt).eligible
  );
  const notice = `A ${request.urgency.toLowerCase()} ${request.bloodGroup} blood request is near ${request.hospital}, ${request.area}, ${request.city}.`;
  const preferences = matches.length
    ? await NotificationPreference.find({ donor: { $in: matches.map((donor) => donor._id) } })
      .select("donor emergencyInApp emergencyEmail")
      .lean()
    : [];
  const preferenceByDonor = new Map(preferences.map((preference) => [preference.donor.toString(), preference]));
  const recipients = matches.map((donor) => ({
    donor,
    channels: getEmergencyAlertChannels(preferenceByDonor.get(donor._id.toString())),
  })).filter(({ channels }) => channels.inApp || channels.email);
  const inAppRecipients = recipients.filter(({ channels }) => channels.inApp);
  const emailRecipients = recipients.filter(({ channels }) => channels.email);
  let notifiedDonorIds = new Set(inAppRecipients.map(({ donor }) => donor._id.toString()));
  if (inAppRecipients.length) {
    await Notification.bulkWrite(inAppRecipients.map(({ donor }) => ({
      updateOne: {
        filter: { recipient: donor._id, request: request._id },
        update: { $setOnInsert: { recipient: donor._id, request: request._id, message: notice } },
        upsert: true,
      },
    })), { ordered: false });
  }
  if (emailRecipients.length) {
    const emailResults = await Promise.all(emailRecipients.map(async ({ donor }) => {
      try { return await sendMatchEmail(donor.email, request) ? donor._id.toString() : null; }
      catch (error) { console.error("Could not send request match email:", error.message); }
    }));
    for (const donorId of emailResults.filter(Boolean)) notifiedDonorIds.add(donorId);
  }
  res.status(201).json({
    request: { ...request.toObject(), id: request.id },
    matchingDonorsNotified: notifiedDonorIds.size,
    broadcastRadiusKm: latitude === undefined ? null : EMERGENCY_BROADCAST_RADIUS_KM,
  });
});

router.get("/reported", authenticate, requireRole("superAdmin"), async (_req, res) => {
  const reports = await BloodRequest.find({ "reports.0": { $exists: true }, verificationStatus: "unreviewed" })
    .sort({ createdAt: 1 })
    .populate("requester", "name")
    .lean();
  res.json({ requests: reports.map((item) => ({
    id: item._id,
    patientName: item.patientName,
    bloodGroup: item.bloodGroup,
    hospital: item.hospital,
    city: item.city,
    area: item.area,
    status: item.status,
    requesterName: item.requester?.name || "Community member",
    reports: item.reports.map(({ reason, createdAt }) => ({ reason, createdAt })),
  })) });
});

router.patch("/:id/review", authenticate, requireRole("superAdmin"), async (req, res) => {
  const parsed = z.object({ action: z.enum(["verify", "remove"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose verify or remove." });
  const request = await BloodRequest.findByIdAndUpdate(
    req.params.id,
    { $set: { verificationStatus: parsed.data.action === "verify" ? "verified" : "removed" } },
    { new: true, runValidators: true }
  );
  if (!request) return res.status(404).json({ error: "Request not found." });
  res.json({ id: request.id, verificationStatus: request.verificationStatus });
});

router.post("/:id/respond", authenticate, requireRole("donor"), async (req, res) => {
  const request = await BloodRequest.findById(req.params.id);
  if (!request || request.verificationStatus === "removed") return res.status(404).json({ error: "Request not found." });
  if (!isOpenRequest(request)) return res.status(409).json({ error: "This request is no longer active." });
  const donor = await User.findById(req.user.id).select("+phone");
  if (!donor.isVerified) return res.status(403).json({ error: "Your donor account must be verified before responding." });
  if (!donor.isAvailable) return res.status(403).json({ error: "Mark your donor profile available before responding." });
  if (!bloodGroupsMatch(donor.bloodGroup, request.bloodGroup) ||
      donor.city?.toLowerCase() !== request.city.toLowerCase() ||
      donor.area?.toLowerCase() !== request.area.toLowerCase()) {
    return res.status(403).json({ error: "This request does not match your blood group and location." });
  }
  if (!getEligibility(donor.lastDonationAt).eligible) {
    return res.status(403).json({ error: "You do not pass the preliminary 90-day interval check. Please follow qualified blood-bank guidance." });
  }
  const existing = await DonationResponse.findOne({ request: request.id, donor: donor.id });
  if (existing) return res.status(409).json({ error: "You've already offered to help with this request." });
  await DonationResponse.create({ request: request.id, donor: donor.id });
  res.status(201).json({ message: "Thank you for offering to help. Your contact details are now visible privately to the requester.", requestId: request.id });
});

router.post("/:id/hospital-response", authenticate, requireRole("hospital"), async (req, res) => {
  const parsed = z.object({
    availableUnits: z.coerce.number().int().min(0).max(100000),
    message: z.string().trim().max(300).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Provide available units and a short message." });
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before responding to requests." });
  const request = await BloodRequest.findById(req.params.id).select("city status verificationStatus neededBy");
  if (!request || request.verificationStatus === "removed") return res.status(404).json({ error: "Request not found." });
  if (!isOpenRequest(request)) return res.status(409).json({ error: "This request is no longer active." });
  if (request.city.toLowerCase() !== req.user.city?.toLowerCase()) {
    return res.status(403).json({ error: "You can only respond to requests in your facility's city." });
  }
  const activeRequestFilter = {
    _id: req.params.id,
    status: { $in: ["Pending", "In Progress"] },
    verificationStatus: { $ne: "removed" },
    neededBy: { $gt: new Date() },
  };
  const responseDetails = {
    hospital: req.user.id,
    availableUnits: parsed.data.availableUnits,
    message: parsed.data.message,
    createdAt: new Date(),
  };
  let updated = await BloodRequest.findOneAndUpdate(
    { ...activeRequestFilter, "hospitalResponses.hospital": req.user.id },
    { $set: {
      "hospitalResponses.$.availableUnits": responseDetails.availableUnits,
      "hospitalResponses.$.message": responseDetails.message,
      "hospitalResponses.$.createdAt": responseDetails.createdAt,
    } },
    { new: true, runValidators: true }
  );
  let created = false;
  if (!updated) {
    updated = await BloodRequest.findOneAndUpdate(
      { ...activeRequestFilter, hospitalResponses: { $not: { $elemMatch: { hospital: req.user.id } } } },
      { $push: { hospitalResponses: responseDetails } },
      { new: true, runValidators: true }
    );
    created = Boolean(updated);
  }
  if (!updated) {
    const currentRequest = await BloodRequest.findById(req.params.id).select("status verificationStatus neededBy hospitalResponses");
    if (!currentRequest || currentRequest.verificationStatus === "removed") return res.status(404).json({ error: "Request not found." });
    if (!isOpenRequest(currentRequest)) return res.status(409).json({ error: "This request is no longer active." });
    updated = await BloodRequest.findOneAndUpdate(
      { ...activeRequestFilter, "hospitalResponses.hospital": req.user.id },
      { $set: {
        "hospitalResponses.$.availableUnits": responseDetails.availableUnits,
        "hospitalResponses.$.message": responseDetails.message,
        "hospitalResponses.$.createdAt": responseDetails.createdAt,
      } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ error: "The facility response could not be saved. Please try again." });
  }
  res.status(created ? 201 : 200).json({
    message: created
      ? "Your facility's availability has been shared with the patient."
      : "Your facility's availability has been updated.",
  });
});

router.patch("/:id/status", authenticate, async (req, res) => {
  const parsed = z.object({ status: z.enum(["Pending", "In Progress", "Fulfilled", "Cancelled"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose a valid request status." });
  const request = await BloodRequest.findById(req.params.id);
  if (!request) return res.status(404).json({ error: "Request not found." });
  if (request.verificationStatus === "removed") return res.status(404).json({ error: "Request not found." });
  const isOwner = req.user.role === "patient" && request.requester.toString() === req.user.id;
  const isHospital = req.user.role === "hospital" && req.user.isVerified &&
    request.city.toLowerCase() === req.user.city?.toLowerCase();
  if (req.user.role !== "superAdmin" && !isOwner && !isHospital) {
    return res.status(403).json({ error: "Only the requester, a verified local hospital, or a super admin can update this request." });
  }
  if (!canTransitionRequestStatus(request.status, parsed.data.status)) {
    return res.status(409).json({ error: "This request status cannot be changed after it is closed." });
  }
  if (!isOpenRequest(request) && parsed.data.status !== "Cancelled" && parsed.data.status !== request.status) {
    return res.status(409).json({ error: "An expired request can only be cancelled." });
  }
  request.status = parsed.data.status;
  await request.save();
  res.json({ request: { id: request.id, status: request.status } });
});

router.post("/:id/report", authenticate, async (req, res) => {
  const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Add a short reason for reporting this request." });
  const request = await BloodRequest.findById(req.params.id);
  if (!request) return res.status(404).json({ error: "Request not found." });
  if (!request.reports.some((report) => report.user.toString() === req.user.id)) {
    request.reports.push({ user: req.user.id, reason: parsed.data.reason });
    await request.save();
  }
  res.status(201).json({ message: "Thank you. The report has been sent to our moderators." });
});

router.get("/mine", authenticate, async (req, res) => {
  const [requests, notifications] = await Promise.all([
    BloodRequest.find({ requester: req.user.id }).sort({ createdAt: -1 }).lean(),
    req.user.role === "donor"
      ? Notification.find({ recipient: req.user.id }).sort({ createdAt: -1 }).limit(30).populate("request", "bloodGroup hospital city area neededBy urgency status verificationStatus").lean()
      : [],
  ]);
  const responses = requests.length
    ? await DonationResponse.find({ request: { $in: requests.map((item) => item._id) } })
      .populate({ path: "donor", select: "name phone +phone" })
      .lean()
    : [];
  const hospitalResponses = requests.length
    ? await BloodRequest.find({ _id: { $in: requests.map((item) => item._id) } })
      .select("hospitalResponses")
      .populate({ path: "hospitalResponses.hospital", select: "name organizationType" })
      .lean()
    : [];
  const hospitalResponsesByRequest = new Map(
    hospitalResponses.map((item) => [
      item._id.toString(),
      (item.hospitalResponses || []).filter((response) => response.hospital).map((response) => ({
        hospitalName: response.hospital.name,
        organizationType: response.hospital.organizationType,
        availableUnits: response.availableUnits,
        message: response.message,
        createdAt: response.createdAt,
      })),
    ])
  );
  const responsesByRequest = new Map();
  for (const response of responses) {
    const key = response.request.toString();
    const current = responsesByRequest.get(key) || [];
    if (response.donor) current.push({ name: response.donor.name, phone: response.donor.phone, createdAt: response.createdAt });
    responsesByRequest.set(key, current);
  }
  res.json({
    requests: requests.map((item) => ({
      ...item,
      id: item._id,
      responses: responsesByRequest.get(item._id.toString()) || [],
      hospitalResponses: hospitalResponsesByRequest.get(item._id.toString()) || [],
    })),
    notifications: notifications.map((item) => ({
      id: item._id,
      message: item.message,
      createdAt: item.createdAt,
      readAt: item.readAt,
      request: item.request ? {
        ...item.request,
        isActive: isOpenRequest(item.request),
      } : null,
    })),
  });
});

router.patch("/notifications/:id/read", authenticate, async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipient: req.user.id },
    { $set: { readAt: new Date() } },
    { new: true }
  );
  if (!notification) return res.status(404).json({ error: "Notification not found." });
  res.json({ id: notification.id, readAt: notification.readAt });
});

router.get("/stats", async (_req, res) => {
  const [totals, donorCount] = await Promise.all([
    BloodRequest.aggregate([
      { $match: {
        verificationStatus: { $ne: "removed" },
        status: { $in: ["Pending", "In Progress", "Fulfilled"] },
        $or: [{ status: "Fulfilled" }, { neededBy: { $gt: new Date() } }],
      } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    User.countDocuments({ role: "donor", isAvailable: true, isVerified: true, isActive: true }),
  ]);
  const counts = Object.fromEntries(totals.map(({ _id, count }) => [_id, count]));
  res.json({ requests: counts, donors: donorCount, livesImpacted: counts.Fulfilled || 0 });
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default router;
