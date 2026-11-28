import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import AnniversaryNotification from "../models/AnniversaryNotification.js";
import DonationRecord from "../models/DonationRecord.js";
import DonationResponse from "../models/DonationResponse.js";
import DonorAchievement from "../models/DonorAchievement.js";
import DonorCertificate from "../models/DonorCertificate.js";
import DonorGallery from "../models/DonorGallery.js";
import DonorReward from "../models/DonorReward.js";
import NotificationPreference from "../models/NotificationPreference.js";
import User from "../models/User.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { getNextDonationAnniversary } from "../lib/anniversaries.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();
const milestones = {
  1: { title: "Beginner Hero", prize: "Digital appreciation badge" },
  3: { title: "Life Saver", prize: "Donor wellness kit" },
  5: { title: "Super Hero", prize: "Community Hero award" },
  10: { title: "Champion Donor", prize: "Lifetime recognition award" },
};
const photoPattern = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const maxPhotoBytes = 2 * 1024 * 1024;

router.get("/heroes", async (_req, res) => {
  const galleries = await DonorGallery.find({ publicConsent: true, status: "approved", photo: { $exists: true } })
    .select("donor")
    .sort({ reviewedAt: -1 })
    .limit(100)
    .populate("donor", "name bloodGroup isVerified isActive")
    .lean();
  const eligible = galleries.filter(({ donor }) => donor?.isVerified && donor.isActive);
  const donorIds = eligible.map(({ donor }) => donor._id);
  const [donations, certificates, achievements, rewards] = await Promise.all([
    DonationRecord.find({ donor: { $in: donorIds }, status: "approved" }).select("donor donatedAt").sort({ donatedAt: -1 }).lean(),
    DonorCertificate.find({ donor: { $in: donorIds }, status: "approved" }).select("donor certificateId donationHistory").populate("donationHistory", "donatedAt").lean(),
    DonorAchievement.find({ donor: { $in: donorIds }, status: "approved" }).select("donor milestone title").lean(),
    DonorReward.find({ donor: { $in: donorIds }, status: { $in: ["approved", "issued"] } }).select("donor milestone title prize status").lean(),
  ]);
  const groupByDonor = (items) => items.reduce((result, item) => {
    const key = item.donor.toString();
    (result[key] ||= []).push(item);
    return result;
  }, {});
  const donationsByDonor = groupByDonor(donations);
  const certificatesByDonor = groupByDonor(certificates);
  const achievementsByDonor = groupByDonor(achievements);
  const rewardsByDonor = groupByDonor(rewards);
  res.json({
    heroes: eligible.map(({ _id, donor }) => {
      const id = donor._id.toString();
      return {
        id,
        name: donor.name,
        bloodGroup: donor.bloodGroup,
        photoUrl: `/api/recognition/heroes/${_id}/photo`,
        donationCount: donationsByDonor[id]?.length || 0,
        donations: (donationsByDonor[id] || []).map(({ donatedAt }) => donatedAt),
        certificates: (certificatesByDonor[id] || []).map(({ certificateId }) => certificateId),
        achievements: achievementsByDonor[id] || [],
        rewards: rewardsByDonor[id] || [],
      };
    }),
  });
});

router.get("/heroes/:id/photo", async (req, res) => {
  const gallery = await DonorGallery.findOne({
    _id: req.params.id,
    publicConsent: true,
    status: "approved",
  }).select("+photo").populate("donor", "isVerified isActive");
  if (!gallery?.photo || !gallery.donor?.isVerified || !gallery.donor.isActive) {
    return res.status(404).json({ error: "This donor photo is not publicly available." });
  }
  res.set("Cache-Control", "no-store").type(gallery.mimeType).send(gallery.photo);
});

router.get("/certificates/:certificateId", async (req, res) => {
  const certificate = await DonorCertificate.findOne({
    certificateId: req.params.certificateId.toUpperCase(),
    status: "approved",
  })
    .populate("donor", "name")
    .populate({ path: "donationHistory", select: "donatedAt status" })
    .lean();
  if (!certificate || !certificate.donor || certificate.donationHistory?.status !== "approved") {
    return res.status(404).json({ error: "Approved certificate not found." });
  }
  res.json({
    certificate: {
      certificateId: certificate.certificateId,
      donorName: certificate.donor.name,
      donatedAt: certificate.donationHistory.donatedAt,
      verified: true,
    },
  });
});

router.get("/me", authenticate, requireRole("donor"), async (req, res) => {
  const [gallery, preference, donations, certificates, achievements, rewards, anniversaryNotifications] = await Promise.all([
    DonorGallery.findOne({ donor: req.user.id }).select("+photo").lean(),
    NotificationPreference.findOneAndUpdate(
      { donor: req.user.id },
      { $setOnInsert: { donor: req.user.id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean(),
    DonationRecord.find({ donor: req.user.id }).sort({ donatedAt: -1 }).lean(),
    DonorCertificate.find({ donor: req.user.id }).populate("donationHistory", "donatedAt status").sort({ createdAt: -1 }).lean(),
    DonorAchievement.find({ donor: req.user.id }).sort({ milestone: 1 }).lean(),
    DonorReward.find({ donor: req.user.id }).sort({ milestone: 1 }).lean(),
    AnniversaryNotification.find({ donor: req.user.id }).sort({ scheduledAt: -1 }).limit(20).lean(),
  ]);
  const approvedDonations = donations.filter(({ status }) => status === "approved");
  const photoUrl = gallery?.photo && gallery.mimeType
    ? `data:${gallery.mimeType};base64,${gallery.photo.toString("base64")}`
    : null;
  res.json({
    photo: photoUrl,
    photoStatus: gallery?.status || "empty",
    publicConsent: gallery?.publicConsent || false,
    preferences: {
      anniversaryEnabled: preference.anniversaryEnabled,
      inApp: preference.inApp,
      email: preference.email,
      whatsapp: preference.whatsapp,
      emergencyInApp: preference.emergencyInApp ?? true,
      emergencyEmail: preference.emergencyEmail ?? false,
    },
    donationCount: approvedDonations.length,
    nextAnniversary: getNextDonationAnniversary(approvedDonations),
    donations: donations.map(({ _id, donatedAt, status, reviewNote }) => ({
      id: _id, donatedAt, status, reviewNote,
    })),
    certificates: certificates.map(({ _id, certificateId, status, donationHistory, reviewNote }) => ({
      id: _id, certificateId, status, donatedAt: donationHistory?.donatedAt,
      donationApproved: donationHistory?.status === "approved", reviewNote,
    })),
    achievements: achievements.map(({ _id, milestone, title, status, reviewNote }) => ({
      id: _id, milestone, title, status, reviewNote,
    })),
    rewards: rewards.map(({ _id, milestone, title, prize, status, reviewNote }) => ({
      id: _id, milestone, title, prize, status, reviewNote,
    })),
    anniversaryNotifications: anniversaryNotifications.map(({ _id, anniversaryYear, scheduledAt, status, channels, message }) => ({
      id: _id, anniversaryYear, scheduledAt, status, channels, message,
    })),
  });
});

router.patch("/me/preferences", authenticate, requireRole("donor"), async (req, res) => {
  const parsed = z.object({
    anniversaryEnabled: z.boolean(),
    inApp: z.boolean(),
    email: z.boolean(),
    whatsapp: z.boolean(),
    emergencyInApp: z.boolean(),
    emergencyEmail: z.boolean(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose valid anniversary notification preferences." });
  const preferences = await NotificationPreference.findOneAndUpdate(
    { donor: req.user.id },
    { $set: parsed.data, $setOnInsert: { donor: req.user.id } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  ).lean();
  res.json({ preferences: {
    anniversaryEnabled: preferences.anniversaryEnabled,
    inApp: preferences.inApp,
    email: preferences.email,
    whatsapp: preferences.whatsapp,
    emergencyInApp: preferences.emergencyInApp,
    emergencyEmail: preferences.emergencyEmail,
  } });
});

router.patch("/me/public-consent", authenticate, requireRole("donor"), async (req, res) => {
  const parsed = z.object({ publicConsent: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose whether your profile may appear publicly." });
  const gallery = await DonorGallery.findOneAndUpdate(
    { donor: req.user.id },
    { $set: { publicConsent: parsed.data.publicConsent }, $setOnInsert: { donor: req.user.id, status: "pending" } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
  res.json({ publicConsent: gallery.publicConsent, photoStatus: gallery.status });
});

router.put("/me/photo", authenticate, requireRole("donor"), async (req, res) => {
  const parsed = z.object({ photo: z.string().max(2_900_000), publicConsent: z.literal(true) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Upload an image under 2 MB and explicitly consent to public display." });
  const match = parsed.data.photo.match(photoPattern);
  if (!match) return res.status(400).json({ error: "Use a JPEG, PNG, or WebP image." });
  const uploadedPhoto = Buffer.from(match[2], "base64");
  if (uploadedPhoto.length === 0 || uploadedPhoto.length > maxPhotoBytes || !isImageSignature(uploadedPhoto, match[1])) {
    return res.status(400).json({ error: "The image is invalid or exceeds the 2 MB limit." });
  }
  let photo;
  try {
    photo = await sharp(uploadedPhoto, { limitInputPixels: 20_000_000 })
      .rotate()
      .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    return res.status(400).json({ error: "This image could not be decoded. Please choose another photo." });
  }
  if (photo.length > maxPhotoBytes) return res.status(400).json({ error: "The processed image exceeds the 2 MB limit." });
  const gallery = await DonorGallery.findOneAndUpdate(
    { donor: req.user.id },
    { $set: { photo, mimeType: "image/jpeg", publicConsent: true, status: "pending", reviewedBy: null, reviewedAt: null } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
  res.json({ photoStatus: gallery.status, publicConsent: gallery.publicConsent });
});

router.delete("/me/photo", authenticate, requireRole("donor"), async (req, res) => {
  await DonorGallery.updateOne(
    { donor: req.user.id },
    { $unset: { photo: 1, mimeType: 1 }, $set: { publicConsent: false, status: "pending" } }
  );
  res.json({ removed: true, publicConsent: false });
});

router.get("/admin/review", authenticate, requireRole("superAdmin"), async (_req, res) => {
  const [photos, donations, certificates, achievements, rewards] = await Promise.all([
    DonorGallery.find({ status: "pending", photo: { $exists: true } }).populate("donor", "name email bloodGroup").select("donor publicConsent createdAt").sort({ createdAt: 1 }).limit(100).lean(),
    DonationRecord.find({ status: "pending" }).populate("donor", "name email bloodGroup").populate("donation").sort({ createdAt: 1 }).limit(100).lean(),
    DonorCertificate.find({ status: "pending" }).populate("donor", "name email").populate("donationHistory", "donatedAt").sort({ createdAt: 1 }).limit(100).lean(),
    DonorAchievement.find({ status: "pending" }).populate("donor", "name email").sort({ createdAt: 1 }).limit(100).lean(),
    DonorReward.find({ status: "pending" }).populate("donor", "name email").sort({ createdAt: 1 }).limit(100).lean(),
  ]);
  res.json({
    photos: photos.filter(({ donor }) => donor).map(({ _id, donor, publicConsent, createdAt }) => ({ id: _id, donor, publicConsent, createdAt })),
    donations: donations.filter(({ donor }) => donor).map(({ _id, donor, donatedAt, createdAt }) => ({ id: _id, donor, donatedAt, createdAt })),
    certificates: certificates.filter(({ donor }) => donor).map(({ _id, donor, certificateId, donationHistory, createdAt }) => ({ id: _id, donor, certificateId, donatedAt: donationHistory?.donatedAt, createdAt })),
    achievements: achievements.filter(({ donor }) => donor).map(({ _id, donor, milestone, title, createdAt }) => ({ id: _id, donor, milestone, title, createdAt })),
    rewards: rewards.filter(({ donor }) => donor).map(({ _id, donor, milestone, title, prize, createdAt }) => ({ id: _id, donor, milestone, title, prize, createdAt })),
  });
});

router.get("/admin/photo/:id", authenticate, requireRole("superAdmin"), async (req, res) => {
  const gallery = await DonorGallery.findOne({ _id: req.params.id, status: "pending" })
    .select("+photo")
    .populate("donor", "name");
  if (!gallery?.photo || !gallery.donor) return res.status(404).json({ error: "Pending donor photo not found." });
  res.set("Cache-Control", "no-store").json({
    photo: `data:${gallery.mimeType};base64,${gallery.photo.toString("base64")}`,
  });
});

router.patch("/admin/review/:kind/:id", authenticate, requireRole("superAdmin"), async (req, res) => {
  const parsed = z.object({
    action: z.enum(["approve", "reject", "issue"]),
    reviewNote: z.string().trim().max(300).default(""),
    prize: z.string().trim().min(2).max(120).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose an approval action and valid review details." });
  const { action, reviewNote, prize } = parsed.data;
  const models = {
    photo: DonorGallery,
    donation: DonationRecord,
    certificate: DonorCertificate,
    achievement: DonorAchievement,
    reward: DonorReward,
  };
  const Model = Object.hasOwn(models, req.params.kind) ? models[req.params.kind] : null;
  if (!Model) return res.status(400).json({ error: "Choose a valid recognition item." });
  const item = await Model.findById(req.params.id);
  if (!item) return res.status(404).json({ error: "Recognition item not found." });
  if (req.params.kind === "donation" && item.status === "approved" && action === "approve") {
    await createDonationRecognition(item, req.user.id);
    return res.json({ id: item.id, status: item.status });
  }
  if (item.status !== "pending") return res.status(409).json({ error: "This item has already been reviewed." });
  if (req.params.kind === "reward" && action === "issue" && !prize) {
    return res.status(400).json({ error: "Enter the sponsored prize before issuing it." });
  }
  item.status = action === "approve" || action === "issue" ? (req.params.kind === "reward" && action === "issue" ? "issued" : "approved") : "rejected";
  item.reviewNote = reviewNote;
  item.reviewedBy = req.user.id;
  item.reviewedAt = new Date();
  if (req.params.kind === "certificate" && action !== "reject") {
    item.issuedBy = req.user.id;
    item.issuedAt = new Date();
  }
  if (req.params.kind === "reward" && prize) item.prize = prize;
  await item.save();

  if (req.params.kind === "donation" && item.status === "approved") {
    await createDonationRecognition(item, req.user.id);
  } else if (req.params.kind === "donation" && item.status === "rejected") {
    await DonorCertificate.updateOne(
      { donationHistory: item.id, status: "pending" },
      { $set: { status: "rejected", reviewedBy: req.user.id, issuedAt: new Date(), reviewNote } }
    );
  }
  res.json({ id: item.id, status: item.status });
});

router.post("/admin/rewards", authenticate, requireRole("superAdmin"), async (req, res) => {
  const parsed = z.object({
    donorId: z.string().regex(/^[a-f\d]{24}$/i),
    milestone: z.number().int().refine((value) => Object.hasOwn(milestones, value)),
    prize: z.string().trim().min(2).max(120),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a donor, a supported milestone, and a prize." });
  const donor = await User.findOne({ _id: parsed.data.donorId, role: "donor" }).select("_id");
  if (!donor) return res.status(404).json({ error: "Donor account not found." });
  const count = await DonationRecord.countDocuments({ donor: donor.id, status: "approved" });
  if (count < parsed.data.milestone) return res.status(409).json({ error: "This donor has not reached that approved donation milestone." });
  let reward = await DonorReward.findOne({ donor: donor.id, milestone: parsed.data.milestone });
  if (reward?.status !== "pending" && reward) return res.status(409).json({ error: "This milestone prize has already been reviewed." });
  if (reward) {
    reward.prize = parsed.data.prize;
    await reward.save();
  } else {
    reward = await DonorReward.create({
      donor: donor.id,
      milestone: parsed.data.milestone,
      title: milestones[parsed.data.milestone].title,
      prize: parsed.data.prize,
      status: "pending",
    });
  }
  res.status(201).json({ reward: { id: reward.id, status: reward.status, prize: reward.prize } });
});

router.get("/admin/anniversaries", authenticate, requireRole("superAdmin"), async (req, res) => {
  const now = new Date();
  const until = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const donations = await DonationRecord.find({ status: { $ne: "rejected" }, donatedAt: { $lt: until } })
    .populate("donor", "name email")
    .sort({ donatedAt: -1 })
    .limit(5000)
    .lean();
  const nextDates = [];
  for (const donation of donations) {
    if (!donation.donor) continue;
    const next = getNextDonationAnniversary([donation], now);
    if (next && next <= until) nextDates.push({
      donorId: donation.donor._id,
      donorName: donation.donor.name,
      email: donation.donor.email,
      donatedAt: donation.donatedAt,
      nextAnniversary: next,
    });
  }
  const history = await AnniversaryNotification.find({})
    .populate("donor", "name")
    .sort({ scheduledAt: -1 })
    .limit(100)
    .lean();
  res.json({
    upcoming: nextDates.sort((a, b) => a.nextAnniversary - b.nextAnniversary).slice(0, 100),
    notifications: history.filter(({ donor }) => donor).map(({ _id, donor, anniversaryYear, scheduledAt, status, channels, attempts }) => ({
      id: _id, donorName: donor.name, anniversaryYear, scheduledAt, status, channels, attempts,
    })),
  });
});

function isImageSignature(buffer, mimeType) {
  if (mimeType === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === "image/png") return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return mimeType === "image/webp" && buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
}

async function createDonationRecognition(donation, reviewerId) {
  const certificate = await DonorCertificate.findOneAndUpdate(
    { donationHistory: donation.id },
    { $setOnInsert: {
      donationHistory: donation.id,
      donor: donation.donor,
      certificateId: `LL-${randomBytes(8).toString("hex").toUpperCase()}`,
      status: "pending",
    } },
    { upsert: true, new: true, runValidators: true }
  );
  await DonorCertificate.updateOne(
    { _id: certificate.id, status: "pending" },
    { $set: { issuedBy: reviewerId } }
  );
  const count = await DonationRecord.countDocuments({ donor: donation.donor, status: "approved" });
  for (const [milestoneValue, details] of Object.entries(milestones)) {
    const milestone = Number(milestoneValue);
    if (count < milestone) continue;
    await DonorAchievement.updateOne(
      { donor: donation.donor, milestone },
      { $setOnInsert: { donor: donation.donor, milestone, title: details.title, status: "pending" } },
      { upsert: true }
    );
    await DonorReward.updateOne(
      { donor: donation.donor, milestone },
      { $setOnInsert: { donor: donation.donor, milestone, title: details.title, prize: details.prize, status: "pending" } },
      { upsert: true }
    );
  }
}

export default router;
