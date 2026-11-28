import nodemailer from "nodemailer";

let transporter;
function getTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  transporter ||= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  return transporter;
}

export async function sendMatchEmail(to, request) {
  const transport = getTransporter();
  if (!transport) return false;
  await transport.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: `LifeLine: ${request.urgency} ${request.bloodGroup} blood request near you`,
    text: `A ${request.urgency.toLowerCase()} blood request may match your profile.\n\n${request.bloodGroup} • ${request.units} unit(s)\n${request.hospital}, ${request.area}, ${request.city}\nNeeded by: ${new Date(request.neededBy).toLocaleString()}\n\n    Sign in to LifeLine to view request details. Eligibility shown in LifeLine is preliminary only; blood-bank staff make final medical decisions.`,
  });
  return true;
}

export async function sendAnniversaryEmail(to, name, message) {
  const transport = getTransporter();
  if (!transport) return false;
  await transport.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to,
    subject: `LifeLine: Happy blood donation anniversary, ${name}!`,
    text: message,
  });
  return true;
}
