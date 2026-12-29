---
title: Growth: registrations, revenue and ad results
summary: What the Growth page shows: companies registered per day by source, what they paid (revenue, collected, plan mix), the campaign table, the date switch, Meta event health, and how to read the numbers.
category: Billing & growth
audience: operator
tags: growth, registrations, sign-ups, installs, ads, meta, facebook, instagram, google, campaign, ad set, ad group, ad id, organic, not tracked, attribution, revenue, collected, gst, conversion, trial, paying, arpu, plan mix, retention, active, payment date, registration date, meta events, conversions api, spend, export
page: growth.html
updated: 2026-12-28
related: growth-ad-sources, clickstream, broadcasts, referrals-b2c, coupons, payments, subscriptions-and-plans
---

The Growth page answers three questions: how many companies registered, where did they come from, and what have they paid? Open it after you start an ad campaign on Meta or Google. Any operator can open it. It only reads data, so nothing on it can change a company. Every number comes from the Clockyn database.

## What it counts
It counts **companies that registered**, not installs. A company is counted once, on the day its owner finished registering (India time). Only company owners count. Staff and managers never do. Raw install numbers live in Google Play Console, App Store Connect and the ad dashboards.

## The period and the date switch
Use the **Period** list: **Last 7 days**, **Last 30 days** (the default), **Last 90 days** or **Last 180 days**. The days are India dates and today is included. **Refresh** in the top bar reloads every number.

The switch next to it decides which date the period applies to:
- **By registration date** (the default) takes the companies that registered in the period, with everything they have ever paid, renewals and upgrades included.
- **By payment date** takes the payments received in the period, whenever the company registered. Figures that only make sense for a group of new companies show a dash: trial to paid, days to first payment, revenue per company, and active at 7 or 30 days.

Example: a company registers in November and pays ₹1,000 in November and ₹1,000 in December. For November, the registration view shows ₹2,000 and the payment view shows ₹1,000. For December, the registration view shows nothing and the payment view shows ₹1,000.

## The tiles
| Tile | Meaning |
|---|---|
| Companies registered | All owners that registered in the period, compared with the period before it. |
| Paying companies | Companies with at least one paid invoice. |
| Trial to paid | Paying companies as a share of those that had a free trial. |
| Days to first payment | Average from registration to first payment, for paying companies. |
| Revenue | Money from paid invoices, **net of GST**. |
| First-order revenue | The part of revenue from the first plan a company bought. |
| Collected | The same payments **with GST**. |
| Revenue per registered company | Revenue divided by all registered companies, paying or not. |

The second row shows **From Meta ads**, **From Google ads**, **Organic (no ad)** and **Not tracked**. They add up to Companies registered. An ad that is neither Meta nor Google counts as Other ads. Under the tiles, the **source coverage** line states how many companies have a recorded source and how much revenue the others account for.

## The charts and the day table
**Registrations per day** shows one bar per day, split by source from the bottom: Meta, Google, Other ads, Organic and Not tracked. **Revenue per day** has the same split in rupees, net of GST. In the registration view a day shows what the companies registered that day have paid so far, so a recent bar can still grow. In the payment view it shows what was received that day. Hover over a day, or touch it, to see its numbers. **Day by day** lists the same days, newest first, with a **Total** row.

## Campaigns and ads
This card shows which campaign, ad set or ad group, and ad brought the companies in.
- **Platform** narrows the rows. **Group by** picks the level. Meta calls the middle level an ad set and Google an ad group.
- Columns: companies, trial, paying, trial to paid, revenue, collected, first-order revenue, per company, days to first payment, plan mix (paid invoices per plan), average staff and **Still active** (owner account still active). Point at a column name for its meaning.
- **Active at 7 days** and **Active at 30 days** count companies whose users opened the app at least that many days after registering, out of those old enough ("11 of 20"). They need the app [clickstream](kb:clickstream); without it they stay empty.
- **not recorded** means the ad link did not carry that id.
- Two lines under the rows show **Not tracked** and **All companies in this period**. They ignore the filters.

## How to read these numbers
1. **Revenue** is the paid invoices of companies whose owner came from that source, net of GST. **Collected** adds GST. Refunds are not tracked, so a refunded payment still counts.
2. Check the **source coverage** line first. Revenue from Not tracked companies is never added to a campaign.
3. iPhone installs and Meta App Promotion campaigns usually do not send campaign or ad ids, so most Meta companies show as **meta, not recorded**. For one campaign or ad, use Meta Ads Manager. See [How ad sources reach Growth](kb:growth-ad-sources).
4. Judge a source over a long period. A few companies swing the percentages.

## Meta events and spend
The **Meta events** card shows the purchases our server sends to Meta: **Sent**, **Waiting**, **Failed** and **Skipped**, the value sent, the last failure and when the last event was sent. A red Failed count means events are not reaching Meta. The **Meta ad spend and reach** card is a placeholder: spend and reach will come from the Meta Marketing API later. Until then, read them in Meta Ads Manager.

## Export
**Export** offers **Export Excel** and **Export PDF**. Both give the day table with its Total row, and the campaign table as it is on screen. The file is named `Clockyn_Growth_` followed by the first and last day, with `_by_payment_date` added in the payment view.

## What can go wrong
- **A message says the numbers could not be loaded.** Press **Try again**. If it keeps failing, give the message to a developer.
- **One card shows its own error.** The rest still works. If the campaign card fails, the tiles that come from it show a dash.
- **Everything is zero.** No company registered in the period. Try Last 180 days.
- **Most companies are Not tracked.** Expected for iPhone and older app versions. It does not mean the ads failed.
- **Failed events in the Meta card.** Give the failure message to a developer.

## Common questions
### Is this the number of installs?
No. It is the number of companies that registered. Use Google Play Console, App Store Connect and the ad dashboards for installs.

### Why do the registration and payment views show different revenue?
The registration view follows the companies that registered in the period for their whole life. The payment view follows the money received in the period.

### Which days does the page use?
India dates. A company that registers at 11 PM on 24 December India time counts on 24 December.

### Can I see the names of the companies from one campaign?
No. The page shows counts and amounts only. To look at companies, use [Organizations](kb:organizations).
