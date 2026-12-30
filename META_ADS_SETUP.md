# Clockyn: Meta Ads and Tracking Setup

Last updated: 2026-12-30. Built from the two repos (`clockyn_frontend`, `clockyn_backend`) and our work in this session.
Rules for this file: no secret values, no real users' advertising IDs. Anything that lives outside the code is marked **TO CONFIRM** with what to check.

Status legend: **DONE** = in code (not necessarily deployed), **DEPLOYED?** = I cannot see your environments, **TO CONFIRM** = check outside the code.

---

## 1. App stack

| Item | Value | Source |
|---|---|---|
| Framework | React Native 0.88.2 on Expo SDK 58 (`expo ^58.1.5`), expo-router, managed workflow (no `ios/` or `android/` folder in the repo; EAS Build generates them) | `package.json`, `app.config.ts` |
| Backend | FastAPI + psycopg2 + httpx, PostgreSQL | `clockyn_backend` |
| App version | 1.0.7 | `app.config.ts` |
| Android package | `com.clockyn.app` (default; overridable with env `APP_ID`) | `app.config.ts` |
| iOS bundle ID | `com.clockyn.app` (same `APP_ID`) | `app.config.ts` |
| Android store status | Live on Google Play per owner. **TO CONFIRM:** live version number and rollout % in Play Console. | |
| iOS store status | Not live. A build was being prepared on 2026-12-30. **TO CONFIRM:** App Store Connect build/review state. | |

---

## 2. Meta app

| Item | Value |
|---|---|
| Meta app name | **TO CONFIRM** (developers.facebook.com > My Apps) |
| Meta App ID | **TO CONFIRM** (Settings > Basic). It is the value of `META_APP_ID`; not stored in the repo. |
| Business portfolio | ID `1200817579087501` (seen in Meta's own assistant message on 2026-12-30). **TO CONFIRM:** the portfolio name (Business Settings > Business info). |
| Where the app reads the values | `app.config.ts` reads env `META_APP_ID` and `META_CLIENT_TOKEN` at **build time** and passes them to the `react-native-fbsdk-next` config plugin. Names are listed in `.env.example`. |
| Where they are set for builds | EAS environment variables per build profile (`eas.json` has none inline). **TO CONFIRM:** both exist for the `production` profile (and any profile you test with). |
| Behaviour if missing | `metaAdsConfigured` is false and the Meta SDK is **not built into the app at all**. A build made before the variables existed has no SDK. |
| Client token | A semi-public app identifier, still kept out of git (env only). **Never** put `META_ACCESS_TOKEN` (the server token) in the app or in git. |

---

## 3. Dataset / Events Manager

| Item | Value |
|---|---|
| Dataset name | "Clockyn" (as named in Meta's message on 2026-12-30) |
| Dataset (pixel) ID | `1255378567163160`. This is the `META_PIXEL_ID` the server posts to (`/{version}/{dataset_id}/events`). It is **not** the Meta App ID. |
| Status reported by Meta | 2026-12-30: "pixel inactive, never received any events". Expected, because no server event had been accepted by then (see section 7). |
| Is the Meta app linked to the dataset? | **TO CONFIRM:** Events Manager > the dataset > Data sources > Apps: the Clockyn app is listed, with Android and iOS platforms registered. |
| Access token env var | `META_ACCESS_TOKEN` (backend). System-user token with access to the dataset. Never printed or logged: `meta_capi.py` scrubs it from errors. |
| Where it is stored | **TO CONFIRM:** ECS Secrets Manager / SSM secret (recommended) vs plain ECS env var. |
| Meta's "Enable CAPIG" suggestion | Ignore. That is the hosted web gateway; this is an app campaign sending server events directly. |

---

## 4. SDK integration

| Item | Value |
|---|---|
| Package | `react-native-fbsdk-next` `^13.4.3` (installed 13.4.3, the latest on npm on 2026-12-30). Same package for Android and iOS. |
| iOS native SDK | FBSDKCoreKit `~> 18.0`, pinned in the package's podspec |
| Android native SDK | Resolved by Gradle at build time. **TO CONFIRM** from the EAS Android build log. |
| iOS deployment target | Set by Expo SDK 58 / EAS (not pinned in the repo). **TO CONFIRM** in the iOS build log. |
| iOS 14.5+ warning ("update to latest Facebook SDK") | SDK was already current. The cause found was the missing ATT setup (Info.plist key absent and tracking hard-coded off). Fix is in code (below) but **not yet built or shipped**. **TO CONFIRM:** the warning clears in Events Manager after the iOS build is installed and opened. |
| ATT package | `expo-tracking-transparency ~58.1.0` |
| ATT behaviour | `initMetaAds()` reads the stored ATT status (no hard-coded false). After login, `getDeviceIdentity()` shows the iOS prompt once if undetermined, then calls `Settings.setAdvertiserTrackingEnabled(<answer>)`. The answer is sent to the server as `tracking_enabled` (becomes `advertiser_tracking_enabled`). Android always true. |
| `NSUserTrackingUsageDescription` | "Allow Clockyn to use your advertising identifier to show you relevant ads on Facebook and Instagram." (`iosUserTrackingPermission` in `app.config.ts`) |
| SKAdNetwork | The plugin injects 2 Meta IDs (`v9wttpbfk9.skadnetwork`, `n38lu8286q.skadnetwork`). Meta publishes a longer list. **TO CONFIRM:** whether to add the full list from Meta's SKAdNetwork page. |
| Android permission | `com.google.android.gms.permission.AD_ID` is added only when the build has Meta configured. |
| SDK init | `isAutoInitEnabled: false`; `initMetaAds()` (called from `useMetaAds` in `Bootstrap.tsx`) starts it. `autoLogAppEventsEnabled: true` reports install/app-open. |
| Android key hashes | Guidance is in `clockyn_run_commands.html` (EAS key, plus the Google Play App Signing key once live). **TO CONFIRM:** which hashes are added in the Meta app's Android settings. Values are not recorded here. |

---

## 5. Events

Two senders exist today. After our last change was **reverted by the owner on 2026-12-30**, the app SDK still forwards the three milestone events.

| Event | App SDK (`metaAdsCore.ts`) | Server Conversions API | Trigger | Once-only guard | Parameters |
|---|---|---|---|---|---|
| CompleteRegistration | Yes, as `fb_mobile_complete_registration`, after registration succeeds | Yes, `CompleteRegistration`, milestone `company_created` | Company registered | Server: `company_milestone` PK `(org_id, milestone)` + `meta_event_log.event_key` unique. SDK: none | Server: none. SDK: none |
| StartTrial | Yes | No | Registration (the server starts the trial in the same call) | None (fires with registration) | None |
| StaffAdded | Yes | No | Each staff add confirmed by the server | None (fires on every add by design) | `staff_count` (integer only) |
| CompanyActivated | Yes, only when the server answers `company_activated: true` | Yes, milestone `company_activated` | Active staff count reaches 3 (`ACTIVATION_STAFF_THRESHOLD`, env-overridable, default 3) | Server: `INSERT ... ON CONFLICT DO NOTHING` in `company_milestone`; only the inserting call gets True | None |
| FirstPunchIn | Yes, only when the server answers `first_punch_in: true` | Yes, milestone `first_punch_in` | The company's first face punch-in | Same `claim` guard | None |
| Purchase | No | Yes, after a paid order is activated (client verify call or Razorpay webhook) | Paid plan activation | `event_key = purchase:<gen_orders.id>`, unique | `value` (amount without GST, rupees), `currency` INR, `plan`, `purchase_mode`, `order_id` (Razorpay order id) |
| Subscribe, LoginSuccess, AttendanceMarked | No (Clickstream page only) | No | | | |

**Server event IDs:** `company_created:<org_id>`, `company_activated:<org_id>`, `first_punch_in:<org_id>`, `purchase:<order id>`. Used as Meta `event_id`.

**Duplicate counting risk (open):** the SDK copy of CompleteRegistration / CompanyActivated / FirstPunchIn carries no `event_id`, and the SDK name for registration differs (`fb_mobile_complete_registration` vs `CompleteRegistration`). Meta cannot de-duplicate them, so expect two of each once both paths work. **TO CONFIRM:** whether you want to keep both (decision on 2026-12-30: reverted, i.e. keep).

**Not implemented server-side:** StaffAdded and StartTrial are SDK only.

**Personal data:** none in event parameters or `custom_data` (counts, plan, rupee value, order id only). `user_data` carries a SHA-256 hash of the company/user id as `external_id`, plus `anon_id` (install id) on Purchase. Names, emails, phone numbers and company names are never sent. Hashed email/phone are sent **only** if `META_CAPI_SEND_PII=1` (default off, leave unset).

---

## 6. Milestone and identity system

Tables (schema in `clockyn_ddl_latest.sql` / `clockyn_ddl_fresh.sql`; migrations in `clockyn_backend/migrations/`):

- **`company_milestone`** (migration 048-050): `org_id`, `milestone` (`company_created` | `company_activated` | `first_punch_in`), `reached_at`; PK `(org_id, milestone)`. No foreign key (`org_id` is the company id; migration 049 dropped a wrong FK).
- **`meta_identity`** (migrations 046, 051). The task called it `meta_device_identity`; **the real table name is `meta_identity`**. One row per **user** (PK `user_id`, upsert): `anon_id`, `platform` (ios/android), `app_version`, `os_version`, `device_model`, `locale`, `timezone`, `tracking_enabled`, plus 051: `timezone_abbr`, `carrier`, `screen_width`, `screen_height`, `screen_density`, `cpu_cores`, `storage_total`, `storage_free`, `madid`.
- **`meta_event_log`** (migrations 046, 050, 052): `event_key` (unique, = Meta `event_id`), `event_name`, `org_id`/`user_id`/`order_id`, `value`, `currency`, `status` (`pending` | `sent` | `failed` | `skipped` | `pending_identity`), `attempts`, `next_attempt_at`, `last_error`, `fbtrace_id`, `payload_json`, `http_status`, `meta_response_json` (full scrubbed response body), `test_event`, `created_at`, `updated_at`, `sent_at`.

Flow:

1. Milestone happens (registration, 3rd staff, first punch) → `company_milestone` insert → `schedule_milestone` starts a daemon thread (never blocks or fails the user flow) → row written to `meta_event_log` → send.
2. **Identity capture (app):** on login (`useMetaAds`, when `userId` is set) `getDeviceIdentity()` collects platform, app/OS version, locale, timezone + abbreviation, screen size/density, storage, Android device model, the ATT answer, and an install id (the FBSDK anonymous id, falling back to a UUID in SecureStore). It posts to `POST /attribution/meta-identity`. Failures are silent; it retries on the next login.
3. **Not collected yet:** `madid` (GAID / IDFA) is **not sent by the app on either platform** (needs an advertising-id package; the column and server support exist). iOS device model is empty (needs `expo-device`). Carrier and CPU cores are not sent.
4. **Payload:** `action_source: app`, `event_time` (unix seconds), `event_id`, `user_data.external_id` (hashed company id), `user_data.madid` only if present, `app_data.extinfo` (16 positions: `a2`/`i2`, package, versions, OS, model, locale, tz abbr, carrier, screen w/h/density, CPU, storage total/free, tz name), `advertiser_tracking_enabled` from the stored ATT/consent answer, `application_tracking_enabled: 1`.
5. **Which identity a company event uses:** the company **owner's** row. `org_id` and the owner's `user_id` are different UUIDs (`org_info.parent_id` is the owner). A bug in my earlier code looked the identity up as `user_id = org_id`, which never matches. **Fixed 2026-12-30** (lookup joins `org_info`); **not yet deployed**.
6. **`pending_identity`:** if no owner identity exists at send time, the row is set to `pending_identity` without consuming an attempt and is not picked up by the timer. When the owner's identity is saved, the router releases that owner's `pending_identity` rows to `pending` and sends them in a background thread.
7. **Retry:** the scheduler tick (every `META_CAPI_RETRY_INTERVAL`, default 60 s; `META_CAPI_SCHEDULER=0` turns it off per instance) re-sends due rows. Backoff 60 s doubling, capped at 6 h; max 10 attempts; non-retryable errors (e.g. invalid parameter) stop immediately; events older than 6.5 days are not sent (Meta limit is 7). Rows are claimed with a lease and `FOR UPDATE SKIP LOCKED`; the unique `event_key` prevents duplicate sends. Manual: `python -c "from services.meta_capi import tick; print(tick())"`.
8. **Test events:** env `META_CAPI_TEST_EVENT_CODE`, when set, adds `test_event_code` to every request and sets `meta_event_log.test_event = true`. Never hard-coded. Test-code events are still real events, so remove it for production.

Backend env vars (ECS): `META_PIXEL_ID`, `META_ACCESS_TOKEN` (required); `META_CAPI_TEST_EVENT_CODE` (testing only); `APP_ID` (must match the store ID); optional `META_GRAPH_VERSION` (default v27.0), `META_CAPI_SEND_PII` (leave unset), `META_CAPI_SCHEDULER`, `META_CAPI_RETRY_INTERVAL`, `ACTIVATION_STAFF_THRESHOLD`. Missing token or ID: rows logged `skipped / meta_not_configured`.

---

## 7. Verification status (as of 2026-12-30)

Seen so far:
- Events Manager showed only automatic SDK events (app activation, installs) and **no custom events** (before the server sending existed).
- First test (3 events, org `248708b4-...`): all `failed`, HTTP 400, code 100, subcode 2804043 (`extinfo` was 16 empty strings).
- Second test (org `5fda8ade-...`): `no_meta_identity`, because the app never posted an identity and the identity lookup used the wrong key.
- Meta's assistant reported the dataset "inactive, never received any events".

**Nothing is verified as received by Meta yet.** No server event has returned HTTP 200 with `events_received >= 1`.

Re-verify end to end (needs: migrations 050-052 applied, current backend deployed, new Android/iOS builds):
1. Set `META_CAPI_TEST_EVENT_CODE` on the backend (from Events Manager > Test events) and redeploy tasks.
2. Install the new internal build on a real device (the ATT prompt does not appear on a simulator).
3. Register a test company, log in (and accept the ATT prompt on iOS), add 3 staff, punch in with one.
4. Run:
   ```sql
   SELECT event_key, event_name, status, http_status, test_event, attempts, last_error, sent_at
   FROM meta_event_log
   WHERE event_name IN ('CompleteRegistration','CompanyActivated','FirstPunchIn')
   ORDER BY created_at DESC LIMIT 10;
   ```
   Expect `status = sent`, `http_status = 200`, and `meta_response_json` containing `events_received: 1`. `pending_identity` means the owner's identity has not been saved yet.
5. Events Manager > Test events: the three events appear. Also open the SDK check: Test events > Test app events > pick the device and look for `ActivateApp`.
6. Remove the test code, repeat once, and check Overview > custom events (can take minutes to hours).
7. Existing failed rows from the earlier tests can be reset after deploy:
   ```sql
   UPDATE meta_event_log SET status='pending_identity', next_attempt_at=NULL, attempts=0
   WHERE status='failed' AND event_name IN ('CompleteRegistration','CompanyActivated','FirstPunchIn');
   ```

Still unverified: dataset-to-app link, iOS ATT prompt on a device, iOS warning cleared, Android key hashes, the duplicate-count behaviour of SDK + server events, `madid` matching (not sent yet).

---

## 8. Campaign setup (provided by owner; **TO CONFIRM each item in Ads Manager**)

| Item | Value given | Status |
|---|---|---|
| Campaign name | Clockyn_Hindi_AppInstall_Test_Dec2026 | TO CONFIRM |
| Objective | App promotion, maximise installs | TO CONFIRM |
| Ad sets | Raipur_100, Jaipur_100, Indore_100, ₹100/day each | TO CONFIRM |
| Location | each city + 25 km | TO CONFIRM |
| Age | 25 to 54 | TO CONFIRM |
| Creative | Hindi, 45-second video | TO CONFIRM |
| Page identity | AuroCloud Technologies Page | TO CONFIRM |
| Platform / store | Google Play only | TO CONFIRM |
| Prepaid funds | ₹1,000 loaded 30 Dec 2026 | TO CONFIRM |
| Advantage+ / creative enhancements | Off | TO CONFIRM |
| App selected in the campaign and linked to the dataset | | TO CONFIRM |
| Optimisation event (installs now; custom event later) | | TO CONFIRM |

---

## 9. Privacy and compliance

| Item | Status |
|---|---|
| Privacy policy URL | Read from env `EXPO_PUBLIC_PRIVACY_POLICY_URL` (`src/config/env.ts`); the UI hides the link if unset. **TO CONFIRM:** the live URL. |
| Policy discloses Meta SDK and advertising ID | **TO CONFIRM** (text of the policy). It should cover the Meta SDK, advertising ID / device info sent to our server for ad measurement, and hashed identifiers. |
| Google Play Data Safety | **TO CONFIRM:** Device or other IDs (advertising ID) declared as collected and shared for advertising/analytics. Also device info (model, OS, screen, storage, locale/timezone). |
| App Store privacy labels | Planned: Device ID: Third-Party Advertising + Developer's Advertising + Analytics, linked to identity = Yes, used for tracking = Yes. **TO CONFIRM:** entered in App Store Connect. Review `PrivacyInfo.xcprivacy` is generated by the Facebook SDK pod. |
| ATT usage string | Set in `app.config.ts` (section 4) |
| WhatsApp Business linking | **TO CONFIRM** (Meta Business Settings) |

---

## 10. Open items / next steps

1. **Deploy the owner-lookup fix** (`services/meta_capi.py`, `router/meta_identity.py`). Without it, company events stay `pending_identity`. Backend tests pass (138).
2. **Confirm migrations 050, 051, 052 are applied** (052 check: `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='meta_event_log_status_check'` should list `pending_identity`).
3. **Identity fix verification:** run the end-to-end test in section 7 and record the first `sent / 200` row and its `fbtrace_id`.
4. **iOS:** `expo-tracking-transparency` is already in `package.json`; build with `eas build --platform ios --profile production`, submit, track review status, then confirm the iOS 14.5 warning clears.
5. **Link the dataset to the Meta app** and confirm Android + iOS platforms and key hashes.
6. **Confirm EAS build env** has `META_APP_ID` and `META_CLIENT_TOKEN` for the production profile; rebuild if the shipped build predates them.
7. **Decide on duplicate counting** (SDK + server for the three milestone events).
8. **Add `madid`** collection (advertising-id package) and iOS device model (`expo-device`) if matching quality matters.
9. **Custom-event optimisation switch:** once CompleteRegistration / CompanyActivated show in Overview with enough volume, switch the ad set optimisation event from installs.
10. **iOS ad sets later** (after the iOS app is live and the privacy labels are filed).
11. **Clockyn Page creation** (the campaign currently uses the AuroCloud Technologies Page). **TO CONFIRM** timing.
12. **Post-trial pricing** to settle before Purchase events matter. **TO CONFIRM.**
13. **Owner authorisation** for the Meta Business / ad account and the system user. **TO CONFIRM** who holds admin rights.
