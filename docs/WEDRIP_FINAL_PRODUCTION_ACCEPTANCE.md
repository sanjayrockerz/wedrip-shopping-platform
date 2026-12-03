# WeDrip final production acceptance

Date: 2026-12-03
Decision: **NO-GO**

This record reflects the evidence available in the current workspace. It does not claim that hosted production was migrated, redeployed, or externally tested.

## Baseline

- Branch: `redesign/wedrip-editorial-storefront`
- HEAD: `0b0023e68baa7546d0154abe63639302a1ad7b9c`
- Supabase target named by the release instructions: `flbdevgqhfosbaaswwbf`
- Production URL named by the release instructions: `https://wedrip-editorial.vercel.app`
- Worktree: already dirty before this acceptance record; unrelated changes were preserved.
- Hosted Supabase migration history and hosted Vercel commit could not be independently verified in this session because the Supabase CLI still has no local profile after the verification flow.

## Gate results

| Gate | Evidence | Result |
| --- | --- | --- |
| Payment submission receipt | Local migration `20261202000100_payment_receipt_merchant_lifecycle.sql` queues one `PAYMENT_SUBMITTED` buyer email, persists the customer-reported amount, and removes the checkout acknowledgement trigger | Local implementation present; hosted application unverified |
| Merchant preparation email | Existing notification payload/template includes `SHIPPER_ORDER_PREPARE_EMAIL`; the new migration adds default verified merchant assignment | Local implementation present; hosted trigger, merchant row, and delivery unverified |
| Duplicate/incorrect payment protections | Local SQL contains expiry, ownership, file type/size, path, field validation, row locking, idempotency, and guarded approval logic | Static evidence only; real database concurrency and rollback unverified |
| Migration application | New migration is untracked locally | **BLOCKED** — not proven applied to Supabase |
| RLS/Auth | Existing docs identify live identity/RLS acceptance as unverified | **BLOCKED** |
| Brevo/provider delivery | Environment names exist locally, but no authenticated provider acceptance or real delivery evidence is available | **BLOCKED**; no customer emails were sent |
| Admin/merchant provisioning | No current authenticated proof of the production admin and verified default merchant | **BLOCKED** |
| Build and TypeScript | `npm run build` passed | PASS |
| Automated tests | Fresh full run completed without failures after the review additions; prior baseline 68/68 plus 4 review/gallery tests; focused review/payment run: 7/7 passing | PASS locally / release gate incomplete |
| ESLint | Current scoped run (`app components lib`): 29 errors and 24 warnings remain; full command does not complete reliably in the runner | **BLOCKED** |
| Browser E2E | Local homepage screenshots were checked at desktop and mobile widths; local HTTP smoke probe returned 200; payment/admin production journeys were not completed | Partial only |
| Product gallery | Local browser check at 390x844: two rapid Next clicks changed the live counter and image from 1/3 to 3/3; thumbnail selection stayed synchronized; adjacent images are preloaded | PASS locally |
| Product reviews | Added authenticated verified-purchase submission, optional 1,000-character comment, approved-only aggregation, RLS, moderation API/admin queue, empty state, keyboard-accessible stars, and focused tests | PASS locally; database migration not applied |
| Review regression tests | Focused run: 7/7 passing, including migration constraints, API validation, five-star accessibility, and gallery behavior | PASS locally |
| Deployment authorization | User authorized production migration/deploy contingent on successful safety checks; safety checks and authenticated CLI access are still incomplete | **BLOCKED** |
| Local Supabase | Docker daemon is installed but unavailable (`docker_engine` named pipe missing) | **NOT RUNNING** |

## Answer to the email/migration question

Both intended email paths are represented in local code:

1. `PAYMENT_SUBMITTED` — buyer payment-submission receipt.
2. `SHIPPER_ORDER_PREPARE_EMAIL` — merchant fulfilment notification after a confirmed paid order is assigned.

That does **not** prove both messages were changed and are working in production. The migration is currently an untracked local file, and the hosted migration history, production deployment commit, default merchant configuration, worker execution, and Brevo delivery are not verified. Therefore the previous merchant-email issue cannot be marked completely resolved yet.

## Required remediation before production

1. Review and commit the coherent migration/code changes, including the new payment/merchant migration, reported-amount capture, and regression tests.
2. Apply the migration to an isolated staging Supabase project and run real PostgreSQL fixtures for submission, expiry, duplicate UTR/evidence, under/overpayment, rejection/retry, concurrent approval, stock contention, rollback, and notification idempotency.
3. Verify staging RLS with anonymous, customer A/B, admin, unauthorized, and service-role identities; verify storage policies and image access.
4. Provision or verify the production admin and one active, verified default merchant without creating a privileged account automatically.
5. Verify Brevo sender/configuration and the worker using mocked/no-send tests first, then perform a single explicitly approved merchant-only delivery test.
6. Resolve the repository ESLint backlog to zero errors and zero warnings, then rerun build and the full test suite. The latest local run completed TypeScript, build, and 72 regression tests successfully, but lint remains open.
7. Run authenticated browser E2E for customer checkout/payment submission and admin review/approve/reject, including responsive checks.
8. After staging passes, explicitly authorize the hosted production migration, push/redeploy, and any approved external notification test. Do not rotate credentials until replacement credentials are verified.

Until these gates are closed, production deployment is not safe to declare and the release remains **NO-GO**.

## New implementation evidence

- Gallery: [components/product-gallery.tsx](../components/product-gallery.tsx) now updates the active index immediately, uses functional navigation, preloads adjacent images, and keeps keyboard/touch/thumbnail state aligned.
- Customer reviews: [components/product-reviews.tsx](../components/product-reviews.tsx) is rendered directly below Save/Share and above the trust section in [app/products/[slug]/page.tsx](../app/products/[slug]/page.tsx).
- Review API: [app/api/products/[id]/reviews/route.ts](../app/api/products/[id]/reviews/route.ts) validates ratings/comments and requires an authenticated customer for submission.
- Admin moderation: [app/api/admin/reviews/route.ts](../app/api/admin/reviews/route.ts) and [components/admin-reviews.tsx](../components/admin-reviews.tsx) support filtering and approve/hide/report actions with audit records.
- Review schema: [supabase/migrations/20261203000200_product_reviews.sql](../supabase/migrations/20261203000200_product_reviews.sql) adds verified-purchase eligibility, one active review per customer/product, RLS, moderation status, and aggregation.
- Fallback safety: starter/non-UUID products and environments without the new table return an empty review state instead of breaking the product page.

## Reliability scenarios

These scenarios were not counted as passes because this session did not have an isolated PostgreSQL/Supabase target with authenticated test identities. They require real transactional fixtures and are **BLOCKED**, not unexecuted passes.

| ID | Scenario | Result |
| --- | --- | --- |
| TC-01 | Abandoned cart | BLOCKED |
| TC-02 | Unpaid checkout | BLOCKED |
| TC-03 | Repeated dummy checkout abuse | BLOCKED |
| TC-04 | Browser closed during payment | BLOCKED |
| TC-05 | Missing/invalid customer email | BLOCKED |
| TC-06 | Duplicate checkout submission | BLOCKED |
| TC-07 | Valid payment evidence submission | BLOCKED |
| TC-08 | Fake payment screenshot | BLOCKED |
| TC-09 | Screenshot without bank credit | BLOCKED |
| TC-10 | Underpayment | BLOCKED |
| TC-11 | Overpayment | BLOCKED |
| TC-12 | Duplicate/reused UTR | BLOCKED |
| TC-13 | Payment without uploaded evidence | BLOCKED |
| TC-14 | Delayed bank credit | BLOCKED |
| TC-15 | Duplicate evidence submission | BLOCKED |
| TC-16 | Authorized admin approval | BLOCKED |
| TC-17 | Repeated admin approval clicks | BLOCKED |
| TC-18 | Concurrent admin approval | BLOCKED |
| TC-19 | Unauthorized approval | BLOCKED |
| TC-20 | Payment rejection | BLOCKED |
| TC-21 | Confirmed-order cancellation | BLOCKED |
| TC-22 | Invalid delivery transition | BLOCKED |
| TC-23 | Rapid quantity changes | BLOCKED |
| TC-24 | Final-stock concurrency race | BLOCKED |
| TC-25 | Invalid/expired discount | BLOCKED |
| TC-26 | Client-side price manipulation | BLOCKED |
| TC-27 | Discount recalculation | BLOCKED |
| TC-28 | Brevo outage after approval | BLOCKED |
| TC-29 | Missing merchant fulfilment email | BLOCKED |
| TC-30 | WhatsApp opened but not sent | BLOCKED |

Scenario count: **0 PASS / 0 FAIL / 30 BLOCKED**.
