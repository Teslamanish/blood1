import { randomBytes } from "node:crypto";
import { z } from "zod";
import BloodRequest from "../models/BloodRequest.js";
import DonationResponse from "../models/DonationResponse.js";
import DonationRecord from "../models/DonationRecord.js";
import DonorCertificate from "../models/DonorCertificate.js";
import MedicalCheckupVoucher from "../models/MedicalCheckupVoucher.js";
import User from "../models/User.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { getDonorBenefitSummary } from "../lib/donorBenefits.js";
import { namesSameFacility } from "../lib/facilityNames.js";
import { createAsyncRouter } from "../lib/asyncRouter.js";

const router = createAsyncRouter();

router.get("/mine", authenticate, requireRole("donor"), async (req, res) => {
  const year = new Date().getUTCFullYear();
  const donations = await DonationResponse.find({ donor: req.user.id, status: "donated" })
    .sort({ donatedAt: -1 })
    .populate("request", "hospital city")
    .populate("confirmedBy", "name")
    .lean();
  const annualDonations = donations.filter((donation) => new Date(donation.donatedAt).getUTCFullYear() === year);
  if (annualDonations.length) await ensureAnnualVouchers(req.user.id, year);
  const vouchers = await MedicalCheckupVoucher.find({ donor: req.user.id, year })
    .sort({ number: 1 })
    .select("+code")
    .populate("redeemedBy", "name")
    .lean();
  const partners = await User.find({ role: "hospital", isVerified: true, isActive: true, checkupPartner: true })
    .select("name city area organizationType")
    .sort({ city: 1, name: 1 })
    .lean();
  const verifiedDonations = donations.filter((donation) => donation.request && donation.confirmedBy);
  const summary = getDonorBenefitSummary(verifiedDonations, year);
  res.json({
    year,
    ...summary,
    donations: verifiedDonations.map((donation) => ({
      id: donation._id,
      donatedAt: donation.donatedAt,
      hospitalName: donation.confirmedBy.name,
      certificateNumber: donation._id.toString().toUpperCase(),
    })),
    checkups: {
      entitled: summary.annualCheckups,
      redeemed: vouchers.filter((voucher) => voucher.redeemedAt).length,
      vouchers: vouchers.map((voucher) => ({
        number: voucher.number,
        code: voucher.code,
        redeemedAt: voucher.redeemedAt || null,
        partnerName: voucher.redeemedBy?.name,
      })),
    },
    partners: partners.map(({ _id, name, city, area, organizationType }) => ({
      id: _id, name, city, area, organizationType,
    })),
  });
});

router.get("/hospital/pending", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before confirming donations." });
  const donations = await DonationResponse.find({ status: { $ne: "donated" } })
    .sort({ createdAt: 1 })
    .limit(500)
    .populate("request", "patientName bloodGroup hospital city area status")
    .populate("donor", "name bloodGroup city")
    .lean();
  const pending = donations.filter(({ request, donor }) =>
    request && donor &&
    !["Cancelled"].includes(request.status) &&
    request.city?.toLowerCase() === req.user.city?.toLowerCase() &&
    namesSameFacility(request.hospital, req.user.name)
  );
  res.json({
    donations: pending.map((donation) => ({
      id: donation._id,
      donorName: donation.donor.name,
      donorBloodGroup: donation.donor.bloodGroup,
      patientName: donation.request.patientName,
      bloodGroup: donation.request.bloodGroup,
      hospital: donation.request.hospital,
      city: donation.request.city,
      area: donation.request.area,
      offeredAt: donation.createdAt,
    })),
  });
});

router.patch("/:id/verify", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified) return res.status(403).json({ error: "Your facility must be verified before confirming donations." });
  const donation = await DonationResponse.findById(req.params.id)
    .populate("request", "hospital city status")
    .populate("donor", "name");
  if (!donation || !donation.request || !donation.donor) {
    return res.status(404).json({ error: "Donation offer not found." });
  }
  if (donation.request.city?.toLowerCase() !== req.user.city?.toLowerCase() ||
      !namesSameFacility(donation.request.hospital, req.user.name)) {
    return res.status(403).json({ error: "Only the verified facility named on the request can confirm this donation." });
  }
  if (donation.status === "donated") {
    await ensureDonationHistory(donation);
    return res.status(409).json({ error: "This donation has already been confirmed." });
  }
  if (donation.request.status === "Cancelled") return res.status(409).json({ error: "A cancelled request cannot have a donation confirmed." });

  const donatedAt = new Date();
  const confirmedDonation = await DonationResponse.findOneAndUpdate(
    { _id: donation.id, status: { $ne: "donated" } },
    { $set: { status: "donated", confirmedBy: req.user.id, donatedAt } },
    { new: true, runValidators: true }
  );
  if (!confirmedDonation) return res.status(409).json({ error: "This donation has already been confirmed." });
  await ensureDonationHistory(confirmedDonation);
  if (donatedAt.getUTCFullYear() === new Date().getUTCFullYear()) {
    await ensureAnnualVouchers(donation.donor._id, donatedAt.getUTCFullYear());
  }
  res.json({
    donation: {
      id: confirmedDonation.id,
      donorName: donation.donor.name,
      donatedAt: confirmedDonation.donatedAt,
      certificateNumber: confirmedDonation.id.toUpperCase(),
      pointsAwarded: 100,
    },
  });
});

router.get("/certificates/:id", async (req, res) => {
  const donation = await DonationResponse.findOne({ _id: req.params.id, status: "donated" })
    .populate("donor", "name")
    .populate("confirmedBy", "name")
    .lean();
  if (!donation || !donation.donor || !donation.confirmedBy) {
    return res.status(404).json({ error: "Verified donation certificate not found." });
  }
  const history = await DonationRecord.findOne({ donation: donation._id, status: "approved" }).select("_id");
  const certificate = history && await DonorCertificate.findOne({
    donationHistory: history._id,
    status: "approved",
  }).select("certificateId");
  if (!certificate) return res.status(404).json({ error: "This certificate has not been approved for public verification." });
  res.json({
    certificate: {
      number: certificate.certificateId,
      donorName: donation.donor.name,
      donatedAt: donation.donatedAt,
      hospitalName: donation.confirmedBy.name,
      verified: true,
    },
  });
});

router.get("/checkup-partners", async (_req, res) => {
  const partners = await User.find({ role: "hospital", isVerified: true, isActive: true, checkupPartner: true })
    .select("name city area organizationType")
    .sort({ city: 1, name: 1 })
    .lean();
  res.json({
    partners: partners.map(({ _id, name, city, area, organizationType }) => ({
      id: _id, name, city, area, organizationType,
    })),
  });
});

router.post("/checkups/redeem", authenticate, requireRole("hospital"), async (req, res) => {
  if (!req.user.isVerified || !req.user.checkupPartner) {
    return res.status(403).json({ error: "Only verified checkup partner facilities can redeem donor benefits." });
  }
  const parsed = z.object({ code: z.string().trim().regex(/^[A-F0-9]{16}$/i) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid donor checkup voucher code." });
  const voucher = await MedicalCheckupVoucher.findOne({ code: parsed.data.code.toUpperCase(), year: new Date().getUTCFullYear() })
    .select("+code")
    .populate("donor", "name city");
  if (!voucher || !voucher.donor) return res.status(404).json({ error: "Checkup voucher not found or expired." });
  if (voucher.donor.city?.toLowerCase() !== req.user.city?.toLowerCase()) {
    return res.status(403).json({ error: "This donor voucher is valid only at a partner facility in the donor's city." });
  }
  if (voucher.redeemedAt) return res.status(409).json({ error: "This checkup voucher has already been redeemed." });
  const redeemedAt = new Date();
  const redeemedVoucher = await MedicalCheckupVoucher.findOneAndUpdate(
    { _id: voucher.id, redeemedAt: { $exists: false } },
    { $set: { redeemedBy: req.user.id, redeemedAt } },
    { new: true, runValidators: true }
  );
  if (!redeemedVoucher) return res.status(409).json({ error: "This checkup voucher has already been redeemed." });
  res.json({
    redeemed: true,
    donorName: voucher.donor.name,
    checkupNumber: voucher.number,
    redeemedAt: redeemedVoucher.redeemedAt,
  });
});

async function ensureAnnualVouchers(donorId, year) {
  for (const number of [1, 2, 3]) {
    try {
      await MedicalCheckupVoucher.findOneAndUpdate(
        { donor: donorId, year, number },
        { $setOnInsert: { donor: donorId, year, number, code: randomBytes(8).toString("hex").toUpperCase() } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      const existing = await MedicalCheckupVoucher.exists({ donor: donorId, year, number });
      if (!existing) throw error;
    }
  }
}

async function ensureDonationHistory(donation) {
  try {
    await DonationRecord.updateOne(
      { donation: donation._id },
      { $setOnInsert: { donation: donation._id, donor: donation.donor, donatedAt: donation.donatedAt, status: "pending" } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

export default router;
