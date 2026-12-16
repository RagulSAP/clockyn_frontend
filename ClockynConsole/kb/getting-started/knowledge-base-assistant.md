---
title: Ask the assistant on the Knowledge Base page
summary: How to use the chat window on the Knowledge Base page: what to ask, how it picks an answer from these articles, what it cannot do, and what to try when it finds nothing.
category: Getting started
audience: all
tags: assistant, ask, chat window, question, answer, help, bot, search, ask the kb, knowledge base assistant, find
page: kb.html
updated: 2026-12-16
related: welcome, console-tour, troubleshooting
---

The Knowledge Base page has a chat window. You type a question the way you would ask a colleague, and it shows you the part of these articles that answers it. It does not write its own answers and it does not use AI: it finds the best matching text in the articles and shows it as it is written there, with a link to the article.

## Open it
- Click **Ask the KB** in the bottom-right corner, above the round live-chat button, or click **Ask the assistant** at the top of the page.
- Only one of the two panels can be open at a time: opening Live Chat closes the assistant, and the other way round.
- Close it with the **X**, or press **Escape**. Your conversation stays until you click **Clear the conversation** (the bin icon) or reload the page.

## Ask a question
1. Type your question in the box. Press **Enter** to send, or **Shift + Enter** for a new line.
2. Or click one of the suggested questions under the welcome message.
3. You can ask a short follow-up such as "and how do I edit it?". It stays on the article of the last answer.

Short, plain questions work best, for example "how do I send a broadcast", "who can see commission payouts" or "the page is blank". Small typing mistakes are repaired, and it shows what it understood.

## Read the answer
- **From** names the article and the section the text comes from. Click it to open the article.
- The text below is copied from that section, so lists, tables and warnings look the same as in the article.
- **Open in the article** takes you to that section on the page behind the window. On a phone the window closes so you can read it.
- **Also see** lists other articles that match well.

## What it will not do
- It does not know live data, such as how many companies signed up today. Use the Dashboard for that.
- It only knows what the articles say. If the answer is not written down, it says it could not find it. It never guesses.
- It uses the articles for the audience you picked with the chips (**All**, **Operators**, **Super admin**, **Maintainers**). The line under its title shows which one is in use.

## What can go wrong
- **"I could not find that in the knowledge base."** Use other words, or name the page or the task, for example "organizations", "coupon" or "export". If it is something the articles do not cover, ask the console maintainer to add it.
- **"I am not sure I found what you are looking for."** The listed topics are the closest ones. Open one, or ask again with more detail.
- **"I could not read the knowledge base just now."** The articles did not load. Check your connection, use the reload button at the top of the page, and ask again.
- **"1 article could not be read."** One file failed to load, so the answer may be missing something. Reload the page. If it stays, tell the console maintainer.

## Common questions

### Are my questions sent anywhere?
No. The window runs in your browser and searches the articles that the page already loaded. Nothing you type leaves the page.

### Why does it show a different article than I expected?
It ranks sections by how well their words match yours. Add the page or task name to your question, or use the **Also see** links.

### Can I add something it should know?
Yes: write or change an article (see the Knowledge Base README in `ClockynConsole/kb`) and run `npm run kb:build`. The window uses the articles as they are, so no other step is needed.

### What if an answer is wrong or out of date?
It shows the article as it is today. Tell the console maintainer which article and which sentence is wrong so it can be corrected.
