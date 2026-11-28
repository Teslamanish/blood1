const activeStatuses = new Set(["Pending", "In Progress"]);
const terminalStatuses = new Set(["Fulfilled", "Cancelled"]);

export function isOpenRequest(request, now = new Date()) {
  const neededBy = new Date(request?.neededBy).getTime();
  return request?.verificationStatus !== "removed" &&
    activeStatuses.has(request?.status) &&
    Number.isFinite(neededBy) &&
    neededBy > new Date(now).getTime();
}

export function getPublicRequestFilter(now = new Date(), status) {
  return {
    verificationStatus: { $ne: "removed" },
    status: ["Pending", "In Progress"].includes(status)
      ? status
      : { $in: ["Pending", "In Progress"] },
    neededBy: { $gt: new Date(now) },
  };
}

export function getVerifiedEmergencyRequestFilter(id, now = new Date()) {
  return {
    _id: id,
    verificationStatus: "verified",
    status: { $in: ["Pending", "In Progress"] },
    neededBy: { $gt: new Date(now) },
  };
}

export function canTransitionRequestStatus(currentStatus, nextStatus) {
  if (currentStatus === nextStatus) return true;
  if (terminalStatuses.has(currentStatus)) return false;
  if (currentStatus === "Pending") return ["In Progress", "Fulfilled", "Cancelled"].includes(nextStatus);
  if (currentStatus === "In Progress") return ["Fulfilled", "Cancelled"].includes(nextStatus);
  return false;
}
