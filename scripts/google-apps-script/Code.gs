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
  if (MailApp.getRemainingDailyQuota() < 1) return json_(429, { status: "RETRY", error: "MailApp daily quota is exhausted" });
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

/** Install one time-driven worker trigger. Run manually after setting properties. */
function installWeDripEmailTrigger() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("WEDRIP_WORKER_URL") || !props.getProperty("WEDRIP_WORKER_SECRET")) throw new Error("Set WEDRIP_WORKER_URL and WEDRIP_WORKER_SECRET first.");
  var triggers = ScriptApp.getProjectTriggers();
  var existing = triggers.filter(function(trigger) { return trigger.getHandlerFunction() === "runWeDripEmailWorker"; });
  if (existing.length > 0) return { installed: false, reason: "already_installed", count: existing.length };
  ScriptApp.newTrigger("runWeDripEmailWorker").timeBased().everyMinutes(1).create();
  return { installed: true, frequency: "everyMinutes(1)" };
}

/** Remove only the WeDrip worker triggers. */
function removeWeDripEmailTrigger() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === "runWeDripEmailWorker") {
      ScriptApp.deleteTrigger(trigger);
      removed += 1;
    }
  });
  return { removed: removed };
}

/** Poll the existing protected outbox worker; never creates a second queue. */
function runWeDripEmailWorker() {
  var props = PropertiesService.getScriptProperties();
  var workerUrl = props.getProperty("WEDRIP_WORKER_URL") || "";
  var workerSecret = props.getProperty("WEDRIP_WORKER_SECRET") || "";
  if (!workerUrl || !workerSecret) throw new Error("Worker configuration is incomplete.");
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { status: "SKIPPED_OVERLAP" };
  try {
    var response = UrlFetchApp.fetch(workerUrl, { method: "post", headers: { "x-wedrip-worker-secret": workerSecret }, muteHttpExceptions: true, contentType: "application/json", payload: JSON.stringify({ source: "google-apps-script-trigger" }) });
    var code = response.getResponseCode();
    if (code < 200 || code >= 300) throw new Error("Worker returned HTTP " + code);
    return { status: "OK", at: new Date().toISOString() };
  } finally {
    lock.releaseLock();
  }
}

function isEmail_(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254; }
function digest_(value) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value)); }
function json_(status, body) { body.http_status = status; return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON); }
