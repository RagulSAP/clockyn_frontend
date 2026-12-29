---
title: Account deletion requests (review and delete an owner's account)
summary: How a company owner asks for deletion in the app, how an operator handles the request in the console, what the deletion removes for good, and a checklist to run first.
category: Operations
audience: operator
tags: account deletion, delete account, deletion request, privacy, data removal, right to erasure, owner, type the organisation name, anonymise, retention, irreversible
page: delete_account.html
updated: 2026-12-29
related: users, organizations, roles-and-permissions, troubleshooting, security-settings
---

An account deletion request is a company owner asking Clockyn to erase their account and all company data. The owner sends it from the app. It then waits in the console, on the Account Deletion Requests page, until an operator deletes the account. Any operator can do this, and each deletion is confirmed by typing the organisation's name.

> **Warning** Deleting an account is permanent. The console has no undo and no recycle bin. Run the checklist below before every deletion.

## How the owner sends a request

1. In the Clockyn app, the owner opens **More options**, then the **Privacy Policy** page, and taps **Request Account Deletion**.
2. The app asks them to confirm: "Your deletion request will be sent to the admin. Once reviewed, all your data will be permanently deleted."
3. The app shows "Deletion request submitted. An admin will process it." and signs the owner out a moment later.

Only the owner can send a request for their own account. If a request is already waiting, sending it again changes nothing; the owner is told it was already submitted. The request itself only adds a pending line to the list. Nothing is removed until an operator deletes it.

## Where you see requests

- **Users page:** a red badge on the "Account deletion requests" row shows the count, and the Users item in the left menu shows the same number.
- **Account Deletion Requests page** (open it from that row): the table "Pending deletion requests" has Organization, Mobile, Email, Requested At and an action button **Delete Account**. Only pending requests are listed. The newest request is at the top, even though the page subtitle says oldest are handled first.

There is no Reject button and no way to mark a request as declined or on hold. A request leaves the list only when its account is deleted.

## Delete an account

Who can do this: any operator. Only an account that has a pending request in the list can be deleted here.

1. On the requests page, click **Delete Account** in the row.
2. In the "Confirm account deletion" dialog, type the organisation's name exactly as shown in the dialog. The **Delete Account** button stays off until it matches. Spaces at the ends and doubled spaces are ignored, capital letters are not. If a request has no organisation name on record, you type DELETE instead.
3. Click **Delete Account** (or press Enter). The console deletes the account.
4. You see "Account deleted" and the list reloads without that row.

After the deletion, the owner's and every staff member's and manager's sign-in stops working. Their apps are signed out the next time they open the app or load anything, so a phone that is switched off or offline signs out when it next connects.

## What is deleted

By default the backend does a **hard delete**. For each company owned by the requester it removes:

- all the company's staff and managers, with their attendance, payroll and pay slips, travel and odometer records, requests and leave dates, wages and incentives, and manager permissions;
- the company's leads, shifts, holidays, activity log, additional company details, departments and branches, and the company record itself;
- the owner's own user record and additional details;
- the company's Refer & Earn data: its referral code (so the code stops working) and every reward it holds. A reward that was waiting for this company's first payment is voided. A friend's reward that was already earned is kept, and so are the promoter (B2C) referral records, because they carry the promoter's commission.

Afterwards the pending request is marked as deleted, and the stored face data of the owner and staff is removed (a best-effort step; failures are only logged). Orders, payments, invoices and subscription records are not in the deletion list, so billing history stays.

A maintainer can switch the backend to **anonymise** mode (setting ACCOUNT_DELETE_ANONYMISE, off by default). In that mode rows stay but personal data is blanked: users become "Deleted user" with placeholder phone and email, the company becomes "Deleted company", leads lose their customer contact details, and punch photos and face data are removed. Billing records stay untouched. The company's referral code and rewards are deleted in this mode too, so an anonymised company cannot remain a valid referrer. Ask a maintainer which mode is on before you describe it to a customer.

## Staff removed by a company admin

When a company admin removes a staff member in the app, the person is only marked deleted at first. After a retention period (30 days by default) a backend purge removes them, or anonymises them if they have payroll history. A super admin starts that purge through the backend; the console has no button for it.

## Checklist before you delete

1. The request really came from the owner. Compare the Mobile and Email with the company on [Organizations](kb:organizations).
2. The company has no open billing question, refund or invoice request. Billing records stay, but you cannot reconstruct company data later.
3. The owner knows the data cannot be restored, and you have noted any legal or finance record you must keep.
4. You are deleting the right row: check the organization name, mobile and email in the row.

## What can go wrong

- **"The name does not match":** type the organisation name exactly as it appears in the dialog. Copy it from the row if the name has unusual spacing or symbols.
- **"No pending deletion request for this account":** the request was already processed, or the row is out of date. Reload the page.
- **"Deletion failed." or "Failed to delete account":** the deletion is done in one transaction, so nothing was removed. Try once more and tell a maintainer if it repeats.
- **You are signed out with "session expired" when you press Delete Account:** this was a bug in older versions. The page called an app route that only accepts the owner's own token, and the console signs out on any 401. The page now uses an operator route. If you still see it, tell a maintainer.

## Common questions

### Can I reject a request or put it on hold?
Not in the console. A request stays in the list until the account is deleted.

### What does the owner see after requesting?
The app confirms the request and signs them out. The company data stays in place until you delete it.

### Does deleting remove invoices and payments?
No. Orders, payments, invoices and subscriptions are not part of the deletion.

### Why is the newest request at the top?
The list is sorted newest first. The subtitle that says oldest first does not match.

### Can the console restore a deleted account?
No. Only a database backup could, and that needs a maintainer.
