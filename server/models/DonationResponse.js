import mongoose from "mongoose";

const donationResponseSchema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: "BloodRequest", required: true },
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["offered", "donated"], default: "offered", index: true },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    donatedAt: Date,
  },
  { timestamps: true }
);

donationResponseSchema.index({ request: 1, donor: 1 }, { unique: true });
export default mongoose.model("DonationResponse", donationResponseSchema);
