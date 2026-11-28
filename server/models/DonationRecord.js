import mongoose from "mongoose";

const donationRecordSchema = new mongoose.Schema(
  {
    donation: { type: mongoose.Schema.Types.ObjectId, ref: "DonationResponse", required: true },
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    donatedAt: { type: Date, required: true },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNote: { type: String, maxlength: 300 },
  },
  { timestamps: true, collection: "donation_history" }
);

donationRecordSchema.index({ donation: 1 }, { unique: true });
donationRecordSchema.index({ donor: 1, donatedAt: -1 });
export default mongoose.model("DonationHistory", donationRecordSchema);
