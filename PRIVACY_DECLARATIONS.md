# Privacy declarations checklist (Meta ads and tracking)

Last updated 2026-12-30. Based on what the code collects after the Meta tracking fixes. **Answers are drafts for your legal/privacy owner to confirm**: this is not legal advice. Anything checked against a store's own form is marked TO CONFIRM.

## A. What the code actually collects and sends

| Data | Where it goes | When | Notes |
|---|---|---|---|
| Advertising ID: Android GAID, iOS IDFA | Meta (by the Meta SDK and by our server) and **our server** (`meta_identity.madid`) | Android: only when ad personalisation is on (the OS returns nothing when it is off). iOS: **only after the user taps Allow** on the tracking prompt; never when denied. | Never hashed (Meta's rule). Not kept on the phone. Refreshed on each login; if the user later opts out, the next login clears it on the server. |
| Install ID (Meta SDK anonymous id, or a random UUID kept in the keychain) | Meta, our server | Each login | Not derived from personal data. |
| Device info: platform, OS version, device model, locale, timezone, screen size/density, free and total storage (**Android only**), app version | Our server, then Meta as `extinfo` | Each login | Needed by Meta's app-events API. iOS sends no storage values. |
| Tracking answer (ATT / ad personalisation) | Our server, Meta | Each login | Sent as `advertiser_tracking_enabled`. |
| Hashed company / user id (SHA-256) as `external_id` | Meta | Each server event | Pseudonymous; the hash is one-way. |
| Event facts: registration done, 3 staff reached, first punch-in, trial started, staff added (staff **count** only) | Meta | At the event | No names, emails, phone numbers or company names. |
| Purchase: amount without GST (rupees), currency INR, plan name, mode, Razorpay order id | Meta | After a paid plan | Server-side only. |
| Email, phone | **Not sent** | | Only if `META_CAPI_SEND_PII=1`, which is off. Keep it off, or update every declaration below first. |
| Carrier, CPU cores | **Not collected** | | No reliable API in the managed Expo workflow. |

Deletion: the account-deletion flow deletes the user's `meta_identity` row (`core_functions/data_lifecycle.py`). Data already sent to Meta is governed by Meta's retention; a deletion request to Meta is separate. **TO CONFIRM** that the privacy policy says so.

## B. Privacy policy clauses to include (wording for your counsel)

1. **Meta SDK:** "Our app uses the Meta (Facebook) SDK and Meta's Conversions API to measure app installs and in-app actions that result from our ads on Facebook and Instagram, and to show our ads to people who may be interested."
2. **Advertising ID:** "With your permission (iOS: App Tracking Transparency; Android: ad personalisation setting) we read your device's advertising ID and share it with Meta and keep a copy on our servers to attribute installs and actions to our ads. You can withdraw this at any time in your device settings (iOS: Settings > Privacy & Security > Tracking; Android: Settings > Privacy > Ads)."
3. **Device information sent to our server:** "We collect device details (model, operating system and app version, language and time zone, screen size and, on Android, storage size) and an app-install identifier, and share them with Meta for ad measurement."
4. **Hashed identifiers:** "We share a one-way hashed (SHA-256) identifier of your account or company with Meta. We do not send your name, email address, phone number or company name to Meta for advertising."
5. **Purchases:** "When a paid plan is activated we tell Meta the plan, the amount and the currency (no payment card details)."
6. **Retention and deletion:** state how long the identifier row is kept, that it is deleted with the account, and how to ask Meta to delete its copy.
7. **Controller / contact / your rights** as your regional law needs (India: DPDP Act).

Status of the live policy: **TO CONFIRM** (the app shows the link from env `EXPO_PUBLIC_PRIVACY_POLICY_URL`).

## C. Google Play Data Safety

Declare under **Data collected** and **Data shared** (Meta is a third party for advertising):

| Play data type | Collected | Shared | Purposes | Optional? |
|---|---|---|---|---|
| Device or other IDs (advertising ID, app-install ID) | Yes | **Yes** (Meta) | Advertising or marketing; Analytics | Advertising ID: user can turn it off in Android settings |
| App info and performance / device details (model, OS version, screen, storage) | Yes | Yes (Meta) | Analytics; Advertising or marketing | No dedicated Play category for device model; TO CONFIRM where Play expects it (usually "Device or other IDs" or "Diagnostics") |
| Financial info: Purchase history (plan, amount) | Yes | Yes (Meta) | Advertising or marketing; Analytics | No |
| App activity: In-app actions (registration, staff added, first punch-in) | Yes | Yes (Meta) | Analytics; Advertising or marketing | No |

Also set: data is **encrypted in transit** = Yes; users **can request deletion** = Yes (link/process). Meta publishes the data its SDK collects for this form: follow Meta's own Data Safety guidance for the Facebook SDK and make the two agree. **TO CONFIRM** in Play Console (App content > Data safety). Android also needs the Advertising ID declaration (App content) = Yes, uses advertising ID for advertising; the app already declares `com.google.android.gms.permission.AD_ID` when the build has Meta.

## D. Apple App Store privacy labels (App Privacy)

| Apple data type | Linked to identity | Used for tracking | Purposes |
|---|---|---|---|
| Identifiers > **Device ID** | **Yes** | **Yes** | Third-Party Advertising; Developer's Advertising or Marketing; Analytics |
| Purchases > **Purchase History** | Yes | Yes | Third-Party Advertising; Analytics |
| Usage Data > **Product Interaction** (registration, staff added, first punch-in, trial) | Yes | Yes | Third-Party Advertising; Analytics |
| Usage Data > **Advertising Data** | Yes | Yes | Third-Party Advertising |

The first row matches your planned answer. The other rows follow from the Purchase event and the in-app events sent to Meta: **TO CONFIRM** whether you want them listed (Apple expects every data type sent to an ad network to be declared). Because the answer is "tracking = Yes", the App Tracking Transparency prompt is required, and it is implemented.

Other App Store items:
- `NSUserTrackingUsageDescription`: "Allow Clockyn to use your advertising identifier to show you relevant ads on Facebook and Instagram." (set in `app.config.ts`).
- **Privacy manifest (`PrivacyInfo.xcprivacy`):** the Facebook SDK pod ships its own (tracking domains and its required-reason API declarations). The app adds `NSPrivacyTracking = true` and a Device ID entry (linked, tracking; third-party advertising, developer advertising, analytics) through `ios.privacyManifests` in `app.config.ts` (only for builds with Meta). Expo modules (`expo-file-system`, `expo-device`, ...) ship their own manifests. The app itself does **not** read iOS disk-space values for Meta, because Apple's allowed reasons for that API do not cover sending it to an ad network. **TO CONFIRM** after the first iOS build: open the built `.ipa` privacy report in Xcode (Product > Generate Privacy Report) and check there is no missing required-reason declaration.
- **ITMS-91064 fix (2026-12-31):** the app-level manifest now sets `NSPrivacyTracking = true` and `NSPrivacyTrackingDomains = [ep1.facebook.com]` explicitly, matching the Facebook SDK's own manifests and the App Store labels (Device ID, tracking Yes). Rule to keep: any manifest with a non-empty tracking-domain list must have `NSPrivacyTracking = true`. The exact manifest Apple objected to is not identified yet; see `META_ADS_SETUP.md` section 4 for the check to run on the built `.ipa`.
- App Review notes: say the tracking prompt appears after sign-in, explain why, and that the app works the same if the user declines.

## E. If something changes

Adding email/phone hashing (`META_CAPI_SEND_PII=1`), a new device field, or a new event parameter changes sections A to D: update this file in the same change.
