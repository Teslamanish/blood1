export function getDonorBenefitSummary(donations, year = new Date().getUTCFullYear()) {
  const donationCount = donations.length;
  const annualDonationCount = donations.filter((donation) =>
    donation.donatedAt && new Date(donation.donatedAt).getUTCFullYear() === year
  ).length;
  return {
    donationCount,
    points: donationCount * 100,
    annualCheckups: annualDonationCount > 0 ? 3 : 0,
    milestones: [
      { count: 1, title: "Beginner Hero", prize: "Digital appreciation badge" },
      { count: 3, title: "Life Saver", prize: "Donor wellness kit" },
      { count: 5, title: "Super Hero", prize: "Community Hero award" },
      { count: 10, title: "Champion Donor", prize: "Lifetime recognition award" },
    ].map((milestone) => ({ ...milestone, unlocked: donationCount >= milestone.count })),
  };
}
