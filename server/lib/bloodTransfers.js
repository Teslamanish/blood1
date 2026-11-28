import mongoose from "mongoose";
import BloodInventory from "../models/BloodInventory.js";
import BloodTransfer from "../models/BloodTransfer.js";
import User from "../models/User.js";

export class BloodTransferError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function isTransactionUnsupportedError(error) {
  return error?.code === 20 ||
    error?.codeName === "IllegalOperation" ||
    /Transaction numbers are only allowed/i.test(error?.message || "");
}

export function assertCanReceiveTransfer(currentUnits, transferUnits) {
  if (currentUnits + transferUnits > 100000) {
    throw new BloodTransferError(409, "The transfer would exceed the receiving facility's stock limit for this batch.");
  }
}

export async function resolveBloodTransfer({ transferId, hospitalId, status }) {
  if (status !== "Approved") {
    const transfer = await BloodTransfer.findById(transferId);
    if (!transfer) throw new BloodTransferError(404, "Transfer request not found.");
    if (transfer.status !== "Pending") throw new BloodTransferError(409, "This transfer request has already been resolved.");

    const isSource = transfer.sourceHospital.toString() === hospitalId;
    const isRequester = transfer.requestingHospital.toString() === hospitalId;
    if (status === "Cancelled" ? !isRequester : !isSource) {
      throw new BloodTransferError(403, status === "Cancelled"
        ? "Only the requesting facility can cancel this transfer."
        : "Only the source facility can reject this transfer.");
    }

    const updated = await BloodTransfer.findOneAndUpdate(
      { _id: transferId, status: "Pending" },
      { $set: { status } },
      { new: true, runValidators: true }
    );
    if (!updated) throw new BloodTransferError(409, "This transfer request has already been resolved.");
    return updated;
  }

  const session = await mongoose.startSession();
  let approvedTransfer;
  try {
    await session.withTransaction(async () => {
      const transfer = await BloodTransfer.findById(transferId).session(session);
      if (!transfer) throw new BloodTransferError(404, "Transfer request not found.");
      if (transfer.status !== "Pending") throw new BloodTransferError(409, "This transfer request has already been resolved.");
      if (transfer.sourceHospital.toString() !== hospitalId) {
        throw new BloodTransferError(403, "Only the source facility can approve this transfer.");
      }

      const sourceFacility = await User.findOne({
        _id: transfer.sourceHospital,
        role: "hospital",
        isVerified: true,
        isActive: true,
      }).session(session);
      if (!sourceFacility) {
        throw new BloodTransferError(409, "The source facility is no longer verified and active.");
      }
      const requestingFacility = await User.findOne({
        _id: transfer.requestingHospital,
        role: "hospital",
        isVerified: true,
        isActive: true,
      }).session(session);
      if (!requestingFacility) {
        throw new BloodTransferError(409, "The requesting facility is no longer verified and active.");
      }

      const sourceUpdate = await BloodInventory.updateOne(
        {
          _id: transfer.inventory,
          hospital: transfer.sourceHospital,
          bloodGroup: transfer.bloodGroup,
          expiresAt: { $eq: transfer.expiresAt, $gt: new Date() },
          units: { $gte: transfer.units },
        },
        { $inc: { units: -transfer.units } },
        { session, runValidators: true }
      );
      if (sourceUpdate.matchedCount !== 1) {
        throw new BloodTransferError(409, "The requested units are no longer available in the source inventory.");
      }

      const receivingStock = await BloodInventory.findOne({
        hospital: transfer.requestingHospital,
        bloodGroup: transfer.bloodGroup,
        expiresAt: transfer.expiresAt,
      }).session(session);
      if (receivingStock) {
        assertCanReceiveTransfer(receivingStock.units, transfer.units);
        receivingStock.units += transfer.units;
        await receivingStock.save({ session });
      } else {
        await BloodInventory.create([{
          hospital: transfer.requestingHospital,
          bloodGroup: transfer.bloodGroup,
          expiresAt: transfer.expiresAt,
          units: transfer.units,
        }], { session });
      }

      const transferUpdate = await BloodTransfer.updateOne(
        { _id: transfer._id, status: "Pending" },
        { $set: { status: "Approved" } },
        { session, runValidators: true }
      );
      if (transferUpdate.matchedCount !== 1) {
        throw new BloodTransferError(409, "This transfer request has already been resolved.");
      }
      approvedTransfer = { id: transfer.id, status: "Approved" };
    });
  } catch (error) {
    if (error instanceof BloodTransferError) throw error;
    if (isTransactionUnsupportedError(error)) {
      throw new BloodTransferError(503, "Safe blood transfers require MongoDB transactions. Use MongoDB Atlas or configure the local MongoDB as a replica set.");
    }
    if (error?.code === 11000) {
      throw new BloodTransferError(409, "The receiving facility's stock changed concurrently. Please retry the approval.");
    }
    throw error;
  } finally {
    await session.endSession();
  }

  return approvedTransfer;
}
