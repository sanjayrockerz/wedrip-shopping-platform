# WeDrip Google Apps Script transport

This is a temporary low-volume transport for the existing Supabase notification outbox. It does not replace the outbox or the Vercel worker.

## Deployment

1. Sign in to Google Apps Script as `chalant.app@gmail.com` and create or authorize the standalone project.
2. Upload `Code.gs` and `appsscript.json` into the project.
3. In Project Settings, add these Script Properties:
   - `WEDRIP_WEBHOOK_SECRET`: generate a high-entropy random value (at least 32 bytes).
   - `WEDRIP_MERCHANT_EMAIL`: `motisanjay04@gmail.com`
   - `WEDRIP_REPLY_TO`: `chalant.app@gmail.com`
   - `WEDRIP_WORKER_URL`: `https://wedrip-editorial.vercel.app/api/internal/notifications/process`
   - `WEDRIP_WORKER_SECRET`: the same worker secret configured server-side.
4. Deploy as Web app, execute as the owner, access as anyone.
5. Copy the HTTPS `/exec` URL into the server-only `WEDRIP_APPS_SCRIPT_URL` environment variable.
6. Set server-only `WEDRIP_APPS_SCRIPT_KEY` to the same secret and set:
   - `WEDRIP_EMAIL_TRANSPORT=apps_script`
   - `WEDRIP_EMAIL_FROM=chalant.app@gmail.com`
   - `WEDRIP_EMAIL_REPLY_TO=chalant.app@gmail.com`
   - `WEDRIP_FULFILMENT_NOTIFICATIONS_ENABLED=true` only after synthetic acceptance testing.

7. In the Apps Script editor, run `installWeDripEmailTrigger` once and approve the official Google authorization prompt. It creates one one-minute trigger and refuses duplicates. Run `removeWeDripEmailTrigger` to disable polling.

The secret is sent only in the HTTPS request body from the server worker. It is never placed in frontend code or the Apps Script URL.

## Safety behavior

The endpoint accepts only known notification event types, validates message size, requires customer events to target the supplied customer email, requires merchant events to target the configured merchant email, and uses an idempotency record in Script Properties. An unresolved MailApp attempt remains `AMBIGUOUS` and is not automatically resent.

Apps Script/MailApp does not expose a provider delivery ID or inbox-delivery confirmation. `ACCEPTED` means Google accepted the send request, not that the recipient opened or received it. Gmail quotas and Apps Script execution limits apply.
