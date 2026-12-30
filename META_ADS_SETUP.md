# Clockyn: Meta Ads and Tracking Setup

Last updated: 2026-12-30 (after the "fix all open issues" pass). Built from the two repos (`clockyn_frontend`, `clockyn_backend`).
No secret values and no real advertising IDs in this file.

Status words: **DONE (in code)** = implemented and tested in the repo but **not deployed or built yet** (nothing has been deployed or published without your confirmation). **TO CONFIRM** = lives outside the code; see the short list in section 11.

Related files: `META_E2E_VERIFICATION.md` (repeatable test), `PRIVACY_DECLARATIONS.md` (privacy answers), `clockyn_backend/scripts/meta_verify.py` (checks the log).

---

## 1. App stack

| Item | Value |
|---|---|
| Framework | React Native 0.88.2 on Expo SDK 58 (`expo ^58.1.5`), expo-router, managed workflow (no `ios/` or `android/` folder; EAS Build generates them) |
| Backend | FastAPI + psycopg2 + httpx, PostgreSQL |
| App version | 1.0.7 (`app.config.ts`) |
| Android package / iOS bundle ID | `com.clockyn.app` (default; env `APP_ID` overrides) |
| Android store | Live on Google Play per owner (rollout details: TO CONFIRM) |
| iOS store | Not live; first build with the Meta changes not yet made (review state: TO CONFIRM) |

## 2. Meta app

| Item | Value |
|---|---|
| App name / App ID | TO CONFIRM (App ID is the build variable `META_APP_ID`, not stored in the repo) |
| Business portfolio | ID `1200817579087501` (from Meta's message); name TO CONFIRM |
| Where the app reads Meta values | `app.config.ts` reads env `META_APP_ID` and `META_CLIENT_TOKEN` at **build time** (EAS environment variables) and hands them to the `react-native-fbsdk-next` plugin. Listed in `.env.example`. |
| Missing values | **DONE (in code):** an EAS build now fails loudly instead of silently shipping without the SDK (see 2.1). |

### 2.1 Build-time guard (`app.config.ts`) and EAS variables per profile

On EAS Build (`EAS_BUILD=true`):
- `production` profile with **neither** Meta variable: **build fails** with a message naming the missing variables (names only, never values).
- Any profile with **only one** of the two: **build fails**.
- `development`, `development-simulator`, `preview` with neither: a loud `[meta] WARNING` in the build log, build continues (no SDK).
- Escape hatch for a build that must not contain the SDK: set `ALLOW_BUILD_WITHOUT_META=1` for that build.

Variables each profile needs (set with `eas env:create --name <NAME> --environment <profile-environment> --visibility plaintext|secret`; values are not recorded here):

| Variable | development / development-simulator | preview | production |
|---|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | required (existing check) | required | required |
| `META_APP_ID` | optional (warn) | recommended (warn) | **required (fails)** |
| `META_CLIENT_TOKEN` | optional (warn) | recommended (warn) | **required (fails)** |
| `APP_ID` | optional (defaults to `com.clockyn.app`) | same | same |
| `EXPO_PUBLIC_PRIVACY_POLICY_URL` | optional | optional | **set it** (the privacy link) |
| `APPLE_TEAM_ID` | optional (the build log warns when it is missing for the iOS extension) | same | recommended for iOS |

The profile's `environment` in `eas.json` decides which EAS environment's variables are used (`development`, `preview`, `production`). **TO CONFIRM:** all of the above exist in each environment you build from. `META_ACCESS_TOKEN` is **never** an app or EAS variable: it lives on the backend only.

## 3. Dataset / Events Manager

| Item | Value |
|---|---|
| Dataset name / ID | "Clockyn" / `1255378567163160` (the backend `META_PIXEL_ID`; not the Meta App ID) |
| Reported by Meta on 2026-12-30 | "pixel inactive, never received any events": consistent with section 7 (no event had been accepted yet) |
| App linked to the dataset | TO CONFIRM (Events Manager > dataset > Data sources > Apps; Android and iOS platforms registered) |
| Access token | env var `META_ACCESS_TOKEN` on the backend; storage location (ECS Secrets Manager vs plain env) TO CONFIRM |
| Meta's "Enable CAPIG" prompt | Ignore (web gateway; we send app events from the server) |

## 4. SDK integration

| Item | Status |
|---|---|
| Package | `react-native-fbsdk-next` 13.4.3 (latest on npm), Android and iOS. iOS native SDK FBSDKCoreKit `~> 18.0`. Android native SDK version: TO CONFIRM from the build log. |
| ATT | **DONE (in code)**, `expo-tracking-transparency ~58.1.0`: `initMetaAds()` sets `Settings.setAdvertiserTrackingEnabled` from the stored answer; after login `getDeviceIdentity()` shows the prompt only if still undetermined (the OS shows it once), then re-applies the answer to the SDK. The answer goes to the server as `tracking_enabled` and becomes `advertiser_tracking_enabled`. The IDFA is read only after "granted". |
| `NSUserTrackingUsageDescription` | **DONE (in code)**: "Allow Clockyn to use your advertising identifier to show you relevant ads on Facebook and Instagram." (`iosUserTrackingPermission`) |
| iOS 14.5 warning cause | SDK was current; the cause was the missing ATT setup and tracking hard-coded off. Fixed in code; whether the warning clears: TO CONFIRM after the iOS build is installed. |
| SKAdNetwork | The plugin injects `v9wttpbfk9.skadnetwork` and `n38lu8286q.skadnetwork`. Meta's official page (developers.facebook.com/docs/SKAdNetwork, read 2026-12-30) lists exactly these two and is written for Audience Network publishers; it publishes no longer list and says nothing about advertiser apps. **Nothing to add.** My earlier remark that Meta needs "~50+ IDs" had no source and was wrong. |
| Privacy manifest | **DONE (in code):** the Facebook SDK pod ships its own `PrivacyInfo.xcprivacy`; `app.config.ts` adds `NSPrivacyTracking = true` and a Device ID entry via `ios.privacyManifests` (builds with Meta only). Expo modules ship their own. Required-reason APIs: the app does not read iOS disk space for Meta (no allowed Apple reason covers sending it to an ad network), so no extra declaration is needed. Verify with Xcode's privacy report on the first iOS build: TO CONFIRM. |

**ITMS-91064 (Apple rejection of v1.0.8 build 12, 2026-12-31):** Apple said a `PrivacyInfo.xcprivacy` lists tracking domains while `NSPrivacyTracking` is not true, and named no file. Checked from source: the app-level manifest generated from `ios.privacyManifests` has `NSPrivacyTracking = true` and now also an explicit `NSPrivacyTrackingDomains = [ep1.facebook.com]` (the domain the Facebook SDK's own manifests declare), so it cannot be the contradiction. Expo, React Native, async-storage, react-native-maps and the Firebase/Google pods (Firebase iOS SDK 12.19.3, read from GitHub) all have tracking false with no domains. The Facebook SDK 18.1.1 manifests (read from GitHub, via a model-assisted fetch, not independently verified) have tracking true with `ep1.facebook.com`. I could not find a contradicting manifest in anything readable here, and the GoogleMaps binary pod and the exact pod versions EAS resolved are unchecked, so the offending file is **TO CONFIRM**. Build 12 may have been built before the app-level manifest was added (commit 085e14f). Windows cannot run `expo prebuild` for iOS, so the shipped bundle was not inspected. To find the offender on a Mac: build, unzip the `.ipa`, and run `find Payload -name PrivacyInfo.xcprivacy -exec sh -c 'echo {}; plutil -p {} | grep -A3 -E "NSPrivacyTracking\b|TrackingDomains"' \;`. Any file with a non-empty domains list and `NSPrivacyTracking => false` is the culprit; tell me which and I will pin or override that pod. Build number: EAS remote versioning with `autoIncrement` (production profile) raises it on the next build; the version stays 1.0.8.

| Android | `com.google.android.gms.permission.AD_ID` is declared when the build has Meta (needed to read the GAID on Android 13+). Key hashes: guidance in `clockyn_run_commands.html`; which are added: TO CONFIRM. |
| SDK init | `isAutoInitEnabled: false`; `initMetaAds()` (from `useMetaAds` in `Bootstrap.tsx`) starts it; `autoLogAppEventsEnabled: true` reports install and app open. |

## 5. Events

**Single source rule: Meta counts each milestone once.** **DONE (in code).** Route taken: **server only for the three milestones**. Why: `react-native-fbsdk-next` 13.4.3 has **no `event_id` / de-duplication parameter** (the name does not appear anywhere in its source, Android, iOS or typings; `logEvent` takes only a value and free-form parameters), so an SDK copy could not be matched to the server copy, and the SDK registration name (`fb_mobile_complete_registration`) differs from the server's (`CompleteRegistration`). The SDK copies were removed in `metaAdsCore.ts`; the app still calls `logEvent` for them; `toMetaCalls` just returns nothing for them, so they are not forwarded to Meta (the Clickstream feature uses its own module, `src/lib/analytics/clickstream.ts`, and is not touched).

| Event | Sent by | Trigger | Once-only guard | Parameters |
|---|---|---|---|---|
| CompleteRegistration | **Server** (Conversions API) | Company registered (`company_created`) | `company_milestone` PK `(org_id, milestone)` + unique `meta_event_log.event_key`; Meta `event_id` = `company_created:<org_id>` | none |
| StartTrial | App SDK only | Registration (trial starts in the same call) | none needed (once per registration) | none |
| StaffAdded | App SDK only | Each staff add the server confirmed | by design every add | `staff_count` (integer only) |
| CompanyActivated | **Server** | Active staff count reaches 3 (`ACTIVATION_STAFF_THRESHOLD`, default 3) | same guard; `event_id` `company_activated:<org_id>` | none |
| FirstPunchIn | **Server** | Company's first face punch-in | same guard; `event_id` `first_punch_in:<org_id>` | none |
| Purchase | **Server** | Paid plan activated (verify call or Razorpay webhook) | `event_id` `purchase:<gen_orders.id>`, unique | `value` (rupees, without GST), `currency` INR, `plan`, `purchase_mode`, `order_id` |
| Subscribe, LoginSuccess, AttendanceMarked | neither (Clickstream only) | | | |

**Personal data:** none in parameters. `user_data` has a SHA-256 hash of the company/user id (`external_id`), the install id (`anon_id`, Purchase) and, **only with the user's permission**, the advertising id (`madid`). Names, emails, phone numbers and company names are never sent. Hashed email/phone only if `META_CAPI_SEND_PII=1` (off; keep it off).

## 6. Milestone and identity system

Tables (`clockyn_ddl_latest.sql` / `clockyn_ddl_fresh.sql`; migrations 046 to 052; the task called the identity table `meta_device_identity`, **the real name is `meta_identity`**):
- `company_milestone` (048-050): `org_id`, `milestone`, `reached_at`; PK `(org_id, milestone)`; no foreign key.
- `meta_identity` (046, 051): one row per **user** (`user_id`): `anon_id`, `platform`, `app_version`, `os_version`, `device_model`, `locale`, `timezone`, `tracking_enabled`, `timezone_abbr`, `carrier`, `screen_*`, `cpu_cores`, `storage_total`, `storage_free`, `madid`.
- `meta_event_log` (046, 050, 052): `event_key` (unique, = `event_id`), `event_name`, ids, `value`, `currency`, `status` (`pending` | `sent` | `failed` | `skipped` | `pending_identity`), `attempts`, `next_attempt_at`, `last_error`, `fbtrace_id`, `payload_json`, `http_status`, `meta_response_json` (full scrubbed Meta response), `test_event`, timestamps.

Migrations 050, 051, 052: **DONE, idempotent** (`ADD COLUMN IF NOT EXISTS`; the two widened CHECK constraints are inside guarded `DO $$ ... IF NOT EXISTS ... $$` blocks, as the repo's rule requires; no schema name, so they run on any schema; 052 previously hard-coded `clockyn_dev.` and was fixed). `scripts/check_schema_consistency.py` now understands a CHECK that a later migration re-defines (it flagged 050/052 before); it reports 0 findings and `tests/test_schema_consistency.py` passes (41). The SQL to confirm they are applied in production is in `META_E2E_VERIFICATION.md` section 0. The same ALTERs are at the end of `clockyn_ddl_latest.sql`.

**Owner lookup: DONE (in code, tested, not deployed).** `org_id` (company) and the owner's `user_id` are different UUIDs, so company events use the owner's row through `org_info.parent_id`: `SELECT mi.* FROM meta_identity mi JOIN org_info o ON o.parent_id = mi.user_id WHERE o.org_id = <company>` (`services/meta_capi.py`). The identity-save trigger maps the saving user to the companies they own the same way (`trigger_pending_identity_for_user`). Tests: owner identity found and used; missing identity -> `pending_identity` with 0 attempts and no retry timer; identity saved later -> row released and really sent (HTTP 200, same `event_id`); another owner's rows untouched.

**Identity capture (app, on each login via `useMetaAds`) - DONE (in code):** install id (SDK anonymous id, else a UUID in SecureStore), platform, app version, OS version (`expo-device`), **device model (`expo-device`, now on iOS too)**, locale, timezone + abbreviation, screen width/height/density, storage total/free (**Android only**), the tracking answer and the **advertising id** (`expo-tracking-transparency` `getAdvertisingIdAsync`): Android GAID (null when ad personalisation is off; then tracking counts as not allowed); iOS IDFA **only after ATT "granted"**, never when denied. The id is not stored on the phone and is sent only when allowed. Posted to `POST /attribution/meta-identity`; failures are silent and retried on the next login.

**Not collected, with reasons:** carrier (`expo-cellular` is deprecated on iOS 16+ and unreliable) and CPU cores (no core-count API in Hermes / managed Expo); both stay empty in `extinfo` (Meta accepts empty positions). iOS storage is not sent (Apple "required reason" disk-space API has no allowed reason for ad networks).

**Server payload - DONE:** `user_data.madid` is included only when `tracking_enabled` is true and the id is not all zeros (`usable_madid`), for milestone events and Purchase. `advertiser_tracking_enabled` comes from the stored answer. `app_data.extinfo` has all 16 positions in Meta's order, `a2`/`i2` first.

**`pending_identity` and retry:** no owner identity at send time -> `pending_identity`, no attempt used, ignored by the timer; saving the owner's identity releases and sends it at once. Other failures retry with backoff 60 s doubling to 6 h, max 10 attempts; non-retryable Meta errors stop at once; events older than 6.5 days are dropped; unique `event_key` prevents duplicate sends. Scheduler tick every `META_CAPI_RETRY_INTERVAL` (60 s).

**Test code:** `META_CAPI_TEST_EVENT_CODE` (env) adds `test_event_code` and sets `test_event = true`. Never hard-coded.

Backend env (ECS): `META_PIXEL_ID`, `META_ACCESS_TOKEN` (required, token is a secret); `META_CAPI_TEST_EVENT_CODE` (testing only); `APP_ID` (must equal the store id); optional `META_GRAPH_VERSION`, `META_CAPI_SEND_PII` (leave unset), `META_CAPI_SCHEDULER`, `META_CAPI_RETRY_INTERVAL`, `ACTIVATION_STAFF_THRESHOLD`.

## 7. Verification status (2026-12-30)

Seen so far: only automatic SDK events in Events Manager (before server sending existed); first test HTTP 400 subcode 2804043 (empty `extinfo`); second test `no_meta_identity` (identity never saved, and the lookup used the wrong key); Meta reported the dataset inactive.

**Nothing is verified as received by Meta yet.** No server event has returned HTTP 200 with `events_received >= 1`. The repeatable procedure, SQL, the reset query for old failed rows and the checker script are in `META_E2E_VERIFICATION.md`. Local checks that pass today: backend Meta suites + schema consistency (all pass; the rest of the backend suite has failures unrelated to this work: 35 errors from the missing `pypdf` module in this environment, and a few branding/CORS/FAQ/referral/marketing-email tests), app 497 of 498 jest tests in the touched areas (the one failure is a timing flake in `EmployeeHomeScreen.test.tsx` that passes alone and does not touch this code).

## 8. Campaign setup (as provided by the owner; all TO CONFIRM in Ads Manager)

Campaign Clockyn_Hindi_AppInstall_Test_Dec2026; App promotion, maximise installs; ad sets Raipur_100, Jaipur_100, Indore_100 at ₹100/day each; each city +25 km; age 25 to 54; Hindi 45 s video; Page identity AuroCloud Technologies; Google Play only; ₹1,000 prepaid funds loaded 30 Dec 2026; creative enhancements off. Also check: the app is selected in the campaign and linked to the dataset; the optimisation event.

## 9. Privacy and compliance

Exact answers are in `PRIVACY_DECLARATIONS.md` (policy clauses, Google Play Data Safety, Apple privacy labels, privacy manifest notes), based on what the code collects now. The live policy URL, whether it already has the Meta/advertising-ID clauses, the Play Data Safety form, the App Store labels and WhatsApp Business linking are entered outside the code: TO CONFIRM.

## 10. Fix log (this pass)

| # | Item | Result |
|---|---|---|
| 1 | Owner lookup, tests, migrations | DONE (in code). Join through `org_info.parent_id` verified; added tests for found / missing / saved-later-and-sent; migration 052 made schema-neutral; migrations 050-052 idempotent. |
| 2 | madid, device model | DONE (in code). `getAdvertisingIdAsync` (already-needed `expo-tracking-transparency`; no extra package), `expo-device` added (`~58.0.5`). Carrier and CPU cores not collected (reasons in section 6). |
| 3 | Duplicate counting | DONE (in code). SDK has no `event_id` support (evidence in section 5), so the three milestones were removed from the SDK; server is the single source. |
| 4 | SKAdNetwork | Nothing to add: Meta's official page lists only the two IDs the plugin already injects. |
| 5 | ATT and iOS readiness | DONE (in code); privacy manifest entry added; iOS disk-space read removed. Device verification: TO CONFIRM. |
| 6 | Build-time guard | DONE (in code), exercised for five scenarios. |
| 7 | Privacy declarations | DONE: `PRIVACY_DECLARATIONS.md`. |
| 8 | Verification harness | DONE: `META_E2E_VERIFICATION.md`, `scripts/meta_verify.py` (+ tests). |

## 11. TO CONFIRM (outside the code)

1. Play Console: live version and rollout %; Data Safety form; Advertising ID declaration.
2. App Store Connect: build and review status; privacy labels; Xcode privacy report on the first build.
3. Meta: App ID and name; business portfolio name; dataset linked to the app (Android and iOS platforms); Android key hashes added; the iOS 14.5 warning cleared after the new build.
4. Where `META_ACCESS_TOKEN` is stored (Secrets Manager vs plain ECS env).
5. EAS environments contain the variables listed in 2.1.
6. WhatsApp Business linking.
7. Campaign settings (section 8), the custom-event optimisation switch once Overview shows volume, iOS ad sets later, Clockyn Page creation, post-trial pricing, owner/admin authorisation of the Meta Business and ad account.

## 12. Deploy order (nothing has been run; do these only when you decide)

1. **Database:** `python migrate.py --status`, then `python migrate.py --all --dry-run`, then `python migrate.py --all` (applies 050, 051, 052). Confirm with the SQL in `META_E2E_VERIFICATION.md` section 0. (Manual route: the ALTER blocks at the end of `clockyn_ddl_latest.sql`.)
2. **Backend deploy** (current `main` of `clockyn_backend`) with `META_PIXEL_ID`, `META_ACCESS_TOKEN`, `APP_ID` set in ECS; add `META_CAPI_TEST_EVENT_CODE` for the first test.
3. **EAS builds** (variables from 2.1 in place): `eas build --platform android --profile production` and `eas build --platform ios --profile production`.
4. **Store submit:** `eas submit --platform android` and `eas submit --platform ios` (after `PRIVACY_DECLARATIONS.md` is applied in both consoles).
5. **Verify** with `META_E2E_VERIFICATION.md`, then remove the test code, then reset old failed rows with `python scripts/meta_verify.py --reset-failed`.
