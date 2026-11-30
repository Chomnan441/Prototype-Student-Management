# Requirements baseline

The Phase 11 review is in `docs/TEST_REPORT.md`, `docs/REQUIREMENT_TRACEABILITY.md`, and `docs/KNOWN_LIMITATIONS.md`. Those files describe the prototype after the later phases. The audit below remains the 30 November baseline and still lists items that were open on that date.



Audit date: 30 November 2026. Source commit: `feat: add interactive student management prototype` on `main`. This document records what the prototype does today and which rules are still unconfirmed. It does not add product scope.

The audit prompt named “Requirement V0.4” but did not include a V0.4 feature specification. Until that specification is supplied, the items in **Unresolved** stay open. Do not treat them as confirmed business rules.

## Confirmed by the current prototype

The application is an internal staff portal. There is no student login, parent login, payment gateway, or server API.

Working behavior:

- Simulated sign-in. The browser stores a staff id only. There is no password, and the sign-in page says this is not production security. Demo accounts: admin Kittisak Wongchai, staff Pimchanok Saelim, staff Siriporn Maneerat (receipt permission), and pending staff Anuwat Chaidee. Staff can register themselves as pending staff, never as admin. Pending, rejected, and disabled accounts cannot open student records. Only an admin can approve, reject, disable, or enable staff, and grant receipt permissions. The header demo switch is labeled as a development switch between the admin and the normal staff account.
- Student list for 32 fictional students (25 active, 7 inactive). The roster shows nickname plus first name. Surname stays on the personal record and is searchable. Student codes use a configurable prefix and sequence. The seed includes `P5468001` and `P5469058`; the next generated code is `P5469059`, then `P5469060`. The prefix digits are not assigned a meaning. Internal ids are UUIDs. New students can be created with the next code, or an existing student can be entered with a manual code and optional course, hour, and balance facts. Blank historical facts stay unknown. Soft delete keeps financial records. Restoring a deleted student is a proposed admin action, not a confirmed rule.
- Admin dashboard at `/admin`, limited to an active admin. It configures staff, subjects, attendance statuses, sample prices, rate versions, discounts, and system settings in the shared domain snapshot. Staff cannot open it or save those settings. Math and Math Adv. are separate subjects. Math Online is not a subject. Online and On-site are learning modes and use the same rate. Attendance Group 1 counts toward main hours, Group 2 is charged separately and does not complete the main course, and Group 3 including Absent is free and does not deduct main hours. Substitution is not offered for a new record. A course keeps the rate version it started with. A new Pri. G. override starts on a later session and does not rewrite recorded prices. Default course length is 20 hours, the choices are 10, 20, 30, and 40, and expiry is 5 calendar months. Sample prices are demonstration values.
- Student profile with Overview, Current Courses, Schedule, Attendance, and Course History tabs.
- Student create, edit, and status changes persist in this browser under `ssms.students.v1` and survive refresh.
- Settings can reset student records to the seed after confirmation.
- Weekly Schedule at `/schedule` plans classes for Monday to Sunday, in a calendar or a table. One class can hold several students, subjects, and teachers, with different learning times. Overlap does not stop the save. Finalizing a class on or after its date sends completed learning into the course hour engine. A future class stays planned. Course Management at `/courses` lists each course for a student and subject. Main hours come from finalized Group 1 learning records and are split across sequential courses. Group 2 hours stay off the main target. Absence does not reduce main hours. A planned course has no expiry until the first countable learning date. Expiry is five calendar months after that date. An expired incomplete course asks an admin for a custom final charge and does not automatically charge the full course. Weekly Schedule and Staff Availability still render placeholders. Receipt Management is implemented.

## Constraints for later implementation

- Extend this project. Do not recreate it or replace Student Management.
- Keep the current light dashboard, layout, and shared UI components.
- Keep TypeScript strict. Do not add unnecessary `any`.
- Put business logic in services and repositories, not in presentation components.
- One shared state and repository is the source of truth. Do not give each page its own mock copy.
- New create, update, and delete flows must persist after refresh.
- Use synthetic data only. Do not store real student information.
- Supabase is a later stage. Do not add it in the next implementation phase.
- Authentication stays simulated and must be labeled as simulated.
- Staff may view students, schedules, and financial information, create students, manage their own learning records and schedules, edit their own historical learning records, and delete students and courses. They cannot edit another teacher's schedule or learning record. A shared session stays protected from the other teacher. Admins manage all records, staff accounts, pricing, and settings.
- Receipt issuing is a confirmed extra permission. Recording a payment and cancelling a receipt are proposed configurable permissions and stay off unless an admin grants them.
- Do not hardcode prices in UI components.
- Do not add payment gateways or parent accounts.
- Do not add unrelated features.
- Preserve current student behavior where possible.
- Never silently overwrite stored data during a schema change.
- Run `npm run build` and `npm run lint` after each implementation phase.

## Unresolved

These are visible gaps. They are not confirmed requirements.

- The contents of Requirement V0.4 were not attached to this audit.
- The student profile reads the shared domain snapshot. Legacy enrollment rows remain stored and are not shown. Remaining sessions are not converted into hours.
- Phase 01 stores purchased and used learning time as integer minutes on sequential courses, and keeps legacy `remainingSessions` as a session count. No client rule says the legacy count should be converted, so it is not converted.
- Course lifecycle names and learning-mode names used in the snapshot are prototype labels, not a confirmed vocabulary.
- Attendance statuses in the type model are `present`, `absent`, `late`, and `cancelled`. Whether `late` remains is unconfirmed. Phase 04 keeps Present, Late, and Cancelled without assigning them a rate group. Confirmed groups are Group 1 Confirmed, Make-up class, and Extra; Group 2 Collab, Add, and Special; Group 3 Absent. The multiple-teacher price rule is configurable but unconfirmed. Class capacity numbers are references, not limits. The issuer title is not confirmed. No Check column exists in the current screens. No Substitution status is stored in the seed.
- There is no price, package, receipt, room, or staff-availability model.
- Phase 05 leaves these course rules unresolved. A course that reaches its target after the expiry date becomes Completed rather than staying Expired. Finalized learning after expiry is still allocated; the school has not said whether that learning should be blocked. A closed course keeps its closure record and can still receive overflow while it has room. Additional hours with no linked course attach to the first course that still has main-hour room. The custom expired-course charge is stored with the reason, actor, and date, and it is not posted to an invoice or receipt. Present, Late, and Cancelled still have no rate group, so a recalculation does not turn them into main hours. Opening balance minutes add room and are not completed learning. Course progress openings are completed hours.
- Permission differences between admin and staff are not enforced. Both roles can manage every student.
- Only two demo users exist. A larger staff roster is not specified here.
- Reset Demo Data replaces `ssms.students.v1` only. Any future store needs an explicit reset decision.
