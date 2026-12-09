import net from "node:net";
import tls from "node:tls";

function getBaseUrl() {
  return process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
  }).format(date);
}

export function themedEmailShell({ eyebrow, title, intro, rows = [], bodyBlocks = [], buttonLabel, buttonUrl, footerNote }) {
  const titleDividerWidth = Math.max(120, Math.min(String(title || "").length * 9, 260));
  const renderedRows = rows
    .map(
      ([label, value], index) => {
        const rowBorder = index < rows.length - 1 ? "border-bottom:1px solid #EFE7D4;" : "";
        return `
        <tr>
          <td style="padding:9px 14px 9px 0;${rowBorder}color:#245C4F;vertical-align:top;width:36%;font-size:13px;line-height:1.5;font-weight:700;white-space:normal;word-break:normal;overflow-wrap:break-word;">
            ${escapeHtml(label)}
          </td>
          <td style="padding:9px 0;${rowBorder}text-align:left;font-weight:500;color:#063F32;vertical-align:top;width:64%;font-size:13px;line-height:1.5;white-space:normal;word-break:normal;overflow-wrap:break-word;">
            ${escapeHtml(value || "-")}
          </td>
        </tr>
      `;
      }
    )
    .join("");
  const renderedBodyBlocks = bodyBlocks
    .map((block) => `
      <div style="margin-top:14px;padding:0;line-height:1.65;color:#245C4F;font-size:14px;">
        ${block}
      </div>
    `)
    .join("");

  return `
    <div style="margin:0;padding:0;background:radial-gradient(circle at top left,rgba(201,162,39,.12),transparent 26%),radial-gradient(circle at top right,rgba(45,138,106,.12),transparent 24%),linear-gradient(180deg,#FAF7F0 0%,#F7F1E3 100%);font-family:Arial,sans-serif;color:#063F32;">
      <div style="max-width:640px;margin:0 auto;padding:16px 10px 20px;">
        <div style="background:linear-gradient(135deg,rgba(6,63,50,.98),rgba(13,92,72,.96));border:1px solid rgba(228,198,102,.45);border-radius:24px;overflow:hidden;box-shadow:0 24px 80px rgba(13,59,46,.18);">
          <div style="padding:20px 20px 16px;color:#FAF7F0;background:
            radial-gradient(circle at top right,rgba(228,198,102,.08),transparent 28%),
            radial-gradient(circle at bottom left,rgba(101,184,145,.12),transparent 30%),
            linear-gradient(135deg,rgba(6,63,50,.98),rgba(13,92,72,.96));">
            <p style="margin:0 0 10px;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#E4C766;font-weight:800;">${escapeHtml(eyebrow)}</p>
            <div style="height:1px;width:${titleDividerWidth}px;max-width:100%;background:linear-gradient(90deg,#E4C766,rgba(228,198,102,0));margin:0 0 14px;"></div>
            <h1 style="margin:0;font-size:24px;line-height:1.18;color:#FAF7F0;font-weight:700;">${escapeHtml(title)}</h1>
            <p style="margin:10px 0 0;max-width:560px;font-size:14px;line-height:1.6;color:#EAF6EF;">${escapeHtml(intro)}</p>
          </div>
          <div style="padding:16px 16px 18px;background:linear-gradient(180deg,rgba(255,255,255,.98) 0%,rgba(250,247,240,.98) 100%);">
            <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:separate;border-spacing:0;border:1px solid rgba(45,138,106,.16);border-radius:16px;overflow:hidden;background:linear-gradient(180deg,#ffffff 0%,#fffaf0 100%);box-shadow:0 14px 40px rgba(13,59,46,.08);">
              <tr>
                <td style="width:4px;background-color:#c79a3b;font-size:0;line-height:0;border-radius:0"></td>
                <td style="padding:8px 14px;vertical-align:top;">
                  <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:13px;">
                    ${renderedRows}
                  </table>
                </td>
              </tr>
            </table>
            ${renderedBodyBlocks}
            ${buttonLabel && buttonUrl ? `
              <div style="margin:20px 0 0;text-align:center;">
                <a href="${escapeHtml(buttonUrl)}" style="display:inline-flex;align-items:center;justify-content:center;gap:10px;background:linear-gradient(135deg,#0D5C48,#0A4A3A);color:#FAF7F0;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:700;font-size:14px;box-shadow:0 10px 30px rgba(13,92,72,.24);border:1px solid rgba(228,198,102,.35);">${escapeHtml(buttonLabel)}</a>
              </div>
            ` : ""}
            ${footerNote ? `<p style="margin:22px 0 0;font-size:12px;line-height:1.7;color:#245C4F;">${escapeHtml(footerNote)}</p>` : ""}
          </div>
          <div style="padding:18px 28px;background:linear-gradient(135deg,#0D5C48,#0B4E3D);color:#F7F1E3;border-top:1px solid rgba(228,198,102,.25);">
            <div style="display:block;text-align:center;font-size:12px;line-height:1.8;opacity:.95;">Ash-Shajrah Learning Hub LMS</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function buildFeeVoucherEmailHtml({
  studentName,
  voucherNo,
  monthlyFee,
  amount,
  currentPendingDue,
  dueDate,
  portalUrl,
}) {
  const safeStudentName = escapeHtml(studentName);
  const safeVoucherNo = escapeHtml(voucherNo);
  const safeMonthlyFee = escapeHtml(monthlyFee || amount);
  const safeAmount = escapeHtml(amount);
  const safeCurrentPendingDue = escapeHtml(currentPendingDue || amount);
  const safeDueDate = escapeHtml(formatDate(dueDate));
  const safePortalUrl = escapeHtml(portalUrl);

  return themedEmailShell({
    eyebrow: "LMS Voucher Ready",
    title: "Your fee voucher is available",
    intro: `Hello, ${studentName}. Your fee voucher has been created and is ready for review. Please use the secure portal link below to view the invoice and upload payment proof when you are ready.`,
    rows: [
      ["Student", safeStudentName],
      ["Voucher No", safeVoucherNo],
      ["Monthly Fee", safeMonthlyFee],
      ["Current Pending Due", safeCurrentPendingDue],
      ["Total Amount", safeAmount],
      ["Due Date", safeDueDate],
    ],
    buttonLabel: "Open Voucher",
    buttonUrl: safePortalUrl,
    footerNote: `If the button does not work, open this link in your browser: ${portalUrl}`,
  });
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLineEndings(value) {
  return String(value || "").replace(/\r?\n/g, "\r\n");
}

function encodeBase64(value) {
  return Buffer.from(String(value || ""), "utf8").toString("base64");
}

function readSmtpResponse(socket) {
  return new Promise((resolve, reject) => {
    let buffer = "";

    const onData = (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\r\n");
      const lastLine = lines[lines.length - 1];
      const completeLines = lines.slice(0, -1).filter(Boolean);
      const pendingLine = completeLines.at(-1) || lastLine || "";
      const match = pendingLine.match(/^(\d{3})([ -])/);

      if (!match) return;

      const code = Number(match[1]);
      const isFinal = match[2] === " ";
      if (!isFinal) return;

      socket.off("data", onData);
      socket.off("error", onError);
      resolve({ code, message: buffer.trim() });
    };

    const onError = (error) => {
      socket.off("data", onData);
      socket.off("error", onError);
      reject(error);
    };

    socket.on("data", onData);
    socket.on("error", onError);
  });
}

async function writeCommand(socket, command) {
  socket.write(`${command}\r\n`);
  return readSmtpResponse(socket);
}

function awaitSocketReady(socket, eventName) {
  return new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.once(eventName, resolve);
  });
}

async function sendViaSmtp({ to, subject, html, text }) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const fromAddress = process.env.SMTP_EMAIL || user;
  const fromName = process.env.SMTP_FROM_NAME || "LMS Platform";

  if (!host || !user || !pass || !fromAddress) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_EMAIL.");
  }

  const destination = String(to || "").trim();
  const sender = `"${fromName.replace(/"/g, '\\"')}" <${fromAddress}>`;
  const subjectLine = String(subject || "").replace(/\r?\n/g, " ").trim();
  const bodyText = text || stripHtml(html);
  const boundary = `boundary_${Date.now()}`;
  const message = [
    `From: ${sender}`,
    `To: ${destination}`,
    `Subject: ${subjectLine}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    bodyText,
    "",
    `--${boundary}`,
    "Content-Type: text/html; charset=utf-8",
    "",
    html,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const useTls = port === 465;
  let socket = useTls ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });

  await awaitSocketReady(socket, useTls ? "secureConnect" : "connect");

  let response = await readSmtpResponse(socket);
  if (response.code !== 220) {
    socket.end();
    throw new Error(`SMTP connection failed: ${response.message}`);
  }

  response = await writeCommand(socket, `EHLO ${host}`);
  if (response.code !== 250) {
    socket.end();
    throw new Error(`SMTP EHLO failed: ${response.message}`);
  }

  if (!useTls) {
    response = await writeCommand(socket, "STARTTLS");
    if (response.code !== 220) {
      socket.end();
      throw new Error(`SMTP STARTTLS failed: ${response.message}`);
    }

    socket = tls.connect({ socket, servername: host });
    await awaitSocketReady(socket, "secureConnect");

    response = await writeCommand(socket, `EHLO ${host}`);
    if (response.code !== 250) {
      socket.end();
      throw new Error(`SMTP EHLO after STARTTLS failed: ${response.message}`);
    }
  }

  response = await writeCommand(socket, `AUTH LOGIN`);
  if (response.code !== 334) {
    socket.end();
    throw new Error(`SMTP AUTH LOGIN failed: ${response.message}`);
  }

  response = await writeCommand(socket, encodeBase64(user));
  if (response.code !== 334) {
    socket.end();
    throw new Error(`SMTP username rejected: ${response.message}`);
  }

  response = await writeCommand(socket, encodeBase64(pass));
  if (response.code !== 235) {
    socket.end();
    throw new Error(`SMTP password rejected: ${response.message}`);
  }

  response = await writeCommand(socket, `MAIL FROM:<${fromAddress}>`);
  if (response.code !== 250) {
    socket.end();
    throw new Error(`SMTP MAIL FROM failed: ${response.message}`);
  }

  response = await writeCommand(socket, `RCPT TO:<${destination}>`);
  if (response.code !== 250 && response.code !== 251) {
    socket.end();
    throw new Error(`SMTP RCPT TO failed: ${response.message}`);
  }

  response = await writeCommand(socket, "DATA");
  if (response.code !== 354) {
    socket.end();
    throw new Error(`SMTP DATA failed: ${response.message}`);
  }

  socket.write(`${normalizeLineEndings(message).replace(/^\./gm, "..")}\r\n.\r\n`);
  response = await readSmtpResponse(socket);
  if (response.code !== 250) {
    socket.end();
    throw new Error(`SMTP message send failed: ${response.message}`);
  }

  await writeCommand(socket, "QUIT").catch(() => null);
  socket.end();
  return true;
}

export async function sendEmail({ to, subject, html, text }) {
  const destination = String(to || "").trim();
  if (!destination) {
    throw new Error("Recipient email is required.");
  }

  return sendViaSmtp({ to: destination, subject, html, text });
}

export function buildCredentialsEmailHtml({
  recipientName,
  studentName,
  parentLogin,
  parentPassword,
  studentLogin,
  studentPassword,
  portalUrl,
}) {
  const safeRecipientName = escapeHtml(recipientName);
  const safeStudentName = escapeHtml(studentName);
  const safeParentLogin = escapeHtml(parentLogin);
  const safeParentPassword = escapeHtml(parentPassword);
  const safeStudentLogin = escapeHtml(studentLogin);
  const safeStudentPassword = escapeHtml(studentPassword);
  const safePortalUrl = escapeHtml(portalUrl);

  return themedEmailShell({
    eyebrow: "LMS Access Granted",
    title: "Your LMS accounts are ready",
    intro: `Hello, ${recipientName}. Payment has been verified for ${studentName}. Your login credentials are ready below.`,
    rows: [
      ["Parent Login", safeParentLogin],
      ["Parent Temporary Password", safeParentPassword],
      ["Student Login", safeStudentLogin],
      ["Student Temporary Password", safeStudentPassword],
    ],
    bodyBlocks: [
      `<div style="padding:16px;border:1px solid #2D8A6A;border-radius:18px;background:#fffaf0;"><p style="margin:0 0 6px;font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#0D5C48;font-weight:700;">Important</p><p style="margin:0;line-height:1.8;color:#245C4F;font-size:15px;">You will be asked to change the password after sign in.</p></div>`,
    ],
    buttonLabel: "Open LMS",
    buttonUrl: safePortalUrl,
    footerNote: "If the button does not work, open this link in your browser: " + safePortalUrl,
  });
}

export function buildPaymentDecisionEmailHtml({
  title,
  eyebrow,
  intro,
  voucherNo,
  reason,
  portalUrl,
  ctaLabel = "Open LMS",
}) {
  const messageRows = reason
    ? reason
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.replace(/^\s*[-•]\s*/, ""))
    : [];

  return themedEmailShell({
    eyebrow,
    title,
    intro,
    rows: [
      ...(voucherNo ? [["Voucher No", voucherNo]] : []),
      ...(messageRows.length ? [["Message", messageRows.join("\n")]] : []),
    ],
    bodyBlocks: [],
    buttonLabel: ctaLabel,
    buttonUrl: portalUrl,
    footerNote: `If the button does not work, open this link in your browser: ${portalUrl}`,
  });
}

export function buildLectureJoinEmailHtml({
  recipientName,
  lectureTitle,
  studentName,
  subjectName,
  scheduledStart,
  portalUrl,
  meetLink,
}) {
  const safeRecipientName = escapeHtml(recipientName || "Learner");
  const safeLectureTitle = escapeHtml(lectureTitle);
  const safeStudentName = escapeHtml(studentName);
  const safeSubjectName = escapeHtml(subjectName);
  const safeScheduledStart = escapeHtml(
    scheduledStart
      ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(scheduledStart))
      : ""
  );
  const safePortalUrl = escapeHtml(portalUrl);
  const safeMeetLink = escapeHtml(meetLink);

  return themedEmailShell({
    eyebrow: "Lecture Link Available",
    title: "Your lecture joining link is available in the portal",
    intro: `Hello, ${recipientName}. A lecture has been scheduled. You can open the LMS portal to view the class details and join during the scheduled class window.`,
    rows: [
      ["Lecture", safeLectureTitle],
      ["Student", safeStudentName],
      ["Subject", safeSubjectName],
      ["Schedule", safeScheduledStart],
    ],
    buttonLabel: "Open Portal",
    buttonUrl: safePortalUrl,
    footerNote: `Direct Meet link: ${meetLink}`,
  });
}

export function getAppUrl() {
  return getBaseUrl();
}

export function buildPublicEventRegistrationEmailHtml({
  recipientName,
  registrationNo,
  eventName,
  eventSchedule,
  eventFee,
  coordinatorName,
  coordinatorEmail,
  coordinatorPhone,
  paymentMethods = [],
}) {
  const paymentBlocks = paymentMethods.length
    ? paymentMethods.map((method) => {
      const lines = [
        method?.name ? `<p style="margin:0 0 4px;"><strong>${escapeHtml(method.name)}</strong></p>` : "",
        method?.bank_name ? `<p style="margin:0 0 4px;"><strong>Bank:</strong> ${escapeHtml(method.bank_name)}</p>` : "",
        method?.account_title ? `<p style="margin:0 0 4px;"><strong>Account Title:</strong> ${escapeHtml(method.account_title)}</p>` : "",
        method?.account_number ? `<p style="margin:0 0 4px;"><strong>Account Number:</strong> ${escapeHtml(method.account_number)}</p>` : "",
        method?.iban ? `<p style="margin:0 0 4px;"><strong>IBAN:</strong> ${escapeHtml(method.iban)}</p>` : "",
        method?.branch_code ? `<p style="margin:0 0 4px;"><strong>Branch Code:</strong> ${escapeHtml(method.branch_code)}</p>` : "",
        method?.instructions ? `<p style="margin:8px 0 0;color:#245C4F;">${escapeHtml(method.instructions)}</p>` : "",
      ]
        .filter(Boolean)
        .join("");

      return `<div style="margin-top:10px;padding:12px 14px;border:1px solid #2D8A6A;border-radius:14px;background:#fffaf0;font-size:13px;line-height:1.6;color:#063F32;">${lines}</div>`;
    }).join("")
    : `<div style="margin-top:10px;padding:12px 14px;border:1px solid #2D8A6A;border-radius:14px;background:#fffaf0;font-size:13px;line-height:1.6;color:#063F32;">Payment methods will be shared by the coordinator.</div>`;

  const coordinatorBlock = `
    <div style="padding:12px 14px;border:1px solid #2D8A6A;border-radius:14px;background:#fffaf0;font-size:13px;line-height:1.65;color:#063F32;">
      <p style="margin:0 0 4px;"><strong>Coordinator:</strong> ${escapeHtml(coordinatorName || "Muhammad Adeel Hassan")}</p>
      <p style="margin:0 0 4px;"><strong>Coordinator Email:</strong> ${escapeHtml(coordinatorEmail || "-")}</p>
      <p style="margin:0;"><strong>Coordinator WhatsApp:</strong> ${escapeHtml(coordinatorPhone || "+92 3101734369")}</p>
    </div>
  `;

  return themedEmailShell({
    eyebrow: "Public Event Registration",
    title: "Your event registration is pending review",
    intro: `Hello, ${recipientName}. Your registration has been received successfully. Please use the payment details below and contact our coordinator after sending the payment confirmation.`,
    rows: [
      ["Registration No", registrationNo],
      ["Event", eventName],
      ["Schedule", eventSchedule],
      ["Event Fee", eventFee],
    ],
    bodyBlocks: [
      `<div><p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#0D5C48;font-weight:700;">Coordinator Details</p>${coordinatorBlock}</div>`,
      `<div><p style="margin:0 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#0D5C48;font-weight:700;">Payment Methods</p>${paymentBlocks}</div>`,
      `<div style="padding:12px 14px;border:1px solid #E4C766;border-radius:14px;background:#FFF5D6;color:#063F32;"><p style="margin:0;font-size:13px;line-height:1.6;">After sending the payment, kindly contact our coordinator with your registration number so your event registration can be verified.</p></div>`,
    ],
  });
}

export function buildPublicEventVerificationEmailHtml({
  recipientName,
  registrationNo,
  eventName,
  eventSchedule,
  coordinatorName,
  coordinatorEmail,
  coordinatorPhone,
}) {
  return themedEmailShell({
    eyebrow: "Public Event Registration Verified",
    title: "Your event registration is verified",
    intro: `Hello, ${recipientName}. Your payment has been confirmed and your event registration is now verified.`,
    rows: [
      ["Registration No", registrationNo],
      ["Event", eventName],
      ["Schedule", eventSchedule],
      ["Coordinator", coordinatorName || "Muhammad Adeel Hassan"],
      ["Coordinator Email", coordinatorEmail || "-"],
      ["Coordinator WhatsApp", coordinatorPhone || "+92 3101734369"],
    ],
  });
}
