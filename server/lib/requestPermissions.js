export function canHospitalPostEmergencyRequest(user) {
  return user?.role === "hospital" && user.isVerified === true;
}
