const facilityTypeWords = /\b(?:hospital|blood\s*bank|clinic|medical\s+cent(?:er|re))\b/gi;

export function namesSameFacility(requestName, facilityName) {
  const normalize = (name) => name
    .toLowerCase()
    .replace(facilityTypeWords, "")
    .replace(/[^a-z0-9]/g, "");
  const request = normalize(requestName || "");
  const facility = normalize(facilityName || "");
  return Boolean(request && facility && request === facility);
}
