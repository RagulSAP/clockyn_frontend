---
title: Growth: registrations per day and where they came from
summary: What the Growth page shows: companies registered per day by source (Meta, Google, other ads, organic, not tracked), the campaign table, what it does not count, and how to write the Android ad link.
category: Billing & growth
audience: operator
tags: growth, registrations, sign-ups, installs, ads, meta, facebook, instagram, google, campaign, ad set, ad group, ad id, organic, not tracked, attribution, install referrer, utm, gclid, play store, app store, android, iphone, export
page: growth.html
updated: 2026-12-24
related: clickstream, broadcasts, referrals-b2c, coupons, payments
---

The Growth page answers one question: how many companies registered each day, and where did they come from? Open it after you start an ad campaign on Meta or Google. Any operator can open it. It only reads data, so nothing on it can change a company.

## What it counts
It counts **companies that registered**, not installs. A company is counted once, on the day its owner finished registering (India time). People who install the app and never register are not counted. Raw install numbers live in Google Play Console, App Store Connect and the ad dashboards.

## The period
Use the **Period** list: **Last 7 days**, **Last 30 days** (the default), **Last 90 days** or **Last 180 days**. The days are India dates and today is included. Changing the period reloads every number. The **Refresh** button in the top bar reloads them again.

## The six cards
| Card | Meaning |
|---|---|
| Companies registered | All companies that registered in the period. The line under it compares with the period of the same length right before it. |
| From Meta ads | Companies that came from a Facebook or Instagram ad, with their share of all registrations. |
| From Google ads | Companies that came from a Google ad, with the share. |
| Organic (no ad) | Companies that found the app on their own. |
| Not tracked | Companies with no recorded source. Normal for iPhone users and older app versions. |
| Now paying | Of the companies that registered in the period, how many have since paid for a plan. |

The sources always add up to **Companies registered**. A company from an ad that is neither Meta nor Google is counted as **Other ads**. It shows in the chart, the table and the campaign list.

## The chart and the day table
**Registrations per day** shows one bar for each day, split by source from the bottom: Meta, Google, Other ads, Organic and Not tracked. Move the mouse over a day, or touch it on a phone, to see its numbers.

**Day by day** lists every day, newest first, with Registered, Meta, Google, Other, Organic, Not tracked and Paying. Days with no registrations show zeros. The **Total** row adds up the period.

## Campaigns and ads
This card shows which campaign, ad set or ad group, and ad brought the companies in.
- **Platform** narrows the list to Meta, Google, Other or Organic.
- **Group by** picks the level: Platform, Campaign, Ad set or ad group, or Ad. Meta calls the middle level an ad set and Google calls it an ad group.
- **Companies** is how many registered from that row. **Still active** is how many of them still have an active account.
- **not recorded** means the ad link did not carry that id. Organic companies have no ids.

The card follows the period at the top. Changing its filters does not reload the daily numbers.

## Export
**Export** offers **Export Excel** and **Export PDF**. Both give the day table with the Total row, newest day first, for the period on screen. The file is named `Clockyn_Growth_` followed by the first and last day.

## How the ad source reaches this page
On **Android**, the Play Store keeps the text of the link the person tapped to install. After the owner registers, the app reads that text once and sends it to Clockyn. Write the Play Store link of your ad like this:

| Part of the link text | What to put in it |
|---|---|
| `utm_source` | `facebook` for Meta ads, `google` for Google ads |
| `utm_medium` | `paid` for Meta, `cpc` for Google |
| `utm_campaign` | The campaign id |
| `utm_term` | The ad set id (Meta) or the ad group id (Google) |
| `utm_content` | The ad id |
| `gclid` | The Google click id, for Google ads |

A company then lands in one of three places:
1. **From an ad.** The link carried the values above, so the company is counted under Meta, Google or Other ads, with its campaign, ad set or ad group, and ad.
2. **Organic.** An Android install with no ad values in the link.
3. **Not tracked.** No source was recorded. An **iPhone** installs from the App Store, which hands nothing to the app, so iPhone companies always land here. Older Android app versions do too.

To count iPhone installs by campaign, add campaign parameters to the App Store link and read the totals in App Store Connect.

## How to read it
1. Set the period to cover the whole campaign. Read **Companies registered** and its change against the period before.
2. Look at the chart for the days the ads started and stopped.
3. Compare **Meta**, **Google** and **Organic** to see which source brings the most companies.
4. In **Campaigns and ads**, group by Campaign, then by Ad set or ad group, then by Ad to find the one that works.
5. Read **Now paying** and **Still active** as well as the counts. A smaller campaign can be the better one if more of its companies pay.

## What can go wrong
- **A message says the numbers could not be loaded.** The message is the server's own. Press **Try again**. If it keeps failing, give the message to a developer.
- **The campaign card shows its own error.** The rest of the page still works. Change a filter or press Refresh.
- **Everything is zero.** No company registered in the period. Try Last 180 days.
- **Most companies are Not tracked.** Expected on iPhone and older app versions. A big share does not mean the ads failed.
- **Companies from your ad show as Organic.** The ad link probably did not carry the values. Check it against the table above.
- **A campaign id shows but the ad set or ad says not recorded.** The link did not carry `utm_term` or `utm_content`.

## Common questions
### Is this the number of installs?
No. It is the number of companies that registered. Some people install the app and never register, and some installs cannot be tied to an ad. Use Google Play Console, App Store Connect and the ad dashboards for installs.

### Why is the Not tracked share so high?
iPhone installs and older app versions send no ad source. Only Android installs from a link with the values above can be matched to an ad.

### Which days does the page use?
India dates. A company that registers at 11 PM on 24 December India time counts on 24 December.

### Can I see the names of the companies from one campaign?
No. The page shows counts only. To look at companies, use [Organizations](kb:organizations).

### What does Now paying mean?
Of the companies that registered in the period, how many have since paid for a plan. It can grow after the period ends, so an old period may show more than it did before.
