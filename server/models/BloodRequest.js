import mongoose from "mongoose";

const bloodRequestSchema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    patientName: { type: String, required: true, trim: true, maxlength: 100 },
    bloodGroup: { type: String, enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Any"], required: true },
    units: { type: Number, min: 1, max: 20, required: true },
    hospital: { type: String, required: true, trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    area: { type: String, required: true, trim: true, maxlength: 80 },
    neededBy: { type: Date, required: true },
    urgency: { type: String, enum: ["Routine", "Urgent", "Critical"], default: "Urgent" },
    notes: { type: String, trim: true, maxlength: 500 },
    status: { type: String, enum: ["Pending", "In Progress", "Fulfilled", "Cancelled"], default: "Pending", index: true },
    verificationStatus: { type: String, enum: ["unreviewed", "verified", "removed"], default: "unreviewed", index: true },
    reports: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, reason: String, createdAt: { type: Date, default: Date.now } }],
    hospitalResponses: [{
      hospital: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      availableUnits: { type: Number, min: 0, max: 100000, required: true },
      message: { type: String, trim: true, maxlength: 300 },
      createdAt: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true }
);

bloodRequestSchema.index({ status: 1, city: 1, bloodGroup: 1, neededBy: 1 });
export default mongoose.model("BloodRequest", bloodRequestSchema);
