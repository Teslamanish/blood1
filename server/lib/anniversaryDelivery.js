import AnniversaryNotification from "../models/AnniversaryNotification.js";
import DonationRecord from "../models/DonationRecord.js";
import DonationResponse from "../models/DonationResponse.js";
import NotificationPreference from "../models/NotificationPreference.js";
import { getAnniversaryDate, getAnniversaryMessage } from "./anniversaries.js";
import { sendAnniversaryEmail } from "./email.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function syncDonationHistory() {
  let afterId;
  while (true) {
    const filter = { status: "donated", donatedAt: { $exists: true } };
    if (afterId) filter._id = { $gt: afterId };
    const donations = await DonationResponse.find(filter)
      .select("_id donor donatedAt")
      .sort({ _id: 1 })
      .limit(500)
      .lean();
    if (!donations.length) return;
    try {
      await DonationRecord.bulkWrite(donations.map((donation) => ({
        updateOne: {
          filter: { donation: donation._id },
          update: { $setOnInsert: {
            donation: donation._id,
            donor: donation.donor,
            donatedAt: donation.donatedAt,
            status: "pending",
          } },
          upsert: true,
        },
      })), { ordered: false });
    } catch (error) {
      const duplicateOnly = error.code === 11000 ||
        (error.writeErrors?.length > 0 && error.writeErrors.every(({ code }) => code === 11000));
      if (!duplicateOnly) throw error;
    }
    afterId = donations[donations.length - 1]._id;
    if (donations.length < 500) return;
  }
}

export async function processDonationAnniversaries(now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const anniversaryReached = [
    { $lt: [{ $month: "$donatedAt" }, month] },
    { $and: [
      { $eq: [{ $month: "$donatedAt" }, month] },
      { $lte: [{ $dayOfMonth: "$donatedAt" }, day] },
    ] },
  ];
  if (month === 2 && day === 28 && !isLeapYear(now.getUTCFullYear())) {
    anniversaryReached.push({ $and: [
      { $eq: [{ $month: "$donatedAt" }, 2] },
      { $eq: [{ $dayOfMonth: "$donatedAt" }, 29] },
    ] });
  }
  const donationCursor = DonationRecord.find({
    status: { $ne: "rejected" },
    donatedAt: { $lt: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) },
    $expr: { $or: anniversaryReached },
  })
    .sort({ _id: 1 })
    .populate("donor", "name email +phone")
    .lean()
    .cursor();

  for await (const donation of donationCursor) {
    if (!donation.donor) continue;
    const preference = await NotificationPreference.findOne({ donor: donation.donor._id }).lean();
    if (preference?.anniversaryEnabled === false) continue;
    const anniversaryDate = getAnniversaryDate(donation.donatedAt, now.getUTCFullYear());
    if (!anniversaryDate || anniversaryDate.getTime() > today || anniversaryDate <= new Date(donation.donatedAt)) continue;

    try {
      await AnniversaryNotification.updateOne(
        { donationHistory: donation._id, anniversaryYear: now.getUTCFullYear() },
        { $setOnInsert: {
          donor: donation.donor._id,
          donationHistory: donation._id,
          anniversaryYear: now.getUTCFullYear(),
          scheduledAt: anniversaryDate,
          message: getAnniversaryMessage(donation.donor.name),
          status: "pending",
        } },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }

  const notifications = await AnniversaryNotification.find({
    scheduledAt: { $lte: new Date(today + DAY_MS) },
    $or: [
      { status: { $in: ["pending", "partial", "failed"] } },
      { status: "processing", lockedAt: { $lt: new Date(now.getTime() - 10 * 60 * 1000) } },
    ],
  })
    .sort({ scheduledAt: 1 })
    .limit(200)
    .populate("donor", "name email +phone")
    .populate("donationHistory", "donatedAt")
    .lean();

  for (const notification of notifications) {
    if (!notification.donor || !notification.donationHistory) continue;
    const claimed = await AnniversaryNotification.findOneAndUpdate(
      {
        _id: notification._id,
        $or: [
          { status: { $in: ["pending", "partial", "failed"] } },
          { status: "processing", lockedAt: { $lt: new Date(now.getTime() - 10 * 60 * 1000) } },
        ],
      },
      { $set: { status: "processing", lockedAt: now }, $inc: { attempts: 1 } },
      { new: true }
    );
    if (!claimed) continue;

    const preference = await NotificationPreference.findOne({ donor: notification.donor._id }).lean();
    const channels = { ...claimed.channels };
    const message = getAnniversaryMessage(notification.donor.name);
    await deliverInApp(channels, preference);
    await deliverEmail(channels, preference, notification.donor, message);
    await deliverWhatsApp(channels, preference, notification.donor, message);

    const channelStates = Object.values(channels).map((channel) => channel.status);
    const hasFailure = channelStates.includes("failed");
    const hasSuccess = channelStates.includes("sent");
    const status = hasFailure ? (hasSuccess ? "partial" : "failed") : hasSuccess ? "sent" : "skipped";
    await AnniversaryNotification.updateOne(
      { _id: claimed._id },
      { $set: { channels, status }, $unset: { lockedAt: 1 } }
    );
  }
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

async function deliverInApp(channels, preference) {
  if (channels.inApp.status === "sent") return;
  channels.inApp = preference?.anniversaryEnabled === false || preference?.inApp === false
    ? { status: "skipped" }
    : { status: "sent", sentAt: new Date() };
}

async function deliverEmail(channels, preference, donor, message) {
  if (channels.email.status === "sent") return;
  if (preference?.anniversaryEnabled === false || preference?.email === false || !donor.email) {
    channels.email = { status: "skipped" };
    return;
  }
  try {
    const sent = await sendAnniversaryEmail(donor.email, donor.name, message);
    channels.email = sent ? { status: "sent", sentAt: new Date() } : { status: "skipped" };
  } catch (error) {
    console.error("Anniversary email delivery failed:", error.message);
    channels.email = { status: "failed", error: "Email delivery failed." };
  }
}

async function deliverWhatsApp(channels, preference, donor, message) {
  if (channels.whatsapp.status === "sent") return;
  const { WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN, WHATSAPP_ANNIVERSARY_TEMPLATE } = process.env;
  const apiVersion = process.env.WHATSAPP_API_VERSION || "v21.0";
  const phone = donor.phone?.replace(/\D/g, "");
  if (preference?.anniversaryEnabled === false || preference?.whatsapp !== true ||
      !WHATSAPP_PHONE_NUMBER_ID || !WHATSAPP_ACCESS_TOKEN || !WHATSAPP_ANNIVERSARY_TEMPLATE || !phone) {
    channels.whatsapp = { status: "skipped" };
    return;
  }

  try {
    const response = await fetch(`https://graph.facebook.com/${apiVersion}/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: phone,
        type: "template",
        template: {
          name: WHATSAPP_ANNIVERSARY_TEMPLATE,
          language: { code: process.env.WHATSAPP_ANNIVERSARY_LANGUAGE || "en" },
          components: [{ type: "body", parameters: [{ type: "text", text: donor.name }, { type: "text", text: message }] }],
        },
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      channels.whatsapp = { status: "failed", error: `WhatsApp API returned ${response.status}.` };
      return;
    }
    channels.whatsapp = { status: "sent", sentAt: new Date() };
  } catch (error) {
    console.error("Anniversary WhatsApp delivery failed:", error.message);
    channels.whatsapp = { status: "failed", error: "WhatsApp delivery failed." };
  }
}
