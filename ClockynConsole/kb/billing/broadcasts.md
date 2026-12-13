---
title: Broadcasts: send a marketing message to the app
summary: How to write a broadcast (picture and link optional), pick who gets it with filters, send it now or schedule it in Indian time, follow read and unread counts, edit, cancel or delete it.
category: Billing & growth
audience: operator
tags: broadcast, marketing, export, excel, pdf, report, notification, push, offer, new year, announcement, filters, audience, schedule, read, unread, edit, delete, recipients
page: broadcasts.html
updated: 2026-12-13
related: referrals-c2c, subscriptions-and-plans, live-chat, roles-and-permissions
---

A broadcast is one marketing message that Clockyn sends to its clients: new year wishes, a new offer, or "we are now on Instagram, join us". It reaches each person in two ways: as a message in the **Offers & Updates** inbox inside the app, and as a push notification on the phone. It is not the same thing as an Announcement, which an organization's admin sends to their own staff.

The page has two tabs: **Compose** and **Sent & scheduled**.

## Write the message
1. Open **Broadcasts** in the sidebar and stay on **Compose**.
2. Enter the **Title** (up to 100 characters) and the **Message** (up to 1000). The counters show how much is left. The push notification shows only the first 180 characters of the message; the full text is in the app inbox.
3. Optional: **Choose picture** (PNG, JPEG, WebP or GIF, up to 5 MB). A preview appears, and **Remove picture** takes it away.
4. Optional: a **Link** that starts with https:// and the **Button text** shown on the button inside the message. The link never opens by itself.

The phone on the right shows how the notification and the in-app message will look.

## Choose who gets it
**Send to** decides which people in each organization receive it: **Admins only** (the owner), **Admins + managers**, or **Everyone** (staff too).

Then narrow the organizations with **Filters**. They are grouped as Location, Plan & billing, Activity, Company profile, Device & app and Advanced. A small number on a group header shows how many filters are set in it, and the line above the groups sums them up, for example "Tamil Nadu · Trial active · registered in last 30 days". **Clear all filters** starts again.

The three Location lists are linked. Picking "All" in State makes District and Pincode "All" and locks them. Changing State resets District and Pincode, and District only lists districts of the chosen states. "Not provided" selects clients that left the field empty at registration.

The **Who will get this** card counts the audience live: organizations, recipients, how many have a device (push) and how many only see it in the inbox, split by role and platform, with a few example organization names. If it says nobody matches, loosen a filter; Send stays disabled.

## Send now or schedule
Under **Delivery** choose **Send now**, or **Schedule for later** and pick a date and time in Indian time (IST). A time in the past is refused. Click **Send now** or **Schedule**, check the numbers in the confirm window and confirm. The page then moves to **Sent & scheduled**.

## Follow it, edit it, cancel it, delete it
Each row shows the status (Scheduled, Sending, Sent, Missed or Cancelled), the audience, the time, the recipients, how many read it and how many have not (with a read-rate bar), and how many pushes failed or had no device. While something is Sending the list refreshes by itself. A Missed broadcast was more than 6 hours late and was not sent.

- **View recipients** lists the people, with tabs All, Read, Unread, Failed and No device, a search box and paging.
- **Export** (on every message that has recipients) downloads one file as **Excel (.xlsx)** or **PDF**. It holds the message (title, text, link, who it was sent to), the filters that were used, the result counts (recipients, read, unread, read rate, sent, failed, no device) and every recipient with company, name, role, mobile, e-mail, notification status, and read or unread with the time. The Excel file also has separate Read and Unread sheets. The PDF cannot draw emoji or non-Latin letters (they show as ?); the Excel file keeps the full text. The file is built in your browser, so a very long list can take a moment.
- **Edit** opens the message in Compose. If it was already sent, saving sends the notification again to the same people and marks it unread for them; the audience cannot change. A scheduled, missed or cancelled message can change everything and be sent now or scheduled again.
- **Cancel schedule** stops a scheduled message. It stays in the list as Cancelled.
- **Delete** removes it from the list and from the app inbox. A notification that has already reached a phone cannot be taken back.

## What can go wrong
- **The State, District or Pincode list stays disabled**: the lists could not be loaded. Use **Try again** in the red line above the filters.
- **Send is disabled**: nobody matches the filters, or a filter value is not valid (the field is marked).
- **The picture is refused**: only PNG, JPEG, WebP or GIF up to 5 MB are accepted.
- **The server refuses the broadcast**: its reason is shown in the confirm window, which stays open for another try.
- **Edit is disabled**: the broadcast is being sent. Try again when the badge says Sent.
- **You are sent to the login page**: the session expired. Sign in again; the draft is not kept.

## Common questions
### Do people with no device get the message?
Yes, in the Offers & Updates inbox in the app. They just get no push.

### Can I change who gets a message after it was sent?
No. An edit goes to the same people. Send a new broadcast for another audience.

### Does an edit count as a new message?
It sends the notification again and marks the message unread, so the read counts start from zero. The row says how many times it was sent.

### Which time zone is used?
You enter Indian time. The page converts it to UTC for the server.

### Why does the number change between the preview and the send?
The audience is worked out again at the moment of sending, so new sign-ups or device changes can move it slightly.
