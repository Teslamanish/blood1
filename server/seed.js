import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "./models/User.js";
import BloodRequest from "./models/BloodRequest.js";
import BloodInventory from "./models/BloodInventory.js";

const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/lifelink";
await mongoose.connect(uri);
const passwordHash = await bcrypt.hash("LifeLineDemo2026!", 12);
const demoUsers = [
  { name: "Aarav Sharma", email: "aarav.donor@example.com", role: "donor", age: 29, bloodGroup: "O-", city: "Pune", area: "Kothrud", phone: "+91 90000 10001", isAvailable: true, isVerified: true },
  { name: "Mira Patel", email: "mira.donor@example.com", role: "donor", age: 31, bloodGroup: "A+", city: "Pune", area: "Baner", phone: "+91 90000 10002", isAvailable: true, isVerified: true },
  { name: "Kabir Rao", email: "kabir.donor@example.com", role: "donor", age: 27, bloodGroup: "B+", city: "Pune", area: "Aundh", phone: "+91 90000 10003", isAvailable: true, isVerified: true },
  { name: "Nisha Desai", email: "nisha.requester@example.com", role: "patient", isVerified: true },
  { name: "Sahyadri Hospital Blood Bank", email: "bloodbank@example.com", role: "hospital", organizationType: "blood-bank", city: "Pune", area: "Deccan", phone: "+91 90000 20001", isVerified: true },
  { name: "LifeLine Super Admin", email: "moderator@example.com", role: "superAdmin", isVerified: true },
];
for (const user of demoUsers) {
  await User.updateOne(
    { email: user.email },
    { $setOnInsert: user, $set: { passwordHash } },
    { upsert: true }
  );
}
const requester = await User.findOne({ email: "nisha.requester@example.com" });
const bloodBank = await User.findOne({ email: "bloodbank@example.com" });
await BloodRequest.updateOne(
  { requester: requester._id, patientName: "Riya S." },
  { $setOnInsert: { requester: requester._id, patientName: "Riya S.", bloodGroup: "O-", units: 2, hospital: "Sahyadri Hospital", city: "Pune", area: "Deccan", neededBy: new Date(Date.now() + 36 * 60 * 60 * 1000), urgency: "Critical", notes: "Please contact the hospital blood bank for coordination." } },
  { upsert: true }
);
for (const [index, bloodGroup] of ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].entries()) {
  const expiresAt = new Date();
  expiresAt.setUTCHours(23, 59, 59, 999);
  expiresAt.setUTCDate(expiresAt.getUTCDate() + 30 + index);
  await BloodInventory.updateOne(
    { hospital: bloodBank._id, bloodGroup, expiresAt },
    { $setOnInsert: { hospital: bloodBank._id, bloodGroup, units: index + 2, expiresAt } },
    { upsert: true }
  );
}
console.log("Demo data ready. Demo account password: LifeLineDemo2026!");
await mongoose.disconnect();
