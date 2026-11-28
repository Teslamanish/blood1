import mongoose from "mongoose";

const bloodInventorySchema = new mongoose.Schema(
  {
    hospital: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    bloodGroup: { type: String, enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"], required: true },
    units: { type: Number, min: 0, max: 100000, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

bloodInventorySchema.index({ hospital: 1, bloodGroup: 1, expiresAt: 1 }, { unique: true });
bloodInventorySchema.index({ expiresAt: 1, bloodGroup: 1, units: 1 });

export default mongoose.model("BloodInventory", bloodInventorySchema);
