export function toPublicRequest(request) {
  return {
    id: request._id,
    bloodGroup: request.bloodGroup,
    units: request.units,
    hospital: request.hospital,
    city: request.city,
    area: request.area,
    neededBy: request.neededBy,
    urgency: request.urgency,
    status: request.status,
    verificationStatus: request.verificationStatus,
    createdAt: request.createdAt,
  };
}
