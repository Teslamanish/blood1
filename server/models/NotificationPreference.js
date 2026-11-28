import mongoose from "mongoose";

const notificationPreferenceSchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    anniversaryEnabled: { type: Boolean, default: true },
    inApp: { type: Boolean, default: true },
    email: { type: Boolean, default: true },
    whatsapp: { type: Boolean, default: false },
    emergencyInApp: { type: Boolean, default: true },
    emergencyEmail: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "notification_preferences" }
);

export default mongoose.model("NotificationPreference", notificationPreferenceSchema);
