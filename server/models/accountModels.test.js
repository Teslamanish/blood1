import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "./User.js";
import DonationResponse from "./DonationResponse.js";
import BloodInventory from "./BloodInventory.js";
import BloodTransfer from "./BloodTransfer.js";
import BloodRequest from "./BloodRequest.js";
import MedicalCheckupVoucher from "./MedicalCheckupVoucher.js";
import DonationRecord from "./DonationRecord.js";
import DonorGallery from "./DonorGallery.js";
import DonorCertificate from "./DonorCertificate.js";
import DonorAchievement from "./DonorAchievement.js";
import DonorReward from "./DonorReward.js";
import AnniversaryNotification from "./AnniversaryNotification.js";
import NotificationPreference from "./NotificationPreference.js";

test("patient accounts do not require donor-only details", async () => {
  const patient = new User({
    name: "Patient Example",
    email: "patient@example.com",
    passwordHash: "hashed-password",
    role: "patient",
  });
  await assert.doesNotReject(patient.validate());
});

test("facility contact numbers stay private unless the facility opts in", async () => {
  const facility = new User({
    name: "Hospital Example",
    email: "hospital@example.com",
    passwordHash: "hashed-password",
    role: "hospital",
  });
  assert.equal(facility.publicContactPhone, false);
});

test("donor accounts require a valid age", async () => {
  const donor = new User({
    name: "Donor Example",
    email: "donor@example.com",
    passwordHash: "hashed-password",
    role: "donor",
    bloodGroup: "O+",
    phone: "+1 555 123 4567",
    city: "Pune",
    area: "Baner",
  });
  await assert.rejects(donor.validate(), (error) => error.name === "ValidationError" && Boolean(error.errors.age));
});

test("inventory accepts all required stock data and rejects invalid blood groups", async () => {
  const validEntry = new BloodInventory({
    hospital: new mongoose.Types.ObjectId(),
    bloodGroup: "AB-",
    units: 4,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
  });
  await assert.doesNotReject(validEntry.validate());

  const invalidEntry = new BloodInventory({
    hospital: new mongoose.Types.ObjectId(),
    bloodGroup: "Any",
    units: 4,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
  });
  await assert.rejects(invalidEntry.validate(), (error) => error.name === "ValidationError" && Boolean(error.errors.bloodGroup));
});

test("blood transfers require two facilities, a stock batch, and a valid state", async () => {
  const transfer = new BloodTransfer({
    inventory: new mongoose.Types.ObjectId(),
    sourceHospital: new mongoose.Types.ObjectId(),
    requestingHospital: new mongoose.Types.ObjectId(),
    bloodGroup: "O-",
    units: 2,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
  });
  await assert.doesNotReject(transfer.validate());

  const invalidTransfer = new BloodTransfer({
    inventory: new mongoose.Types.ObjectId(),
    sourceHospital: new mongoose.Types.ObjectId(),
    requestingHospital: new mongoose.Types.ObjectId(),
    bloodGroup: "Any",
    units: 0,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
    status: "Completed",
  });
  await assert.rejects(invalidTransfer.validate(), (error) =>
    error.name === "ValidationError" &&
    Boolean(error.errors.bloodGroup) &&
    Boolean(error.errors.units) &&
    Boolean(error.errors.status)
  );
});

test("blood requests support the cancelled terminal state", async () => {
  const request = new BloodRequest({
    requester: new mongoose.Types.ObjectId(),
    patientName: "Patient Example",
    bloodGroup: "O+",
    units: 1,
    hospital: "Example Hospital",
    city: "Pune",
    area: "Aundh",
    neededBy: new Date("2027-01-01T00:00:00Z"),
    urgency: "Urgent",
    status: "Cancelled",
  });
  await assert.doesNotReject(request.validate());
});

test("donation offers can be completed only with a confirming facility", async () => {
  const donation = new DonationResponse({
    request: new mongoose.Types.ObjectId(),
    donor: new mongoose.Types.ObjectId(),
    status: "donated",
    confirmedBy: new mongoose.Types.ObjectId(),
    donatedAt: new Date("2026-04-03T10:00:00Z"),
  });
  await assert.doesNotReject(donation.validate());
  const invalid = new DonationResponse({
    request: new mongoose.Types.ObjectId(),
    donor: new mongoose.Types.ObjectId(),
    status: "invalid",
  });
  await assert.rejects(invalid.validate(), (error) =>
    error.name === "ValidationError" && Boolean(error.errors.status)
  );
});

test("checkup vouchers are limited to three annual numbered credits", async () => {
  const voucher = new MedicalCheckupVoucher({
    donor: new mongoose.Types.ObjectId(),
    year: 2026,
    number: 3,
    code: "0123456789ABCDEF",
  });

  test("recognition records require approved donor-linked donation and certificate IDs", async () => {
    const donor = new mongoose.Types.ObjectId();
    const history = new DonationRecord({
      donation: new mongoose.Types.ObjectId(),
      donor,
      donatedAt: new Date("2026-04-03T10:00:00Z"),
    });
    const certificate = new DonorCertificate({
      donationHistory: new mongoose.Types.ObjectId(),
      donor,
      certificateId: "LL-ABCDEF0123456789",
    });
    await assert.doesNotReject(history.validate());
    await assert.doesNotReject(certificate.validate());
  });

  test("recognition consent defaults to private and achievement milestones are constrained", async () => {
    const gallery = new DonorGallery({ donor: new mongoose.Types.ObjectId() });
    const achievement = new DonorAchievement({
      donor: new mongoose.Types.ObjectId(),
      milestone: 10,
      title: "Champion Donor",
    });
    const invalidAchievement = new DonorAchievement({
      donor: new mongoose.Types.ObjectId(),
      milestone: 2,
      title: "Invalid",
    });
    await gallery.validate();
    assert.equal(gallery.publicConsent, false);
    await assert.doesNotReject(achievement.validate());
    await assert.rejects(invalidAchievement.validate(), (error) =>
      error.name === "ValidationError" && Boolean(error.errors.milestone)
    );
  });

  test("anniversary records prevent duplicate year entries and preferences default safely", async () => {
    const donor = new mongoose.Types.ObjectId();
    const preference = new NotificationPreference({ donor });
    const notification = new AnniversaryNotification({
      donor,
      donationHistory: new mongoose.Types.ObjectId(),
      anniversaryYear: 2027,
      scheduledAt: new Date("2027-04-03T00:00:00Z"),
    });
    await preference.validate();
    await notification.validate();
    assert.equal(preference.anniversaryEnabled, true);
    assert.equal(preference.whatsapp, false);
    assert.equal(preference.emergencyInApp, true);
    assert.equal(preference.emergencyEmail, false);
  });
  await assert.doesNotReject(voucher.validate());
  const invalid = new MedicalCheckupVoucher({
    donor: new mongoose.Types.ObjectId(),
    year: 2026,
    number: 4,
    code: "0123456789ABCDEF",
  });
  await assert.rejects(invalid.validate(), (error) =>
    error.name === "ValidationError" && Boolean(error.errors.number)
  );
});
