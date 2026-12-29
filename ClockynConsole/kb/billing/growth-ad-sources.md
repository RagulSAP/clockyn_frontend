---
title: How ad sources reach Growth, and what is not attributed
summary: How a company gets its ad source on the Growth page, how to write the Android ad link, what iPhone and Meta App Promotion campaigns do not send, and why Meta Ads Manager is still needed.
category: Billing & growth
audience: operator
tags: attribution, install referrer, utm, gclid, play store, app store, android, iphone, meta app promotion, engagement campaign, campaign id, not tracked, unknown, apps.facebook.com, fb4a, ad link, ads manager
updated: 2026-12-28
related: growth, clickstream, daily-checklist
---

The Growth page can only show a campaign when the company's source reached the Clockyn database. This article explains how it gets there, what never arrives, and how to read the numbers because of that. Read it before you judge a campaign by the Growth page.

## How the source reaches the page
On **Android**, the Play Store keeps the text of the link the person tapped to install. After the owner registers, the app reads that text once and sends it to Clockyn. The first report of a company wins and later ones are ignored. Write the Play Store link of your ad like this:

| Part of the link text | What to put in it |
|---|---|
| `utm_source` | `facebook` for Meta ads, `google` for Google ads |
| `utm_medium` | `paid` for Meta, `cpc` for Google |
| `utm_campaign` | The campaign id |
| `utm_term` | The ad set id (Meta) or the ad group id (Google) |
| `utm_content` | The ad id |
| `gclid` | The Google click id, for Google ads |

A company then lands in one of three places:
1. **From an ad.** The link carried the values, so the company is counted under Meta, Google or Other ads, with its campaign, ad set or ad group, and ad.
2. **Organic.** An Android install with no ad values in the link.
3. **Not tracked.** No source was recorded.

A source such as `apps.facebook.com`, `l.facebook.com` or `instagram.com` is counted as Meta.

## What is not attributed
- **iPhone.** The App Store hands nothing to the app, so iPhone companies always land in Not tracked. To count iPhone installs by campaign, add campaign parameters to the App Store link and read the totals in App Store Connect.
- **Older Android app versions.** They never send the source.
- **Meta App Promotion campaigns (installs and engagement).** Meta sends its own values in the install link, usually the word `fb4a` as the campaign and an encrypted block as the ad. These are not your campaign and ad ids. Clockyn keeps the company as Meta, keeps `fb4a` as the campaign and leaves the ad id empty, so most Meta rows read **meta, not recorded**.
- **Companies registered before tracking began.**

## What this means for you
- Use the **source coverage** line on the Growth page. It tells you how many companies, and how much revenue, have no source. Revenue from Not tracked companies is never added to a campaign.
- Treat a Meta row as "Meta, all campaigns together" unless your ad link carried real ids. For spend, reach, cost per install and the result of one campaign or ad, use Meta Ads Manager.
- Clockyn's own numbers are still the best answer for the question Meta cannot answer: did the companies that came from Meta pay, and did they stay?
- Compare Meta with Google and Organic over a long period, such as 90 days. A short period holds few companies and swings widely.

## What can go wrong
- **Companies from your ad show as Organic.** The link probably did not carry the values. Check it against the table above.
- **A campaign id shows but the ad set or ad says not recorded.** The link did not carry `utm_term` or `utm_content`.
- **A new campaign shows nothing for days.** A company appears only after its owner finishes registering. Wait and press Refresh.

## Common questions
### Why is the Not tracked share so high?
iPhone installs, older app versions and links without the values send no source. A big share does not mean the ads failed.

### Can Clockyn show the cost of a campaign?
Not yet. Ad spend and reach will come from the Meta Marketing API. Until then, read them in Meta Ads Manager.

### Can I fix the source of a company afterwards?
No. The first report wins and the page cannot edit companies.

### Which is the better number for a campaign, installs or companies?
Companies that registered and paid. Installs include people who never register. Installs are in Google Play Console and Meta Ads Manager, and companies are on the [Growth](kb:growth) page.
