import mongoose from "mongoose";

const donorGallerySchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    photo: { type: Buffer, select: false },
    mimeType: { type: String, enum: ["image/jpeg", "image/png", "image/webp"] },
    publicConsent: { type: Boolean, default: false },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { timestamps: true, collection: "donor_gallery" }
);

donorGallerySchema.index({ publicConsent:  1, status: 1 });
export default mongoose.model("DonorGallery", donorGallerySchema);
