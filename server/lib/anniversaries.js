export function getAnniversaryDate(donatedAt, year) {
  const date = new Date(donatedAt);
  if (Number.isNaN(date.getTime())) return null;
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  if (month === 1 && day === 29 && !isLeapYear(year)) {
    return new Date(Date.UTC(year, 1, 28));
  }
  return new Date(Date.UTC(year, month, day));
}

export function getNextDonationAnniversary(donations, now = new Date()) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const upcoming = donations
    .map(({ donatedAt }) => {
      const currentYear = getAnniversaryDate(donatedAt, now.getUTCFullYear());
      if (!currentYear) return null;
      return currentYear.getTime() >= today
        ? currentYear
        : getAnniversaryDate(donatedAt, now.getUTCFullYear() + 1);
    })
    .filter(Boolean)
    .sort((a, b) => a - b);
  return upcoming[0] || null;
}

export function getAnniversaryMessage(name) {
  return `Dear ${name},\n\nToday marks the anniversary of your blood donation!\n\nThank you for your kindness and for being part of someone's life-saving journey. Your contribution matters, and we appreciate your generosity.\n\nYou are a real-life hero!\n\nHappy Blood Donation Anniversary! ❤️\n\n– Team LifeLine`;
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
