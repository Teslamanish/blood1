export function getEmergencyAlertChannels(preference) {
  return {
    inApp: preference?.emergencyInApp !== false,
    email: preference?.emergencyEmail === true,
  };
}
