# Test report

Review date: 30 November 2026. This report covers the staff prototype after Phases 01–11. It does not say the prototype is ready for production.

The client file named Requirement V0.4 was not attached. The checks below follow the working prototype, `docs/REQUIREMENTS.md`, and the fifteen scenarios in the Phase 11 review.

## How the checks were run

Deterministic course, billing, schedule, dashboard, access, and PDF rules run in Node with `node:test` through `npm test`. They use `buildSnapshot(null)` or an in-memory store. They do not read or replace the browser snapshot.

Earlier phases already clicked the main screens in the browser: schedule, courses, billing, receipt layout, PDF preview, dashboard filters, staff versus admin navigation, and the signed-out redirect to `/login`. This review did not repeat actions that would change live invoices, receipts, or demo data.

## Commands

| Command | Result |
| --- | --- |
| `npm test` | 42 passed, 0 failed |
| `npm run build` | Passed. TypeScript and the Vite build completed. |
| `npm run lint` | Passed with the same existing warnings. No new warning. |

The 42 tests are in:

- `src/services/domain/courseHours.test.ts`
- `src/services/domain/schedule.test.ts`
- `src/services/domain/billing.test.ts`
- `src/services/domain/dashboard.test.ts`
- `src/services/domain/integration.test.ts`
- `src/services/documents/pdfDocuments.test.tsx`

## Scenario results

| Scenario | Result | Evidence |
| --- | --- | --- |
| 1. Registration | Passed in the service test. A new account is staff and pending, cannot pass `assertCan`, and an ordinary staff member cannot approve it. After an admin approves it, `students.view` is allowed and `receipts.issue` stays off until granted and can be revoked. The pending page and `/login` redirect were checked in the browser in Phase 10. | `integration.test.ts` |
| 2. Student creation | Passed. With the seed ending at `P5469058`, the next codes are `P5469059` and `P5469060`. A duplicate code is rejected. The roster name is nickname plus first name. | `integration.test.ts` |
| 3. Existing student | Passed. Course number, completed hours, online and on-site minutes, old code, expiry, and opening balances are stored without inventing a full attendance history. | `integration.test.ts` |
| 4. Course overflow | Passed. 19 hours plus a 2-hour record completes course 2 at 20/20 and puts 1 hour on course 3. The same learning record is allocated once. | `courseHours.test.ts` |
| 5. Mixed learning mode | Passed. Math Online is folded into Math. Math Adv. stays a separate subject. Online and on-site minutes are stored separately. | `courseHours.test.ts`, `integration.test.ts` |
| 6. Attendance | Passed for the confirmed groups. Absent does not take main hours. A make-up stays linked to one absence. Extra counts as main hours. Collab, Add, and Special count as additional hours. Present, Late, and Cancelled still have no confirmed rate group, so they do not become main hours. | `courseHours.test.ts`, `schedule.test.ts` |
| 7. Complex scheduling | Passed for overlap, a future class staying planned, weekly repeat, and editing one occurrence unless “edit future” is chosen. Several students, subjects, and teachers are stored on one class. The multiple-teacher price rule is still unconfirmed. | `schedule.test.ts`, `schedule.ts` |
| 8. Pricing | Passed. Pri. G. with 3 registered students uses the 3-student line, not the 2-student line. Thai and foreign lines differ. The quote has no learning-mode field. A newer price list does not rewrite a recorded session price. An override dated on or before the latest linked session is refused. | `integration.test.ts`, `billing.test.ts`, `adminCatalog.ts` |
| 9. Course expiration | Passed. Expiry is five calendar months after the first countable learning date. An expired course without a final charge appears for an admin. The custom charge is stored and is not posted onto an issued invoice by itself. A course that later reaches its target becomes Completed; the school has not confirmed that choice. | `courseHours.test.ts`, `dashboard.ts` |
| 10. Billing | Passed. An invoice can name more than one course. Partial payment, more than one payment, auto allocation, rejected over-allocation, and prepaid credit are covered. Allocations belong to a course, so splitting one course across two invoices is unresolved. | `billing.test.ts` |
| 11. Receipt permissions | Passed. A normal staff account cannot issue a receipt. Granting and revoking `receipts.issue` changes only that permission. Recording a payment and cancelling a receipt stay separate. | `billing.test.ts`, `integration.test.ts` |
| 12. Historical correction | Passed. Editing a past learning record reallocates later hours, raises a financial flag, and leaves issued invoices, payments, and receipts unchanged. Cancelling a receipt keeps the payment and does not reuse the number. A replacement uses a new number. | `courseHours.test.ts`, `billing.test.ts` |
| 13. PDF | Passed. Weekly schedule, learning report, invoice, receipt, and a long table were rendered. The learning report omits classmates, notes, and statuses without a parent label. Thai font setup is registered. A receipt reprint reads the stored snapshot. The school has not supplied a final template. | `pdfDocuments.test.tsx` |
| 14. Persistence | Passed for a fresh snapshot and for soft delete. Related class, learning, course, and invoice ids still point at existing rows. Reset builds that same linked snapshot and leaves the student archive store untouched. Browser refresh after create, edit, and delete was checked in earlier phases and was not repeated here, so the live invoices were not rewritten. | `integration.test.ts` |
| 15. Security boundaries | Passed inside the prototype boundary. Unsigned routes go to `/login`. Pending accounts stay on `/pending-approval`. `/admin` shows Not allowed for staff. Service writes call `assertCan` or `assertAdmin`. Sign-in stores a staff id, says it is simulated, and stores no password. This is not production authentication. | `App.tsx`, `access.ts`, `integration.test.ts` |

## Fixes in this review

- Removed `src/data/academicRecords.ts`. Nothing displayed it, and it invented courses, attendance, and rooms beside the shared snapshot.
- Stopped copying that catalog into a new snapshot. The archived arrays stay in the snapshot shape so an older save still loads.
- Removed the unused selectors that generated rooms and attendance from those archived rows.
- Removed the unused room and session-count types from the current student model.
- Replaced the class-form sentence that called the scheduled times check-in and check-out.
- Added `npm test` and `integration.test.ts`.

No product screen was redesigned. Staff Availability is still a hidden placeholder because the feature itself was not requested.
