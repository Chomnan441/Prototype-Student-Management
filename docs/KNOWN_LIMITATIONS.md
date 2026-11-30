# Known limitations

Review date: 30 November 2026. The prototype is an internal staff demo that runs in one browser. It is not production-ready.

## Production boundaries

- Sign-in is simulated. The browser stores a staff id in `ssms.session.v1`. There is no password, server session, lockout, or audit of who is actually at the keyboard.
- Anyone who can open the browser can read or edit `ssms.domain.v1`. Permission checks run in the page. They do not protect the stored JSON.
- Records do not sync between browsers or staff members. Refresh keeps data only on that browser.
- There is no backup, migration runner, or row-level access policy.
- Demo accounts and sample prices are fictional. They must not be copied into a live school database as real rates.
- PDFs are generated in the browser from a prototype layout. The school has not approved the template, the parent status labels, or a stored signature.
- The receipt header can change when the current logo changes, because a receipt does not store an image.
- Staff Availability is not a feature. The hidden `/availability` route only says the feature is later.
- There is no parent account, student login, payment gateway, or bank reconciliation.

## Business decisions still open

- Present, Late, and Cancelled have no confirmed hour group. A recalculation does not turn them into main hours.
- A course that reaches its target after the expiry date becomes Completed. The school has not said whether it should stay Expired.
- Finalized learning after expiry is still allocated. Whether that learning should be blocked is open.
- A closed course keeps its closure note and can still receive overflow while it has room.
- Additional hours that are not linked to a course attach to the first course that still has main-hour room.
- The custom expired-course charge is stored with the reason, actor, and date. It is not posted onto an issued invoice by itself.
- Opening minutes add room. They are not completed learning. Course-progress openings are completed hours.
- How to divide one course's allocations across two invoices is open. Discount stacking is open. The price for a class with more than one teacher is open.
- Class capacity numbers are references. They do not block a class.
- Notification thresholds of 120 remaining minutes and 30 days are prototype defaults.
- Restoring a soft-deleted student is implemented as an admin action and is still marked as proposed.
- Recording a payment and cancelling a receipt are configurable and stay off until an admin grants them.

## What an older browser snapshot may still contain

A snapshot saved before this review can still hold archived enrollment rows from the removed static catalog. The current screens do not read them, and a new snapshot does not create them. Reset Demo Data replaces the shared snapshot with the fresh seed. It does not delete the older student archive key `ssms.students.v1`.

## Suggested Supabase steps

Do these only when the school asks for a server. Do not treat them as part of this prototype.

1. Keep the domain functions that calculate hours, expiry, prices, and billing. Replace `KeyValueStore` with a server repository that reads and writes the same snapshot shape, or with tables that map one-to-one onto those arrays.
2. Add real authentication and store the staff role and permissions in the database. Remove the demo account switch.
3. Put permission checks in the database policies as well as in `assertCan`, so a direct API call cannot skip the page.
4. Stop storing the whole snapshot in the browser. Keep issued invoice and receipt rows immutable. A correction should add a flag or a replacement, not update the issued row.
5. Decide the open business rules above before importing school data. Sample prices and fictional students must not be migrated as live records.
6. Add a migration that leaves an unreadable old payload in place and reports it, matching the current rule that invalid stored data is not replaced with seed data.
