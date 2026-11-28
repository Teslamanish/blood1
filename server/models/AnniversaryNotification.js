import mongoose from "mongoose";

const channelSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["pending", "sent", "skipped", "failed"], default: "pending" },
    sentAt: Date,
    error: { type: String, maxlength: 300 },
  },
  { _id: false }
);

const anniversaryNotificationSchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    donationHistory: { type: mongoose.Schema.Types.ObjectId, ref: "DonationHistory", required: true },
    anniversaryYear: { type: Number, required: true },
    scheduledAt: { type: Date, required: true },
    message: { type: String, maxlength: 1000 },
    status: { type: String, enum: ["pending", "processing", "sent", "partial", "failed", "skipped"], default: "pending", index: true },
    channels: {
      inApp: { type: channelSchema, default: () => ({}) },
      email: { type: channelSchema, default: () => ({}) },
      whatsapp: { type: channelSchema, default: () => ({}) },
    },
    attempts: { type: Number, default: 0 },
    lockedAt: Date,
  },
  { timestamps: true, collection: "anniversary_notifications" }
);

anniversaryNotificationSchema.index({ donationHistory: 1, anniversaryYear: 1 }, { unique: true });
anniversaryNotificationSchema.index({ scheduledAt: 1, status: 1 });
export default mongoose.model("AnniversaryNotification", anniversaryNotificationSchema);
