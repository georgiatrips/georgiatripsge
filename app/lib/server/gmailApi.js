// Gmail API access shared by the mail reader (mailReader.js) and the inbox
// assistant (inboxAi.js), which answers customers' e-mails in their thread.
//
// The refresh token is kept in Neon (inbox_config "mail"); GMAIL_REFRESH_TOKEN
// in the environment wins. It never leaves the server.

import { getConfig, getConversation, saveMessages, setConfig } from "./inboxStore";

export const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const MAX_TEXT = 8000;

// Google refresh tokens start with "1//"; anything else in the environment
// (a placeholder such as "KEY=VALUE" left by a copied .env) is ignored.
export const envToken = () => (/^1\/\//.test(process.env.GMAIL_REFRESH_TOKEN || "") ? process.env.GMAIL_REFRESH_TOKEN : "");
export const storedToken = async () => envToken() || (await getConfig("mail"))?.refreshToken || "";

export async function tokenRequest(params) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, ...params }),
    signal: AbortSignal.timeout(10000),
  });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

// One access token per hour is enough; kept per function instance.
let cached = { token: "", until: 0 };
export async function accessToken() {
  if (cached.token && Date.now() < cached.until) return cached.token;
  const { ok, status, data } = await tokenRequest({ refresh_token: await storedToken(), grant_type: "refresh_token" });
  if (!ok || !data.access_token) {
    // invalid_grant: the token was revoked or expired (an OAuth app left in
    // "Testing" loses its tokens after 7 days, and a token of another OAuth
    // client never works). A dead token kept in Neon is forgotten, so the
    // panel offers "Gmail-ის დაკავშირება" again.
    if ((data.error === "invalid_grant" || data.error === "unauthorized_client") && !envToken()) {
      await setConfig("mail", { refreshToken: "", canSend: false }).catch(() => {});
    }
    throw new Error(
      data.error === "invalid_grant"
        ? "Gmail-ის წვდომას ვადა გაუვიდა ან გაუქმდა — თავიდან დააჭირეთ „Gmail-ის დაკავშირებას“."
        : `Gmail-ის ავტორიზაცია ვერ მოხერხდა: ${data.error || status} ${data.error_description || ""}`.trim()
    );
  }
  cached = { token: data.access_token, until: Date.now() + (Number(data.expires_in) || 3600) * 1000 - 5 * 60 * 1000 };
  return data.access_token;
}

export function forgetAccessToken() {
  cached = { token: "", until: 0 };
}

export async function gmail(token, path, { method = "GET", body } = {}) {
  const res = await fetch(`${GMAIL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data.error?.message || `HTTP ${res.status}`;
    throw new Error(
      /has not been used|is disabled/i.test(message)
        ? "Gmail API არ არის ჩართული Google Cloud-ის პროექტში (APIs & Services → Library → Gmail API → Enable)."
        : res.status === 403 && /insufficient|scope|permission/i.test(message)
          ? "Gmail-ს გაგზავნის უფლება არ აქვს — ადმინ პანელში „მეილები“ თავიდან დააჭირეთ „Gmail-ის დაკავშირებას“."
          : `Gmail: ${message}`
    );
  }
  return data;
}

// ── Sending a reply in the customer's thread ─────────────────────────

// RFC 2047 for a header with non-ASCII text (Georgian, Cyrillic subjects).
const encodeHeader = (value) => (/^[\x20-\x7E]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`);
const clean = (value) => String(value || "").replace(/[\r\n]+/g, " ").trim();
const wrap76 = (b64) => b64.replace(/.{76}/g, "$&\r\n");

export function replySubject(subject) {
  const s = clean(subject) || "Georgia Trips";
  return /^(re|aw|ответ|отв)\s*:/i.test(s) ? s : `Re: ${s}`;
}

// Sends `text` to the customer's e-mail chat `to` (their address), in the
// Gmail thread they last wrote in, and stores it in the inbox like the other
// channels' replies. `source`: "ai" for the assistant, "site" for the admin.
export async function sendEmail({ to, text, source = "site" }) {
  const address = String(to || "").trim().toLowerCase();
  const body = String(text || "").trim();
  if (!address || !body) throw Object.assign(new Error("მიმღები ან ტექსტი ცარიელია."), { status: 400 });
  if (body.length > MAX_TEXT) throw Object.assign(new Error(`ტექსტი ძალიან გრძელია (მაქს. ${MAX_TEXT} სიმბოლო).`), { status: 400 });

  const conversation = await getConversation("email", address);
  if (!conversation) throw Object.assign(new Error("ეს მეილის ჩატი აღარ არის."), { status: 404 });
  const meta = conversation.emailMeta || {};
  const account = (await getConfig("mail"))?.email || "";

  const references = [meta.references, meta.messageId].filter(Boolean).join(" ").split(/\s+/).slice(-10).join(" ");
  const headers = [
    account ? `From: ${encodeHeader("Georgia Trips")} <${account}>` : "",
    `To: ${clean(address)}`,
    `Subject: ${encodeHeader(replySubject(meta.subject))}`,
    meta.messageId ? `In-Reply-To: ${clean(meta.messageId)}` : "",
    references ? `References: ${clean(references)}` : "",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  const raw = `${headers.join("\r\n")}\r\n\r\n${wrap76(Buffer.from(body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64"))}`;

  const token = await accessToken();
  const sent = await gmail(token, "/messages/send", {
    method: "POST",
    body: { raw: Buffer.from(raw, "utf8").toString("base64url"), ...(meta.threadId ? { threadId: meta.threadId } : {}) },
  });
  const record = { id: sent.id, direction: "out", source, text: body, timestamp: Date.now(), status: "sent" };
  if (record.id) await saveMessages("email", [{ conversationId: address, record }]);
  return record;
}
