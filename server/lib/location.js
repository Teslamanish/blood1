export const EMERGENCY_BROADCAST_RADIUS_KM = 25;

export function isWithinEmergencyBroadcast({
  donorCoordinates,
  donorCity,
  requestLatitude,
  requestLongitude,
  donorArea,
  requestCity,
  requestArea,
}) {
  const sameCity = donorCity?.toLowerCase() === requestCity.toLowerCase();
  const sameArea = sameCity && (!requestArea || donorArea?.toLowerCase() === requestArea.toLowerCase());
  if (requestLatitude === undefined || requestLongitude === undefined) return sameArea;
  const [donorLongitude, donorLatitude] = donorCoordinates || [];
  if (donorLatitude === undefined || donorLongitude === undefined) return sameArea;
  return sameArea || distanceKm(requestLatitude, requestLongitude, donorLatitude, donorLongitude) <= EMERGENCY_BROADCAST_RADIUS_KM;
}

function distanceKm(latitude1, longitude1, latitude2, longitude2) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDelta = radians(latitude2 - latitude1);
  const longitudeDelta = radians(longitude2 - longitude1);
  const a = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(latitude1)) * Math.cos(radians(latitude2)) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
