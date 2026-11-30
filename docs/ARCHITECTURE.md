# Architecture

Stack: React 19, TypeScript 7 (`verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`), Vite 8, Tailwind CSS 4, Lucide React, React Router DOM 7, React Context, LocalStorage. Lint is oxlint. There is no test runner and no backend client.

## File structure

```
src/
  App.tsx                         routes and providers
  main.tsx
  index.css                       Tailwind import and Inter
  types/index.ts                  Student, audit fields, legacy academic view types
  types/domain.ts                 Phase 01 entities and DomainSnapshot
  pages/
    SignInPage.tsx
    StudentManagementPage.tsx
    StudentProfilePage.tsx
    SettingsPage.tsx
    PlaceholderPage.tsx
  components/
    layout/                       DashboardLayout, Sidebar, Header
    students/                     table, toolbar, summary, form, profile tabs, avatar, badge
    ui/                           ConfirmDialog, EmptyState, Menu, Pagination, Toast
  context/                        SessionContext, StudentContext, ToastContext
  hooks/                          useSession, useStudents, useToast
  services/
    storage.ts                    KeyValueStore boundary
    studentRepository.ts          read-only ssms.students.v1 archive
    sessionRepository.ts          ssms.session.v1
    domain/                       snapshot, migration, selectors, repository
  data/
    seedStudents.ts               32 fictional students
    seedStudents.ts               fictional student roster
    staffUsers.ts                 two demo accounts
    navigation.ts                 sidebar items
  utils/                          format, validation, student filters, cn, navigation helpers
```

## Runtime shape

`ToastProvider` wraps `SessionProvider`, which wraps `StudentProvider`, which renders routes. A missing session shows the sign-in page. `/register` is public. Pending, rejected, and disabled accounts see a gate page instead of the dashboard. Active routes check a permission code again inside the route. `/` opens the first page that account may view.

| Route | Status |
| --- | --- |
| `/students` | Working list and CRUD |
| `/students/:id` | Working profile shell; academic tabs are static |
| `/settings` | Working demo reset, admin only |
| `/staff` | Admin approval, rejection, disable, and receipt grants |
| `/receipts` | Placeholder actions that still call the permission service |
| `/schedule`, `/courses`, `/availability` | Placeholder from `NAV_ITEMS`, permission gated |
| `*` | Not-found placeholder |

## Persistence

| Key | Owner | Contents |
| --- | --- | --- |
| `ssms.domain.v1` | `domainRepository` | Version 1 snapshot: students, staff, subjects, sequential courses, sessions, learning records, hour allocations, rates, invoices, payments, receipts, audit log, and preserved legacy enrollments. |
| `ssms.students.v1` | `studentRepository.readLegacy` | Original student archive. Migration reads it and does not write it. An unreadable payload is left in place. |
| `ssms.session.v1` | `sessionRepository` | Simulated user id, or `signed-out`. A missing key stays signed out. This is not production authentication. |

`KeyValueStore` in `src/services/storage.ts` is the storage boundary. Domain calculations do not call `localStorage` directly. A later Supabase client can replace that interface.

The first time `ssms.domain.v1` is missing, the app copies the archive, or the fictional seed when the archive is missing, into the domain snapshot. Existing student ids stay the internal id and become `studentCode`. New students receive a UUID id and the next `STU-` code. If the domain payload cannot be parsed, the app does not overwrite it and Settings shows a warning.

Screens use `useStudents` for the student list and `useDomain` for the shared snapshot. Profile course, schedule, and learning history read the same course and class records. A fresh snapshot does not copy the old static course catalog. An older browser snapshot may still contain archived enrollment rows; those rows are not shown and are not turned into hours.

Durations are integer minutes. Money is integer satang. Course hour totals, invoice totals, and payment allocations are derived in `src/services/domain/selectors.ts` rather than stored again.

## Phase 01 model notes

- A student can have several `StudentCourse` rows, ordered by `courseNumber` within a subject.
- `ClassSession.staffUserIds` holds every teacher on the session. `ClassStudent` links students. `LearningRecord` is per student, subject, time, status, mode, and teacher list.
- `CourseHourAllocation` can split one learning record across sequential courses. `hourKind: "additional"` still points at a `studentCourseId`.
- `PaymentAllocation` can split one payment across courses.
- `Receipt` stores the student name, summary, and satang amount from the moment it was issued.
- Course lifecycle names (`open`, `active`, `completed`, `expired`) and learning modes (`in_room`, `online`) are prototype labels. They are not confirmed business vocabulary.
- Synthetic rows cover two sequential mathematics courses for `STU-0001`, a shared session with two students and two teachers, an hour split, an additional-hour allocation, a manual opening balance, a rate version, an override, a discount, an invoice, a split payment, and a receipt. Prices are not rendered.

## Phase 02 access

Accounts live in the domain snapshot with `accountStatus`: `pending`, `active`, `disabled`, or `rejected`. An existing snapshot is upgraded in place: demo accounts and permission rows are added, and student rows are kept. The session stores only the staff id.

`src/services/domain/access.ts` is the permission check. Student create, update, status, and delete, course delete, learning-record edits, class-session edits, staff decisions, and receipt actions all call it from `domainRepository`. A staff member can edit a learning record or class session only when they are the only assigned teacher. Admin bypasses those checks while the admin account is active. Audit rows store the actor id.

The sidebar hides links the account cannot open. Each route checks the same permission. Receipt issuing is confirmed. Recording a payment and cancelling a receipt are proposed and default to off.

## Phase 03 students

`studentCode` is separate from the internal UUID. Relationships use the UUID. A saved snapshot whose students still use `STU-` ids is rewritten in place: ids, codes, and relationship fields change together, and payments, invoices, and receipts stay. The code prefix, width, and next sequence live on `studentCodeSettings`. Completed hours for an existing student are stored on `courseProgressOpenings`. Counts left blank are null. Outstanding balance and prepaid credit, when supplied, are stored in satang on `studentFinanceOpenings`.

## Phase 04 admin configuration

`/admin` is limited to an active admin account. The route checks the role, and every configuration write calls `assertAdmin`. Staff cannot grant themselves `staff.manage`, `pricing.configure`, or `settings.manage`.

The same domain snapshot holds the new configuration. An older snapshot is upgraded in place: Math keeps the `SUB-MATH` id, Math Adv. is added, Math Online is deactivated if present, confirmed attendance statuses are added, and the sample price list is inserted only when `pricingVersions` is missing. Existing `rateVersions`, invoices, payments, and receipts are not rewritten. `pricingVersionId` on an existing course stays empty so that course keeps `rateVersionId`.

A new pricing version is appended. Courses choose the version whose `effectiveFrom` is on or before the first learning date. A Pri. G. override stores a future start date and does not change `recordedSessionPrices`. Group 3 quotes as zero. Online and On-site are not price dimensions. Sample amounts live in `adminCatalog.ts` and are labeled as demonstration rates.

`systemConfiguration` stores course lengths, the five-calendar-month expiry, invoice and receipt sequences, the institution, and capacity references. Capacity is not enforced. New existing-student courses receive an expiry and a pricing version from these settings. Phase 05 then derives an older course's expiry from its first countable learning date.

## Phase 05 course hours

`/courses` reads the shared snapshot. `allocateCourseHours` is a pure function: integer minutes, one pass per learning record, and explicit `CourseHourAllocation` rows when a record crosses a course boundary. `recalculateStudentSubject` runs that function for one student and one canonical subject. Loading a snapshot only refreshes start, expiry, completion, and lifecycle from allocations that are already stored. It does not reallocate the seed records, because Present has no confirmed rate group.

Math Online is resolved to the subject named Math. Math Adv. stays a different subject. The first countable main-hour date sets the course start. Expiry is `courseExpiryCalendarMonths` after that date, and the expiry date itself is still valid. A planned course stores no expiry. Manual closure, `rateVersionId`, and pricing overrides are copied through a recalculation. If completed main minutes change and the course already has an invoice item or payment allocation, a `FinancialImpactFlag` is appended. Invoice, payment, and receipt rows are not edited.

## Phase 06 weekly schedule

`/schedule` reads `classSessions`, `classStudents`, and `learningRecords` from the same domain snapshot. A saved class in the future is stored as planned. Finalize sets `recordState` to finalized, records a price when a rate line matches, and then runs the course-hour recalculation. Issued invoices and receipts are not edited. A difference between the recorded price and the current rate is shown as a warning.

Overlap between staff or students is returned as a warning. Capacity figures stay references. Make-up records point at one absence through `coversAbsenceId`. Weekly copies share `seriesId` and `seriesKey`. Later edits skip sessions that already contain finalized learning.

## Phase 07 student profile

`/students/:id` reads the same snapshot through `selectStudentProfile`. Current courses are planned and in progress. Course history is completed, closed, and expired. Upcoming sessions are class records on or after today. Learning history, invoices, payments, receipts, and discrepancy warnings come from those stored rows. The profile does not read legacy enrollments or remaining sessions. A schedule edit updates this page because both screens use the domain snapshot. PDF downloads use the Phase 09 templates. Receipt, payment, and cancellation buttons open the billing page. Additional fees use recorded session prices only. Hours with no recorded price stay “Not recorded”. Discounts are not applied on this page.

## Phase 08 billing

`/receipts` reads invoices, payments, allocations, and receipts from the domain snapshot. Prices on an invoice come from recorded session prices and the course rate version already stored. A newer price list does not change those rows. Group 3 stays free. One selected discount can reduce a new invoice. A custom hourly discount does not replace a recorded price. How several discounts stack is unresolved.

Payments record money received outside the app. Allocations are separate rows. Unallocated money is prepaid credit. Credit is spent only when a later allocation says so. An unknown opening balance is not spendable. A receipt is issued for a received payment, stores the amount, recipient, institution, and allocation text, and can be downloaded again. Cancellation keeps the payment and the receipt number. A replacement uses a new number and the same payment. Cancellation is not a refund.

Invoice creation is limited to an active admin because there is no separate invoice permission. Payment recording and receipt cancellation stay on their own permissions.

## Phase 09 documents

The project had no PDF dependency. The earlier text PDF used Helvetica and replaced Thai characters. `@react-pdf/renderer` now builds the files in the browser. Sarabun is registered locally so Thai and English use the same family, and hyphenation is disabled so Thai words are not split. The client has not supplied a final template, so every document is A4 with a 32-point margin, the institution name, an optional saved logo, and a page number. A report with more than eight columns uses A4 landscape.

`/reports` reads the same snapshot. Blank dates mean all dates. Learning, attendance, and online/on-site rows follow class dates. Course rows use stored progress. Outstanding amounts stay current and are hidden without `finance.view`. An unknown prepaid opening is not treated as spendable credit.

Parent-facing status labels are proposed, not confirmed: Attended, Make-up class, Extra class, Collaboration, Additional class, Special class, and Absent. Present, Late, Cancelled, and any later status without one of those labels are omitted from the learning report. They can still appear on the staff attendance report under the configured label. The learning report does not include tuition, notes, classmates, audit history, or rate-group identifiers.

The weekly schedule PDF is one student and one week. The profile uses the week that contains today. Hours are that student's learning-record durations. Classmates are not printed. The staff calendar still shows them.

An invoice PDF uses the stored item amounts, not a new price calculation. Payments and credits are the stored allocations for the courses on that invoice. Those allocations belong to the course, so how to divide one course balance across two invoices is unresolved. Payment instructions and the logo appear only after an admin saves them.

A receipt PDF reads the stored receipt number, date, amount, recipient, institution, and allocation snapshot. Re-downloading it does not read current rates. If the snapshot has no allocation JSON, the stored summary is printed and current allocations are not rebuilt. A replacement names the original receipt number. The signature area is a blank line because no signature image is stored. The current logo can change the header because a receipt does not store an image. Cancelling a receipt still does not refund the payment.

## Phase 10 dashboard

`/dashboard` is the home page for an active signed-in account. `/` redirects there. Unsigned visitors go to `/login`, and a pending account stays on `/pending-approval`. Rejected and disabled accounts keep the existing account gate. `/admin` remains limited to an active admin. Staff Availability stays in the route list and is hidden from the sidebar until that feature is specified.

Every card and section reads `selectDashboard` from the shared snapshot. There is no separate dashboard total. Active courses are courses whose stored lifecycle is in progress. Planned courses are not counted as active. Near completion and approaching expiry use optional thresholds on the system configuration: 120 remaining minutes and 30 days. The school has not confirmed those values. An admin can change them in Admin settings. A missing stored value falls back to the prototype default and does not rewrite an older snapshot.

A card opens the existing page with a query the page reads: student status, schedule date, course status or attention, billing tab, or pending staff. The attention filter and the dashboard count use the same `courseMatchesAttention` check. Outstanding tuition is hidden without `finance.view`, and today's schedule is hidden without `schedules.view`.

Settings is available to every active account. It shows the simulated profile and asks before logout. The student-code sequence and Reset Demo Data stay limited to an admin. Reset replaces the shared demo snapshot, including courses, classes, billing documents, and staff accounts created in the browser, and it keeps the earlier student archive.

## Phase 11 review

The review did not add a product feature. It removed the unused static course catalog, the generated room and attendance lists, and the check-in wording on the class form. A fresh snapshot keeps empty archived enrollment arrays so an older saved snapshot still loads. Staff Availability remains a hidden route because that feature has not been specified. The business checks live in `src/services/domain/*.test.ts` and `src/services/documents/pdfDocuments.test.tsx`, run with `npm test`.

## Reuse before adding UI

- Layout: `DashboardLayout`, `Sidebar`, `Header`
- Feedback: `ConfirmDialog`, `Toast` / `useToast`, `EmptyState`
- Lists: `Pagination`, `Menu`
- Students: `StudentFormModal`, `StudentStatusBadge`, `StudentAvatar`
- Style: light slate surfaces, indigo accent, `rounded-xl` cards, existing form control classes in `StudentFormModal`

## Build checks on this audit

`npm run build` succeeded. `npm run lint` succeeded with existing warnings only:

- `react(only-export-components)` in `SessionContext.tsx`, `StudentContext.tsx`, `ToastContext.tsx`
- `react(set-state-in-effect)` in `DashboardLayout.tsx`, `Header.tsx`, `StudentManagementPage.tsx`
- `react(refs)` in `StudentFormModal.tsx`

No TypeScript errors.
