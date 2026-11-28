import mongoose from "mongoose";

const accountReportSchema = new mongoose.Schema(
  {
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    target: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    status: { type: String, enum: ["pending", "resolved", "dismissed"], default: "pending", index: true },
  },
  { timestamps: true }
);

accountReportSchema.index({ reporter: 1, target: 1 }, { unique: true });
export default mongoose.model("AccountReport", accountReportSchema);
