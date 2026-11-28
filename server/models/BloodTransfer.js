import mongoose from "mongoose";

const bloodTransferSchema = new mongoose.Schema(
  {
    inventory: { type: mongoose.Schema.Types.ObjectId, ref: "BloodInventory", required: true },
    sourceHospital: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    requestingHospital: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    bloodGroup: { type: String, enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"], required: true },
    units: { type: Number, min: 1, max: 100000, required: true },
    expiresAt: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 300 },
    status: { type: String, enum: ["Pending", "Approved", "Rejected", "Cancelled"], default: "Pending" },
  },
  { timestamps: true }
);

bloodTransferSchema.index({ sourceHospital: 1, status: 1, createdAt: -1 });
bloodTransferSchema.index({ requestingHospital: 1, status: 1, createdAt: -1 });
bloodTransferSchema.index(
  { inventory: 1, requestingHospital: 1 },
  { unique: true, partialFilterExpression: { status: "Pending" } }
);

export default mongoose.model("BloodTransfer", bloodTransferSchema);
