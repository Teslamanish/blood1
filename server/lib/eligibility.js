export const DONATION_INTERVAL_DAYS = 90;
export const RARE_BLOOD_GROUPS = ["AB-", "B-", "O-"];
const DAY_MS = 24 * 60 * 60 * 1000;
const DONATION_COMPATIBILITY = {
  "O-": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  "O+": ["O+", "A+", "B+", "AB+"],
  "A-": ["A-", "A+", "AB-", "AB+"],
  "A+": ["A+", "AB+"],
  "B-": ["B-", "B+", "AB-", "AB+"],
  "B+": ["B+", "AB+"],
  "AB-": ["AB-", "AB+"],
  "AB+": ["AB+"],
};

export function getEligibility(lastDonationAt, now = new Date()) {
  if (!lastDonationAt) return { eligible: true, nextEligibleDate: null };
  const lastDonation = new Date(lastDonationAt);
  if (Number.isNaN(lastDonation.getTime())) {
    return { eligible: false, nextEligibleDate: null };
  }
  const nextEligibleDate = new Date(lastDonation.getTime() + DONATION_INTERVAL_DAYS * DAY_MS);
  return { eligible: nextEligibleDate <= now, nextEligibleDate };
}

export function bloodGroupsMatch(donorGroup, requestedGroup) {
  return requestedGroup === "Any" || Boolean(DONATION_COMPATIBILITY[donorGroup]?.includes(requestedGroup));
}

export function compatibleDonorGroups(requestedGroup) {
  if (requestedGroup === "Any") return Object.keys(DONATION_COMPATIBILITY);
  return Object.entries(DONATION_COMPATIBILITY)
    .filter(([, recipients]) => recipients.includes(requestedGroup))
    .map(([donorGroup]) => donorGroup);
}

export function donorGroupsForSearch(requestedGroup, includeCompatible = true) {
  if (requestedGroup === "Any") return Object.keys(DONATION_COMPATIBILITY);
  return includeCompatible ? compatibleDonorGroups(requestedGroup) : [requestedGroup];
}
