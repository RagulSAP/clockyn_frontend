---
title: Console API map (page to endpoint to backend to tables)
summary: Table of every backend endpoint each console page calls, who may call it, the backend function behind it and the main database tables.
category: Maintainers
audience: maintainer
tags: api, endpoints, routes, backend, tables, gen-dashboard, require_operator, require_operator_super, map, reference
updated: 2026-12-29
related: how-the-console-works, security-settings, adding-a-page
---

Use this map to find which backend code and tables a console page depends on. Routes live in `C:\POC\clockyn_backend\router\` (mostly `gen_dashboard.py`, plus `gen_plans.py`, `gen_live_chat.py`, `company.py`, `support.py`, `auth.py` and `utils\email.py` for invoices). Functions are in `core_functions\`. "The operators table" is the platform operators table that login and the guard read.

**Guard column:** `op` = any operator (the router-wide `require_operator`), `super` = super admin only (`require_operator_super`, role 1), `role1` = role 1 always checked, `app` = an app route that is not an operator route, `public` = no login. While `OPERATOR_ENFORCE` is off, `op` routes stay open as they were before; `super` and `role1` routes always demand a login. See [security-settings](kb:security-settings).

## Every page (shell)

| Endpoint | Guard | Function and tables |
| --- | --- | --- |
| `GET /gen-dashboard/me?email=` | op | `get_admin_profile`: the operators table |
| `GET /company/deletion-requests` | op | `get_deletion_requests`: `account_deletion_requests` (sidebar badge) |
| `GET /company/suggest-feature` | op | `get_suggestions`: `email_log`, `org_info` (sidebar badge) |
| `GET /gen-dashboard/live-chat/unread-count`, `WS /ws/support-ops` | op | `op_unread_count`: `live_chat_message` (chat badge) |

## Login (`login.html`) and Settings

| Endpoint | Guard | Function and tables |
| --- | --- | --- |
| `POST /auth/admin-login`, `POST /auth/admin-login/verify-otp` | public, rate limited | the operators table and `email_otp_verification`; issues the operator token |
| `GET/POST /auth/gen-admin-users`, `PUT/DELETE /auth/gen-admin-users/{email}` | role1 | the operators table (Settings, operator accounts) |
| `PUT /gen-dashboard/me` | op | `update_admin_profile`: the operators table |

## Operations pages

| Page | Endpoint | Guard | Function and tables |
| --- | --- | --- | --- |
| Dashboard | `GET /gen-dashboard/stats`, `recent-orgs`, `plan-breakdown`, `monthly-revenue`, `active-orgs` | op | `get_super_admin_stats`, `get_recent_orgs`, `get_plan_breakdown`, `get_monthly_revenue`, `get_active_orgs_today`: `org_info`, `users`, `subscription`, `gen_payments`, `gen_plans`, `attendance` |
| Organizations | `GET /gen-dashboard/organizations`, `GET .../deleted` | op | `get_all_organizations`, `get_deleted_organizations`: `org_info`, `users`, `subscription`, `free_trial`, `gen_plans`, `gen_invoices` |
| Organizations | `PUT .../organizations/{id}`, `POST .../activate`, `.../deactivate`, `.../restore`, `DELETE .../{id}` (`mode` soft or hard) | op | `update_org_details`, `update_org_status`, `restore_organization`; soft = `soft_delete_organization`, hard = `delete_organization` |
| Organizations (add) | `POST /auth/generate-otp`, `validate-otp`, `register-company`, `upload-org-logo/{id}` | public, public, public, app (admin role) | registration functions in `auth_function.py` |
| Org analytics | `GET /gen-dashboard/org-analytics/{id}`, `org/{id}/info`, `org/{id}/employees`, `org/{id}/attendance/{date}` | op | `get_org_analytics`, `get_org_info`, `get_org_employees`, `get_org_attendance_by_date`: `users`, `attendance`, `org_info`, `subscription` |
| Users | `GET /gen-dashboard/users`, `users/{id}/attendance-range` | op | `get_all_users`, `get_user_attendance_range`: `users`, `org_info`, `attendance` |
| Users | `DELETE /gen-dashboard/users/{id}` | none found | The Delete user button calls it, but the route does not exist, so it answers "Not Found" |
| Account deletion | `GET /company/deletion-requests`, `DELETE /company/deletion-requests/{user_id}` | op | `get_deletion_requests`, `process_deletion_request` (pending only), `delete_user_account` |

## Billing and growth pages

| Page | Endpoint | Guard | Function and tables |
| --- | --- | --- | --- |
| Subscriptions | `GET /gen-dashboard/org-subscriptions` | op | `get_org_subscriptions_list`: `subscription`, `gen_invoices`, `referral_reward`, `referral`, `b2c_partner` |
| Subscriptions | `GET /plans/all`, `POST /plans/`, `PUT/DELETE /plans/{id}` | op | `list_plans`, `create_plan`, `update_plan`, `delete_plan`: `gen_plans` |
| Payments | `GET /gen-dashboard/recent-payments`, `GET /invoice/bulk-download` | op | `get_recent_payments`: `gen_payments`, `gen_orders`; invoice zip in `utils/email.py` |
| Subscriptions, Payments | `GET /invoice/download` | public signed link | invoice PDF |
| Coupons | `GET/POST /plans/coupons`, `PUT/DELETE /plans/coupons/{id}` | op | `gen_coupons` |
| Referrals (C2C) | `GET /gen-dashboard/referrals`, `GET /gen-dashboard/referrals/config` | op | `operator_overview`, `get_config`: `referral`, `referral_reward`, `referral_config` |
| Referrals (C2C) | `PUT /referrals/config`, `POST /referrals/rewards/{id}/void` | super | `set_c2c_percent`, `void_reward` |
| Referrals (B2C) | `GET /referrals/b2c`, `GET /referrals/b2c/{id}` | op | `list_partners`, `partner_detail`: `b2c_partner`, `referral`, `gen_orders`, `b2c_payout` |
| Referrals (B2C) | `POST /referrals/b2c`, `PUT /referrals/b2c/{id}`, `POST .../payouts`, `POST .../payouts/{pid}/void` | super | `create_partner`, `update_partner`, `record_payout`, `void_payout` |
| Growth | `GET /attribution/reports/daily?from=&to=` (India dates, up to 366 days) | op | registrations per day by source: `install_attribution`, `users` |
| Growth | `GET /attribution/reports/ad-attribution?group_by=&platform=&from=&to=&date_mode=` | op | per platform, campaign, ad set or ad group, ad: companies, paying, revenue, plan mix: `install_attribution`, `users`, `gen_invoices` |
| Growth | `GET /attribution/reports/revenue-daily` and `.../meta-events` | op | revenue per day (`gen_invoices`); Meta event health (`meta_event_log`) |
| App versions | `GET /app-versions` (list: `app_id`, `current`, `history`, `store_urls`) | op | the current row and up to 200 history rows of `app_version_control`; app id and store links come from the server settings `APP_ID`, `ANDROID_STORE_URL`, `IOS_STORE_URL` |
| App versions | `POST /app-versions` (add a version, all platforms or none), `PATCH /app-versions/{id}` (minimum, force, message of the current row) | super | `app_version_control`; the previous current row is set to status 0, `created_by` is the signed-in operator |
| none | `POST /attribution/install` | app | the app reports the ad source once after registration (Android install referrer): `install_attribution` |
| none | `POST /attribution/meta` | app | a stub that answers success and stores nothing, kept for app builds already in the stores |

## Support pages

| Page | Endpoint | Guard | Function and tables |
| --- | --- | --- | --- |
| Suggestions | `GET /company/suggest-feature/with-replies`, `POST /company/suggest-feature/{id}/reply` | op | `suggestion_replies`, `email_log` |
| Live Chat | `/gen-dashboard/live-chat/threads` (list, messages, send, file, delete, read, status) | op | `op_*` functions: `live_chat_thread`, `live_chat_message` |
| Video Hub | `GET /gen-dashboard/support-videos`, `support-video-views` | op | `support_video`, `support_video_view` |
| Video Hub | `POST .../support-videos/upload-url` (`kind` video or thumbnail), `POST`, `PUT`, `DELETE .../support-videos/{id}` | super | `support_video` (also `duration_seconds`, `thumbnail_path`, `description`) |
| FAQ Hub | `GET /gen-dashboard/faqs` | op | `support_faq` |
| FAQ Hub | `POST`, `PUT`, `DELETE /gen-dashboard/faqs` | super | `create_faq`, `update_faq`, `delete_faq` |
| Clickstream | `GET /gen-dashboard/clickstream/summary`, `events` | op | `clickstream_summary`, `clickstream_events`: `app_event` |
| none | `POST /gen-dashboard/clickstream/purge` | super | `purge_clickstream`: no page calls it |

## What can go wrong

- **A button answers "Not Found" or 405:** check this map; the route may not exist (see the Users delete row).
- **403 on a save:** the route is `super` and the signed-in operator has role 2.
- **401 on an app route under `REQUIRE_AUTH`:** the console sends an operator token, which app routes reject. See [security-settings](kb:security-settings).

## Common questions

### How do I find which table a screen reads?
Find the page above, then read the named function's SQL in `core_functions`.

### Why are plans under `/plans` but referrals under `/gen-dashboard`?
Plan and coupon administration shares the router that serves the mobile app's plan reads (`router/gen_plans.py`). Newer operator features live under `/gen-dashboard`.

### Where is the operator guard decided?
In `core_functions/auth_policy.py` (the `OPERATOR_RULES` list) and `core_functions/operator_auth.py`.
