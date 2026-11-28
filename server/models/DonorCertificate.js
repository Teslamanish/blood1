import mongoose from "mongoose";

const donorCertificateSchema = new mongoose.Schema(
  {
    donationHistory: { type: mongoose.Schema.Types.ObjectId, ref: "DonationHistory", required: true, unique: true },
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    certificateId: { type: String, required: true, unique: true },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    issuedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNote: { type: String, maxlength: 300 },
  },
  { timestamps: true, collection: "donor_certificates" }
);

export default mongoose.model("DonorCertificate", donorCertificateSchema);
