# Meta ads: end-to-end verification (repeatable)

Proves that the server-side Conversions API milestone events (CompleteRegistration, CompanyActivated, FirstPunchIn) reach Meta.
Last updated 2026-12-30. Nothing here prints secrets or advertising IDs. Backend helper: `clockyn_backend/scripts/meta_verify.py`.

## 0. Preconditions (check once)

Migrations applied (run against the target database; `schema_migrations` is the migration runner's table):

```sql
SELECT version FROM schema_migrations WHERE version LIKE '05%' ORDER BY version;           -- 050, 051, 052 listed

SELECT count(*) FROM information_schema.columns                                            -- 050: expect 5
 WHERE table_schema = current_schema() AND table_name = 'meta_event_log'
   AND column_name IN ('payload_json','http_status','meta_response_json','test_event','updated_at');

SELECT count(*) FROM information_schema.columns                                            -- 051: expect 9
 WHERE table_schema = current_schema() AND table_name = 'meta_identity'
   AND column_name IN ('timezone_abbr','carrier','screen_width','screen_height','screen_density','cpu_cores','storage_total','storage_free','madid');

SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'meta_event_log_status_check';  -- 052: must list 'pending_identity'
```

Apply (all three are idempotent: `ADD COLUMN IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT`; migrations 050-052 carry no schema name, the runner sets the `search_path`): `python migrate.py --status` to see what is pending, `python migrate.py --all --dry-run` to preview, then `python migrate.py --all` (with `DB_SCHEMA` set to the target schema).

Backend env in ECS: `META_PIXEL_ID`, `META_ACCESS_TOKEN` (secret), `APP_ID`. App builds made after `META_APP_ID` / `META_CLIENT_TOKEN` were set in the EAS environment.

## 1. Test run with a test code

1. In Events Manager open the dataset > **Test events** > copy the test code (e.g. `TEST12345`).
2. Set `META_CAPI_TEST_EVENT_CODE=<code>` on the backend and deploy/restart the tasks (the code is read on every call; it is never hard-coded).
3. On a real phone with the new internal build: **register a test company**, then log in as that owner (iOS: tap **Allow** on the tracking prompt; use a real device, the prompt does not show in the simulator).
4. **Add 3 staff** to the company (the 3rd add is the activation).
5. **Punch in** once (face punch, as one of the staff or the owner).
6. Find the company id of the test company (`org_info.org_id`, the same value the app sends as `orgId`), then run:

```bash
python scripts/meta_verify.py <org_id> --expect-test
```

Pass = three `PASS` lines: `status sent`, `HTTP 200`, `events_received >= 1`, `test_event true`. Exit code 0.

Equivalent SQL:

```sql
SELECT event_name, status, http_status, meta_response_json->>'events_received' AS events_received,
       test_event, attempts, last_error, fbtrace_id, sent_at
FROM meta_event_log
WHERE org_id = '<org_id>' AND event_name IN ('CompleteRegistration','CompanyActivated','FirstPunchIn')
ORDER BY created_at;
```

Reading the result:

| status | Meaning | Do |
|---|---|---|
| `sent`, 200 | Meta accepted it | Check Test events (step 7) |
| `pending_identity` | The owner's device identity is not saved yet | Log in on the NEW app build as the owner. It is released and sent within seconds. |
| `pending` | Due on the next scheduler tick (about 60 s) | Wait, run again |
| `failed` | Meta rejected it or the network failed | Read `last_error`, `http_status`, `meta_response_json` |
| `skipped` | `meta_not_configured` = `META_PIXEL_ID` / `META_ACCESS_TOKEN` missing in ECS | Set them |

Was the owner's identity saved? (company -> owner via `org_info.parent_id`; the platform and ATT answer only, no advertising id shown):

```sql
SELECT mi.platform, mi.tracking_enabled, (mi.madid IS NOT NULL) AS has_madid, mi.app_version, mi.updated_at
FROM meta_identity mi JOIN org_info o ON o.parent_id = mi.user_id
WHERE o.org_id = '<org_id>';
```

7. **Events Manager > Test events**: the three events appear with the test code (server events). Also open **Test app events**, pick the device and look for `ActivateApp` (proves the SDK is in the build).

## 2. Production check (remove the test code)

1. Unset `META_CAPI_TEST_EVENT_CODE` in ECS and redeploy the tasks.
2. Repeat steps 3 to 5 with a **new** test company (a company only ever gets each milestone once, so the first company cannot be reused).
3. `python scripts/meta_verify.py <new_org_id> --expect-prod` must pass (`test_event false`).
4. Events Manager > the dataset > **Overview**: `CompleteRegistration`, `CompanyActivated`, `FirstPunchIn` appear as events (minutes to a few hours). Each should show **once** per company (the SDK no longer sends these three, so there is no double count).

## 3. Reset old failed rows

Old rows from the earlier tests (HTTP 400 `extinfo`, or `no_meta_identity`) can be sent again with the same event ids (Meta de-duplicates by event id):

```bash
python scripts/meta_verify.py --reset-failed
```

Same thing in SQL:

```sql
UPDATE meta_event_log
SET status = 'pending_identity', next_attempt_at = NULL, attempts = 0, last_error = NULL, updated_at = now()
WHERE event_name IN ('CompleteRegistration','CompanyActivated','FirstPunchIn')
  AND (status = 'failed' OR last_error = 'no_meta_identity')
RETURNING event_key;
```

They go out when that owner next logs in on the new build (the identity save releases them), or run the retry by hand after the identity exists: `python -c "from services.meta_capi import tick; print(tick())"` (only picks up `pending`; for `pending_identity` use the identity save).

## 4. Automated checks that run without Meta

- Backend: `python -m pytest tests/test_meta_capi.py tests/test_meta_milestone.py tests/test_meta_verify.py -q`
- App: `npx jest src/lib/platform`
