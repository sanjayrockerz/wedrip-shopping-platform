/**
 * WeDrip temporary email transport.
 * Deploy as a Web app owned by we.drip.cma@gmail.com.
 * Store all values below in Script Properties; do not put secrets in source.
 */
function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  var request;
  try {
    request = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (_) {
    return json_(400, { status: "REJECTED", error: "Invalid JSON" });
  }

  var secret = props.getProperty("WEDRIP_WEBHOOK_SECRET") || "";
  if (!secret || request.webhook_secret !== secret) return json_(401, { status: "REJECTED", error: "Unauthorized" });

  var eventType = String(request.event_type || "");
  var allowed = ["CHECKOUT_CREATED", "ORDER_CONFIRMED", "PAYMENT_VERIFICATION_ISSUE", "SHIPPER_ORDER_PREPARE_EMAIL", "SHIPPER_ORDER_CANCELLED_EMAIL", "BUYER_ORDER_CANCELLED", "BUYER_ORDER_DELIVERED"];
  if (allowed.indexOf(eventType) < 0) return json_(400, { status: "REJECTED", error: "Event type is not allowed" });

  var recipient = String(request.recipient || "").trim().toLowerCase();
  var customerEmail = String(request.customer_email || "").trim().toLowerCase();
  var merchantEmail = String(props.getProperty("WEDRIP_MERCHANT_EMAIL") || "motisanjay04@gmail.com").trim().toLowerCase();
  var merchantEvent = eventType.indexOf("SHIPPER_") === 0;
  if (!isEmail_(recipient) || (!merchantEvent && recipient !== customerEmail) || (merchantEvent && recipient !== merchantEmail)) return json_(403, { status: "REJECTED", error: "Recipient is not authorized for this event" });

  var subject = String(request.subject || "").trim();
  var html = String(request.html || "");
  var text = String(request.text || "");
  var idempotencyKey = String(request.idempotency_key || "").trim();
  if (!subject || !text || !idempotencyKey || html.length > 180000 || text.length > 50000 || subject.length > 180) return json_(400, { status: "REJECTED", error: "Invalid email payload" });
  if (!lock.tryLock(10000)) return json_(429, { status: "RETRY", error: "Transport busy" });

  try {
    var key = "WEDRIP_IDEMPOTENCY_" + digest_(idempotencyKey);
    var prior = props.getProperty(key);
    if (prior) {
      var priorRecord = JSON.parse(prior);
      if (priorRecord.state === "ACCEPTED") return json_(200, { status: "DUPLICATE", message_id: priorRecord.message_id });
      return json_(409, { status: "AMBIGUOUS", error: "A previous attempt is unresolved; do not resend automatically." });
    }
    props.setProperty(key, JSON.stringify({ state: "PROCESSING", event_type: eventType, at: new Date().toISOString() }));
    try {
      MailApp.sendEmail({ to: recipient, subject: subject, body: text, htmlBody: html, name: "WeDrip", replyTo: String(request.reply_to || props.getProperty("WEDRIP_REPLY_TO") || "we.drip.cma@gmail.com") });
      var messageId = "apps-script:" + idempotencyKey;
      props.setProperty(key, JSON.stringify({ state: "ACCEPTED", message_id: messageId, event_type: eventType, recipient: recipient, at: new Date().toISOString() }));
      return json_(200, { status: "ACCEPTED", message_id: messageId });
    } catch (error) {
      // Keep PROCESSING so a timeout/ambiguous MailApp result cannot be blindly retried.
      return json_(502, { status: "AMBIGUOUS", error: "MailApp did not provide a definitive result" });
    }
  } finally {
    lock.releaseLock();
  }
}

function isEmail_(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254; }
function digest_(value) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value)); }
function json_(status, body) { return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON); }
