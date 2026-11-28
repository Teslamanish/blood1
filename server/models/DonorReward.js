import mongoose from "mongoose";

const donorRewardSchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    milestone: { type: Number, enum: [1, 3, 5, 10], required: true },
    title: { type: String, required: true, maxlength: 80 },
    prize: { type: String, required: true, maxlength: 120 },
    status: { type: String, enum: ["pending", "approved", "rejected", "issued"], default: "pending", index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNote: { type: String, maxlength: 300 },
  },
  { timestamps: true, collection: "donor_rewards" }
);

donorRewardSchema.index({ donor: 1, milestone: 1 }, { unique: true });
export default mongoose.model("DonorReward", donorRewardSchema);
