import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    request: { type: mongoose.Schema.Types.ObjectId, ref: "BloodRequest", required: true },
    message: { type: String, required: true, maxlength: 300 },
    readAt: Date,
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, request: 1 }, { unique: true });
export default mongoose.model("Notification", notificationSchema);
