# Architecture

Stack: React 19, TypeScript 7 (`verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`), Vite 8, Tailwind CSS 4, Lucide React, React Router DOM 7, React Context, LocalStorage. Lint is oxlint. There is no test runner and no backend client.

## File structure

```
src/
  App.tsx                         routes and providers
  main.tsx
  index.css                       Tailwind import and Inter
  types/index.ts                  Student, Course, Enrollment, ClassSession, Attendance, StaffUser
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
    studentRepository.ts          ssms.students.v1
    sessionRepository.ts          ssms.session.v1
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
| `ssms.students.v1` | `studentRepository` | `Student[]`. Seed is written only when the key is missing or fails validation. |
| `ssms.session.v1` | `sessionRepository` | User id, or `signed-out`. A missing key signs in `admin-1`. |

Screens should use `useStudents` and `useSession`. The student repository comment already says it is the swap point for a future Supabase client.

`academicRecords.ts` is imported only by `StudentProfileTabs.tsx`. Courses, enrollments, sessions, and attendance live in module memory. Editing a student name does not update those rows because they store `courseName` and `instructor` strings rather than live joins. Enrollment links use `studentId` and `courseId`. Several seed students have no enrollment row.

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
