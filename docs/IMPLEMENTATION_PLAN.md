# Implementation plan

This phase stops at the audit, these documents, and `.cursor/rules/student-management.mdc`. Do not start the phases below until Requirement V0.4 is available. The order avoids a second copy of student or academic data.

## Recommended order

1. **Confirm V0.4 scope.** Record the supplied rules in `docs/REQUIREMENTS.md`, including anything still undecided. Do not fill gaps with assumed hour, pricing, or permission policies.
2. **Shared academic repository.** Move courses, enrollments, sessions, and attendance behind one repository and one provider. Seed it once. Keep `ssms.students.v1` unchanged. Profile tabs and any future schedule or course page must read this store.
3. **Safe migration.** Version new keys. If a stored payload fails validation, keep the raw value and surface an error. Do not replace it with seed data. The current student reader does replace an invalid `ssms.students.v1` payload; do not copy that behavior for new stores, and do not change the student key’s shape without a reader that preserves valid rows.
4. **Replace placeholders one route at a time.** Update `App.tsx` so only the route being built leaves the placeholder list. Leave the other `NAV_ITEMS` entries as placeholders.
5. **Wire profile tabs to the shared store.** Stop calling `getCurrentCourses`, `getCourseHistory`, `getSchedule`, and `getAttendance` from `academicRecords.ts` once the repository returns the same information.
6. **Reset policy.** Extend Settings only when every new store exists, and require the existing confirmation. State which keys are cleared.
7. **Verify.** `npm run build`, `npm run lint`, and a browser pass of student list, edit, profile, refresh, and reset.

## Files expected to change later

- `src/types/index.ts` only if V0.4 adds fields. Prefer new types over rewriting `Student`.
- `src/services/` and `src/context/` for the new source of truth.
- `src/data/academicRecords.ts` once nothing imports it.
- `src/components/students/StudentProfileTabs.tsx`
- `src/App.tsx`, `src/data/navigation.ts`, `src/pages/SettingsPage.tsx`
- New page and feature components under the existing `pages/` and `components/` folders.

Leave `studentRepository.ts` and `seedStudents.ts` alone unless a confirmed requirement changes a student field.

## Risks

- Replacing generated profile data with an empty store will make current course, schedule, and attendance tabs look broken. Seed the shared store before switching the tabs.
- Denormalized `courseName` and `instructor` strings will drift from student and course edits. New records should store ids and join at read time.
- Adding a required student field makes `isStudent` reject saved rows, and `getAll` then writes the seed over them.
- Role switching is a demo control. Building real permissions on top of it will be thrown away when authentication is real.
- `ClassSession` and `AttendanceRecord` cannot represent group classes or hour ledgers. Extending them in place can break the profile tab props.
- There is no automated test suite. Regression checks are build, lint, and the student flows above.

## Out of scope until specified

Supabase, real authentication, payment gateways, parent accounts, price display, and modules that V0.4 does not name.
