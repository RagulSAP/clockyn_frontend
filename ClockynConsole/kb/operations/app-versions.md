---
title: App versions: record each release and control the update modal
summary: How to record a new Android or iPhone release, what forced update and the minimum supported version do to users, what the store link warning means, and how the version history works.
category: Operations
audience: operator
tags: app versions, release, update, update modal, force update, forced update, minimum supported, min supported, store link, android, iphone, ios, play store, app store, version history, rollback, roll back, app id, release management
page: app_versions.html
updated: 2026-12-24
related: growth, clickstream, roles-and-permissions, broadcasts, daily-checklist
---

The App versions page tells the Clockyn app which version is the newest in the stores. When a person opens an older version, the app shows an **update message**. You record every release here, so the page is also the history of all the apps you published. Any operator can read it. Only a **super admin** can add a version or edit the current one.

## What the page does and does not do
It does **not** look at the Play Store or the App Store. The app asks Clockyn for the newest version, and the answer is what you recorded here. Record nothing and users never see an update message.

The **app id** and the **store links** are server settings that the Console does not edit: `APP_ID`, `ANDROID_STORE_URL` and `IOS_STORE_URL`. A developer changes them on the server.

## The two Current version cards
One card for **Android** and one for **iPhone**. Each shows the **version**, the **Minimum supported** version, a **Forced update** badge when the update cannot be skipped, the **message**, and **Set by** with the date in India time. A card says **No version recorded** until you add the first version.

## When to add a version
Add it **after the new build is live in the store**. If you record it earlier, people are asked to update to a build the store does not offer yet.

The number must match what the app reports. If the app says 1.0.2 and you record 1.0.3, everyone on 1.0.2 is asked to update.

## How to add a version
1. Open **App versions** in the **Management** group of the menu.
2. Type the **Version**, for example `1.0.3`: numbers separated by dots.
3. Tick **Android**, **iPhone** or both (both are ticked at the start).
4. Leave **Minimum supported** empty to keep the current one, or type a number.
5. Tick **Force update** only if people must update before they can use the app.
6. Add a short **Message** if you like (500 characters at most).
7. Press **Add version**, read the box that appears and confirm.

The new version becomes current and the one it replaces stays in the history as **Replaced**. Saving for both phone types is all or nothing: if one is refused, neither is saved.

## What forced update and the minimum do
| Setting | A user on an older version |
|---|---|
| Neither | Sees the update message and can tap **Later**. |
| **Force update** | Is blocked until they update. No **Later** button. |
| **Minimum supported** | Every user below that number is blocked until they update, even without Force update. |

The confirm box says this in plain words before anything is saved. Use both settings with care: a forced update stops people clocking in until the new build is installed.

## Edit current
**Edit current** on a card changes the minimum, the force setting or the message of the current version without adding a new one. A change that blocks users asks you to confirm. Turning Force update off, or changing only the message, saves at once. A replaced version cannot be edited. Add a new version instead.

## The store link
Under the cards the page lists the store link that **Update now** opens for each phone type. A long link is shortened and shows in full when you hold the mouse over it. **Not set: the Update now button will do nothing** means the server has no link. Ask a developer to set `ANDROID_STORE_URL` or `IOS_STORE_URL`.

## History
Every version you recorded, newest first: version, phone type, **Current** or **Replaced**, minimum, forced or not, message, who added it and when. **Platform** narrows the list. **Export** gives **Export Excel** and **Export PDF** of what is on screen, named `Clockyn_App_versions_` and today's India date.

## Rolling back
You can record a version **lower** than the current one, for example to put an older build back. The server refuses it first and says so, and **Allow a lower version (roll back)** appears. Tick it and add the version again. People who already updated stay on their higher version.

## What can go wrong
- **"version … is already the current version".** Choose a new number or edit the current one.
- **"version … is lower than the current".** See Rolling back.
- **"min_supported must not be higher than the version".** The minimum cannot exceed the new version.
- **"The version could not be saved".** Nothing was saved. Try again and tell a developer if it repeats.
- **The list could not be loaded.** Press **Try again**. The Add version form still works.
- **"Only the main admin can add versions".** Your account is a Staff operator. Ask a super admin.
- **Users see no update message.** The version must be higher than theirs and the store link must be set. The app checks at start and when it comes back to the foreground, at most every 10 minutes.

## Common questions
### Do I have to add a version every time I publish?
Yes. Nothing records it for you. If you forget, users never see the update message for the new build.

### What is the difference between Force update and Minimum supported?
Force update blocks users below the version you are recording. Minimum supported blocks every user below the number you type, whatever the newest version is. Use it when old builds must stop working, for example after a server change.

### Why does Update now do nothing on iPhone?
The server has no iPhone store link and the page shows **Not set**. Ask a developer to set `IOS_STORE_URL`.

### Where do I change the app id or the store links?
Not here. They are the server settings `APP_ID`, `ANDROID_STORE_URL` and `IOS_STORE_URL`.

### Can a Staff operator see the history?
Yes, and export it. Only a super admin can add or edit.
