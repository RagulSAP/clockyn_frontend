---
title: Register, deactivate, activate and delete organizations
summary: How to register a company on its owner's behalf and how to deactivate, reactivate, soft delete, restore or hard delete a company from the Organizations page, including what each action really does.
category: Operations
audience: operator
tags: register company, add organization, deactivate, activate, delete organization, soft delete, hard delete, restore, deleted tab, switch off company, reactivate, edit company, otp, delete permanently, type the organization name, remove company
page: organizations.html
updated: 2026-12-30
related: organizations, account-deletion-requests, roles-and-permissions, users
---

These are the actions that change a company from the Organizations page: register one for a customer, switch it off or on, delete it (softly or for good) and restore it. Any operator can do all of them; none is limited to super admins. Reading the list, filtering and exporting are in [Organizations](kb:organizations).

## Register a company on someone's behalf

Who can do this: any operator. Use it when a customer cannot register in the app.

1. Click **Add organization**.
2. Fill Company name and Company address (required), and optionally state, district, pincode and GST number.
3. Under Contact, enter the Mobile number and click **Get OTP**; the code goes to that number. Enter it and click **Verify**. Do the same for the Email ID. Both must show Verified.
4. Under Structure, enter at least one Branch (use **Add branch** for more). Departments are optional; if you add none, the department "General" is created.
5. Optionally upload a logo, or open **Add more details** for PAN, website, CIN, TAN, MSME and business category.
6. Click **Register Organization**. The list reloads.

The company name is also used as the owner's name on the new account.

## Deactivate or activate a company

Who can do this: any operator. You are asked to confirm in a dialog, and the button uses your signed-in email as the "changed by" name.

1. Find the row and click **Deactivate** (or **Activate**).
2. Read the dialog and click **Deactivate** (or **Activate**) to confirm. Errors show in the dialog, and a green message confirms the change.

Deactivate marks the company and all of its users inactive. Managers and employees who are signed in are signed out. Each change is recorded with the operator's email.

> **Warning** **Activate** switches on every user of the company and its owner, including people who were switched off or removed earlier. Check with the customer before reactivating a company that had staff removed.

## Delete a company

Who can do this: any operator. **Delete** offers two choices and asks you to type the company's name.

1. Click **Delete** on the row.
2. In the "Delete organization" dialog, pick **Soft delete** (the default) or **Hard delete**.
3. Type the organization name exactly as shown. The button stays off until it matches. If a company has no name on record, you type DELETE instead.
4. Click the button (or press Enter). The company leaves the list.

**Soft delete** hides the company and signs everyone in it out, but removes nothing. The company moves to the **Deleted** tab, where you can see its details and restore it. Its owner and staff cannot sign in while it is deleted. If the owner has other active companies, the owner can still use those.

> **Warning** **Hard delete** is permanent and removes everything of the company: its staff and managers, attendance, payroll, requests, leads, shifts, subscription, orders, payments, invoices, milestones and the company record itself. Everyone in it is signed out and cannot sign in again. If the owner has no other company, the owner's own login is deleted as well. If the owner has several companies, only this one is deleted and the owner and the others stay. It does not depend on the anonymise setting. Because invoices go too, check your own record keeping rules first. If you are unsure, use **Soft delete** or **Deactivate**.

## Deleted tab: see and restore soft-deleted companies

Who can do this: any operator. Open the **Deleted** tab above the table; its badge shows how many companies are in it. Each row shows the company, its owner contact, location, last plan, staff count, how much it paid in total and when and by whom it was deleted. The search box at the top filters this tab too.

- **Restore** (confirm in the dialog) puts the company back in the Organizations list as active. The owner and the staff that the soft delete switched off can sign in again. Staff the owner had removed earlier stay removed. Staff who were switched off one by one before the deletion come back active as well, the same as Activate, so switch them off again if needed.
- **Delete** on a row is the hard delete (permanent). It asks for the company's name too.

A deleted company cannot be activated or deactivated until you restore it. Its owner's mobile number and email stay in use, so the same person cannot register a new company with them until you restore or hard delete the old one.

## Edit company details

The backend can update a company's name, address, GST, state, district, pincode and the owner's mobile and email, and the page contains an Edit dialog. At the moment no button on the page opens that dialog, so editing is not available from the console. Ask a maintainer if a customer needs a correction.

## What can go wrong

- **Get OTP says failed:** the mobile must be 10 digits and the email must contain "@"; otherwise the backend message is shown. This is for registering a company, not for deleting.
- **"The name does not match":** type the organization name exactly as it appears in the dialog.
- **A company "deleted" by an older version is still listed, switched off:** before 2026-12-29 Delete only deactivated the company. It is still in the main list as inactive. Use **Delete** on it and choose Hard delete to remove it.
- **Restore says "This organization is not deleted":** someone already restored it. Press Refresh.
- **A reactivated company has staff back that you removed:** Activate switches on every user; see the Activate warning above.

## Common questions

### Does deactivating stop billing?
No. It only changes user and company status. The subscription is untouched.

### Can I see which operator deactivated a company?
Each change is stored with the operator's email (first 20 characters). It is not shown in the console.

### Can I undo a delete?
A soft delete, yes: open the Deleted tab and press **Restore**. A hard delete, no. It erases the company's rows, and only a database backup can bring it back, which needs a maintainer.

### What is the difference between Deactivate and Soft delete?
Both switch the company off and keep all data. Deactivate keeps the company in the main list so you can reactivate it quickly. Soft delete moves it out of the list and out of the dashboard counts, into the Deleted tab.

### Why can I not edit a company's name or address?
The Edit dialog exists but no button opens it yet. Ask a maintainer to make the correction.

### A customer cannot register in the app. What can I do?
Register the company for them with **Add organization**, as described above, then tell them to sign in with the same mobile number or email.
