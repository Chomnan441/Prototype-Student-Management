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
    academicRecords.ts            static courses, enrollments, generated attendance and schedule
    staffUsers.ts                 two demo accounts
    navigation.ts                 sidebar items
  utils/                          format, validation, student filters, cn, navigation helpers
```

## Runtime shape

`ToastProvider` wraps `SessionProvider`, which wraps `StudentProvider`, which renders routes. A missing session user renders `SignInPage` instead of the dashboard. `/` redirects to `/students`.

| Route | Status |
| --- | --- |
| `/students` | Working list and CRUD |
| `/students/:id` | Working profile shell; academic tabs are static |
| `/settings` | Working demo reset |
| `/schedule`, `/courses`, `/availability`, `/receipts` | Placeholder from `NAV_ITEMS` |
| `*` | Not-found placeholder |

## Persistence

| Key | Owner | Contents |
| --- | --- | --- |
| `ssms.domain.v1` | `domainRepository` | Version 1 snapshot: students, staff, subjects, sequential courses, sessions, learning records, hour allocations, rates, invoices, payments, receipts, audit log, and preserved legacy enrollments. |
| `ssms.students.v1` | `studentRepository.readLegacy` | Original student archive. Migration reads it and does not write it. An unreadable payload is left in place. |
| `ssms.session.v1` | `sessionRepository` | Simulated user id, or `signed-out`. A missing key signs in `admin-1`. |

`KeyValueStore` in `src/services/storage.ts` is the storage boundary. Domain calculations do not call `localStorage` directly. A later Supabase client can replace that interface.

The first time `ssms.domain.v1` is missing, the app copies the archive, or the fictional seed when the archive is missing, into the domain snapshot. Existing student ids stay the internal id and become `studentCode`. New students receive a UUID id and the next `STU-` code. If the domain payload cannot be parsed, the app does not overwrite it and Settings shows a warning.

Screens use `useStudents` for the student list and `useDomain` for the shared snapshot. Profile course, schedule, and attendance tabs read legacy rows from that snapshot. `remainingSessions` stays a session count. It is not converted into minutes.

Durations are integer minutes. Money is integer satang. Course hour totals, invoice totals, and payment allocations are derived in `src/services/domain/selectors.ts` rather than stored again.

## Phase 01 model notes

- A student can have several `StudentCourse` rows, ordered by `courseNumber` within a subject.
- `ClassSession.staffUserIds` holds every teacher on the session. `ClassStudent` links students. `LearningRecord` is per student, subject, time, status, mode, and teacher list.
- `CourseHourAllocation` can split one learning record across sequential courses. `hourKind: "additional"` still points at a `studentCourseId`.
- `PaymentAllocation` can split one payment across courses.
- `Receipt` stores the student name, summary, and satang amount from the moment it was issued.
- Course lifecycle names (`open`, `active`, `completed`, `expired`) and learning modes (`in_room`, `online`) are prototype labels. They are not confirmed business vocabulary.
- Synthetic rows cover two sequential mathematics courses for `STU-0001`, a shared session with two students and two teachers, an hour split, an additional-hour allocation, a manual opening balance, a rate version, an override, a discount, an invoice, a split payment, and a receipt. Prices are not rendered.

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
