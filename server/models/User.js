import mongoose from "mongoose";

const locationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["Point"], required: true },
    coordinates: { type: [Number], required: true, select: false },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ["donor", "patient", "hospital", "superAdmin"], required: true },
    phone: { type: String, trim: true, maxlength: 30, select: false },
    age: { type: Number, min: 1, max: 120, required: function () { return this.role === "donor"; } },
    organizationType: { type: String, enum: ["hospital", "blood-bank"] },
    bloodGroup: { type: String, enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] },
    city: { type: String, trim: true, maxlength: 80 },
    area: { type: String, trim: true, maxlength: 80 },
    lastDonationAt: Date,
    isAvailable: { type: Boolean, default: true },
    isVerified: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    checkupPartner: { type: Boolean, default: false },
    publicContactPhone: { type: Boolean, default: false },
    mapConsent: { type: Boolean, default: false },
    // Never returned by public endpoints. Public map points are deliberately fuzzed.
    location: { type: locationSchema, default: undefined },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, bloodGroup: 1, city: 1, area: 1, isAvailable: 1 });
userSchema.index({ role: 1, isVerified: 1, isActive: 1 });
userSchema.index({ location: "2dsphere" });

export default mongoose.model("User", userSchema);
