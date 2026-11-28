import mongoose from "mongoose";

const medicalCheckupVoucherSchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    year: { type: Number, required: true },
    number: { type: Number, min: 1, max: 3, required: true },
    code: { type: String, required: true, unique: true, select: false },
    redeemedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    redeemedAt: Date,
  },
  { timestamps: true }
);

medicalCheckupVoucherSchema.index({ donor: 1, year: 1, number: 1 }, { unique: true });
export default mongoose.model("MedicalCheckupVoucher", medicalCheckupVoucherSchema);
