/* Knowledge Base answer engine: finds the part of the knowledge base that answers a question. No AI, no network, no dependencies.
 *
 * It does not write text. It ranks the passages of the articles (BM25 over stemmed words, with extra weight on headings, titles and tags, a
 * synonym list for the console's own vocabulary, typo repair and a bonus for words that sit next to each other) and returns the best passage
 * as the article's own Markdown, so the page can show it exactly as the article does. When nothing matches well it says so instead of guessing.
 *
 * API (window.KbAnswer in the browser, module.exports in Node):
 *   create(docs, { stripInline }) -> engine
 *     docs: [{ doc: <kb/index.json entry>, sections: <KbRender.sections(body)> }]   (sections carry id, heading, level, text, md)
 *     stripInline: KbRender.stripInline (defaults to window.KbRender.stripInline)
 *   engine.ask(text, { allowed, previous }) -> result
 *     allowed(doc)  -> boolean, which articles may be used (the page's audience filter); default: all
 *     previous      -> the result of the last answer, so "and how do I edit it?" can stay on the same article
 *   result.kind: 'answer' | 'weak' | 'none' | 'smalltalk' | 'help' | 'empty'
 *     answer:    { best: { docId, title, category, heading, parent, headingId, md, truncated }, others: [{ docId, title, heading, headingId }],
 *                  corrected: [{ from, to }], followUp }
 *     weak:      { suggestions: [{ docId, title, heading, headingId }] }     (something close, but not an answer)
 *     smalltalk: { reply, text }       help: { text }
 *   Also exported for tests: stem, words, levenshtein.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KbAnswer = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  /* ───────────────────────── words ───────────────────────── */
  var STOP = {};
  ('a an the is are was were be been being am do does did doing done can could should would will shall may might must i me my mine we us our you your yours ' +
   'it its this that these those there here to of in on at for from by with about as into onto up out off and or but if then so than how what which who whom ' +
   'when where why please tell show explain give want need like get got let know any some also just too very really more much many only own same again ever ' +
   'ok okay hi hello hey thanks thank want wanna gonna kindly actually basically quick quickly easy easily simple simply properly correctly exactly currently ' +
   'right now always still already yet way thing things something anything everything someone anyone everyone able try trying every each').split(' ').forEach(function (w) { STOP[w] = 1; });

  /* phrases that mean one word, so "sign in", "log in", "Signing in" and "login" all find the same text */
  var PHRASES = [
    [/\b(?:didn'?t|don'?t|doesn'?t|can'?t|cannot|can not|won'?t|isn'?t|aren'?t|wasn'?t|weren'?t|haven'?t|hasn'?t|couldn'?t|wouldn'?t|never|unable to)\b/g, 'not'],
    [/\be[ -]?mails?\b/g, 'email'],
    [/\b(?:log|sign)(?:s|ged|ging|ned|ning|ing)?[ -]?(?:in|on)\b/g, 'login'],
    [/\b(?:log|sign)(?:s|ged|ging|ned|ning|ing)?[ -]?out\b/g, 'logout'],
    [/\bone[ -]?time[ -]?(?:code|password|pin)s?\b/g, 'otp'],
    [/\bsign[ -]?up\b/g, 'register'],
    [/\bpass[ -]?word\b/g, 'password'],
    [/\bdash[ -]?board\b/g, 'dashboard'],
    [/\bpay[ -]?outs?\b/g, 'payout'],
    [/\bback[ -]?end\b/g, 'backend'],
    [/\bfront[ -]?end\b/g, 'frontend'],
    [/\bwhats[ -]?app\b/g, 'whatsapp'],
  ];

  var IRREGULAR = { sent: 'send', paid: 'pay', shown: 'show', seen: 'see', written: 'write', wrote: 'write', chosen: 'choose', chose: 'choose', gone: 'go',
    went: 'go', made: 'make', began: 'begin', begun: 'begin', sold: 'sell', bought: 'buy', found: 'find', left: 'leave', kept: 'keep', lost: 'lose',
    men: 'man', women: 'woman', people: 'person', children: 'child', data: 'data', status: 'status' };

  function stem(w) {
    if (IRREGULAR[w]) return IRREGULAR[w];
    if (w.length <= 3 || /\d/.test(w)) return w;
    w = w.replace(/iz(e|es|ed|ing|ation|ations|er|ers)$/, 'is$1');            // organization -> organisation
    if (/sses$/.test(w)) w = w.slice(0, -2);                                    // classes -> class
    else if (/ies$/.test(w) && w.length > 4) w = w.slice(0, -3) + 'y';          // companies -> company
    else if (/(ches|shes|xes|zes)$/.test(w)) w = w.slice(0, -2);                // batches -> batch
    else if (/[^s]s$/.test(w) && !/(us|is)$/.test(w)) w = w.slice(0, -1);       // plans -> plan (status, analysis stay)
    if (w.length > 5 && /ing$/.test(w)) w = undouble(w.slice(0, -3));
    else if (w.length > 4 && /ed$/.test(w)) w = undouble(w.slice(0, -2));
    else if (w.length > 5 && /ly$/.test(w)) w = w.slice(0, -2);
    if (w.length > 4 && /e$/.test(w)) w = w.slice(0, -1);                        // schedule / scheduled / scheduling -> schedul
    if (IRREGULAR[w]) return IRREGULAR[w];
    return w;
  }
  function undouble(w) {
    return w.length > 3 && /([bdfgmnprt])\1$/.test(w) ? w.slice(0, -1) : w;     // submitted -> submit, planned -> plan (add, bill stay)
  }

  /* words that describe the screen, not the topic ("bell icon", "click the button"): they count a little, so a missing one does not sink the answer */
  var SOFT = {};
  'icon button symbol click press tap open select use using field box link option feature function section show display see view'.split(' ').forEach(function (w) { SOFT[stem(w)] = 1; });

  function norm(text) {
    var t = String(text == null ? '' : text).toLowerCase().replace(/[’‘`´]/g, "'");
    for (var i = 0; i < PHRASES.length; i++) t = t.replace(PHRASES[i][0], PHRASES[i][1]);
    return t.replace(/'/g, '');
  }
  /** content words of a text, in order, as { stem, word } (stop words dropped) */
  function words(text) {
    var out = [], parts = norm(text).split(/[^a-z0-9]+/);
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i];
      if (!w || STOP[w]) continue;
      out.push({ stem: stem(w), word: w });
    }
    return out;
  }

  /* ───────────────────────── synonyms ───────────────────────── */
  /* Each group is words that people use for the same thing in the console. An alternative counts a little less than the word itself. */
  var GROUPS = [
    ['organisation', 'org', 'company', 'customer', 'client', 'business'],
    ['user', 'employee', 'staff', 'member', 'person'],
    ['delete', 'remove', 'erase', 'discard', 'wipe'],
    ['deactivate', 'disable', 'suspend', 'block', 'switch', 'inactive'],
    ['activate', 'enable', 'reactivate', 'restore', 'reopen'],
    ['create', 'add', 'register', 'new', 'make', 'setup'],
    ['edit', 'change', 'modify', 'update', 'rename', 'amend'],
    ['export', 'download', 'save'],
    ['excel', 'xlsx', 'spreadsheet', 'xls'],
    ['broadcast', 'announcement', 'campaign', 'marketing', 'promotion'],
    ['notification', 'notify', 'push', 'alert', 'notif'],
    ['payment', 'pay', 'paid', 'transaction'],
    ['price', 'pricing', 'cost', 'fee', 'charge', 'amount', 'rate'],
    ['plan', 'subscription', 'package', 'tier'],
    ['discount', 'coupon', 'offer', 'promo', 'voucher'],
    ['referral', 'refer', 'referrer', 'invite', 'invitation'],
    ['issue', 'problem', 'error', 'trouble', 'failure', 'bug', 'broken', 'fault'],
    ['chat', 'conversation', 'talk'],
    ['reply', 'respond', 'answer'],
    ['arrive', 'receive', 'come', 'reach', 'deliver'],
    ['morning', 'daily', 'everyday', 'routine', 'checklist', 'weekly'],
    ['cancel', 'stop', 'abort', 'revoke', 'void'],
    ['password', 'passcode', 'otp', 'pin', 'credential', 'code'],
    ['login', 'access', 'enter', 'authenticate'],
    ['permission', 'role', 'privilege', 'allow', 'authorise'],
    ['schedule', 'later', 'future', 'timer'],
    ['sidebar', 'menu', 'navigation', 'navigate'],
    ['photo', 'picture', 'image', 'selfie'],
    ['revenue', 'income', 'earning', 'sale', 'turnover'],
    ['expire', 'expiry', 'renew', 'renewal', 'lapse'],
    ['trial', 'free'],
    ['promoter', 'influencer', 'affiliate', 'partner', 'youtuber'],
    ['faq', 'question', 'frequently'],
    ['video', 'tutorial', 'clip', 'recording'],
    ['reset', 'recover', 'forgot', 'forget', 'lost'],
    ['search', 'find', 'locate', 'lookup', 'filter'],
    ['stat', 'statistic', 'metric', 'number', 'count', 'figure'],
    ['suggestion', 'feedback', 'idea', 'request', 'wish'],
    ['invoice', 'bill', 'receipt'],
    ['refund', 'reimburse', 'chargeback'],
    ['settings', 'configuration', 'preference', 'option'],
    ['audience', 'recipient', 'target'],
    ['deploy', 'release', 'publish', 'launch', 'rollout'],
    ['theme', 'dark', 'appearance', 'colour', 'color'],
  ];
  var ALT_WEIGHT = 0.7;
  var ALTS = {};                                  // stem -> [{ stem, w }]
  GROUPS.forEach(function (g) {
    var stems = g.map(function (w) { return stem(norm(w)); });
    stems.forEach(function (s, i) {
      var list = ALTS[s] || (ALTS[s] = []);
      stems.forEach(function (o, j) { if (i !== j && o !== s && !list.some(function (x) { return x.stem === o; })) list.push({ stem: o, w: ALT_WEIGHT }); });
    });
  });

  /* ───────────────────────── typo repair ───────────────────────── */
  /** edit distance (insert, delete, replace, swap of two neighbours); gives up and answers max + 1 once it is certain to be over max */
  function levenshtein(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 1; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) {
      var rowMin = max + 1;
      for (j = 1; j <= b.length; j++) {
        var v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) v = Math.min(v, d[i - 2][j - 2] + 1);
        d[i][j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
    }
    return d[a.length][b.length];
  }

  /* ───────────────────────── small talk ───────────────────────── */
  var RE_HELLO = /^(?:hi+|hello+|hey+|hiya|hola|namaste|yo|good (?:morning|afternoon|evening|day)|greetings)(?: (?:there|team|all|bot|assistant))?$/;
  var RE_THANKS = /^(?:thanks?(?: you)?(?: (?:so|very))? ?(?:much|a lot|a ton)?|thx|ty|cheers|great|perfect|awesome|nice|cool|got it|understood|makes sense|ok(?:ay)?|fine|good|that helps|helpful|brilliant)(?: thanks?)?$/;
  var RE_BYE = /^(?:bye+|goodbye|good ?bye|see you|see ya|cya|later|that is all|that's all|thats all|done|nothing else)$/;
  var RE_HELP = /^(?:help|help me|what can you do|what do you do|who are you|what are you|how do you work|how does this work|how to use (?:this|you|it)|are you (?:an? )?(?:ai|bot|human|robot|chatgpt|real)|what can i ask|menu|options|\?)$/;

  /* ───────────────────────── engine ───────────────────────── */
  var W_HEAD = 4, W_TITLE = 1.5, W_TAGS = 1.5, W_SUMMARY = 0.6, W_BODY = 1, DOC_SHARE = 0.7, UNKNOWN_SHARE = 0.5;
  var K1 = 1.2, B = 0.4;
  var CHUNK_MAX = 900, EXPAND_TO = 700, SHOW_MAX = 1700;

  function create(docs, opts) {
    opts = opts || {};
    var strip = opts.stripInline || (root && root.KbRender && root.KbRender.stripInline) || function (s) { return s; };
    var passages = [], df = {}, display = {};           // display: stem -> the word most often written for it

    function note(stemmed, word) {
      var d = display[stemmed] || (display[stemmed] = {});
      d[word] = (d[word] || 0) + 1;
    }
    function bump(tf, list, weight) {
      for (var i = 0; i < list.length; i++) { tf[list[i].stem] = (tf[list[i].stem] || 0) + weight; }
    }

    /* the Markdown of a section, cut into pieces of readable size at blank lines (never inside a code fence) */
    function blocks(md) {
      var out = [], cur = [], fenced = false, lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
      lines.forEach(function (line) {
        if (/^\s*```/.test(line)) fenced = !fenced;
        if (!fenced && !line.trim() && !/^\s*```/.test(line)) { if (cur.length) { out.push(cur.join('\n')); cur = []; } return; }
        cur.push(line);
      });
      if (cur.length) out.push(cur.join('\n'));
      return out;
    }
    function chunks(md) {
      var out = [], cur = '';
      blocks(md).forEach(function (b) {
        if (cur && cur.length + b.length + 2 > CHUNK_MAX) { out.push(cur); cur = ''; }
        cur += (cur ? '\n\n' : '') + b;
      });
      if (cur) out.push(cur);
      return out;
    }
    function plain(md) {
      var fenced = false, out = [];
      String(md).split('\n').forEach(function (line) {
        if (/^\s*```/.test(line)) { fenced = !fenced; return; }
        if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)) return;
        var t = fenced ? line.trim() : strip(line);
        if (t) out.push(t);
      });
      return out.join(' ');
    }

    docs.forEach(function (entry, di) {
      var doc = entry.doc, parent = '';
      var titleW = words(doc.title), tagW = words((doc.tags || []).join(' ')), sumW = words(doc.summary || '');
      var docTf = {}, docBigrams = {};
      bump(docTf, titleW, W_TITLE); bump(docTf, tagW, W_TAGS); bump(docTf, sumW, W_SUMMARY);
      [titleW, sumW].concat((doc.tags || []).map(function (t) { return words(t); })).forEach(function (list) {
        for (var k = 0; k + 1 < list.length; k++) docBigrams[list[k].stem + ' ' + list[k + 1].stem] = 1;
      });
      entry.sections.forEach(function (sec, si) {
        if (sec.level === 2) parent = sec.heading;
        var heading = sec.heading || '';
        var headW = words(heading || doc.title);
        var parts = chunks(sec.md);
        if (!parts.length) parts = [''];
        parts.forEach(function (md, pi) {
          var bodyW = words(plain(md));
          var tf = {};
          bump(tf, headW, W_HEAD); bump(tf, bodyW, W_BODY);
          var order = headW.concat(bodyW), bigrams = {};
          for (var k = 0; k + 1 < order.length; k++) bigrams[order[k].stem + ' ' + order[k + 1].stem] = 1;
          var seen = {}, isIntro = !sec.heading;
          [headW, titleW, tagW, sumW, bodyW].forEach(function (list) {
            list.forEach(function (x) { seen[x.stem] = 1; });
          });
          bodyW.concat(headW, titleW).forEach(function (x) { note(x.stem, x.word); });
          Object.keys(seen).forEach(function (s) { df[s] = (df[s] || 0) + 1; });
          passages.push({
            docIndex: di, doc: doc, secIndex: si, part: pi, heading: heading, parent: sec.level === 3 ? parent : '', headingId: sec.id || '',
            intro: isIntro && pi === 0, docBigrams: docBigrams, md: md, numbered: /^\s*\d+[.)]\s/m.test(md), tf: tf, docTf: docTf, seen: seen, bigrams: bigrams, len: Math.max(bodyW.length, 20), headStems: headW.map(function (x) { return x.stem; }),
          });
        });
      });
    });

    var N = passages.length, avgLen = 0;
    passages.forEach(function (p) { avgLen += p.len; });
    avgLen = N ? avgLen / N : 1;
    var vocab = Object.keys(df), maxIdf = idf('\u0000never');

    function idf(s) { var n = df[s] || 0; return Math.log(1 + (N - n + 0.5) / (n + 0.5)); }
    function shown(s) {
      var d = display[s], best = s, n = 0;
      if (d) Object.keys(d).forEach(function (w) { if (d[w] > n) { n = d[w]; best = w; } });
      return best;
    }

    /* the query as groups: each group is a word and the alternatives that may stand in for it */
    function queryGroups(text, corrected) {
      var out = [], used = {};
      words(text).forEach(function (x) {
        var s = x.stem, alts = (ALTS[s] || []).filter(function (a) { return df[a.stem]; });
        if (!df[s] && !alts.length && x.word.length >= 5 && !/\d/.test(x.word)) {
          var max = x.word.length >= 8 ? 2 : 1, best = null, bestD = max + 1;
          for (var i = 0; i < vocab.length; i++) {
            var v = vocab[i];
            if (v.charAt(0) !== s.charAt(0) || Math.abs(v.length - s.length) > max) continue;     // a typo rarely changes the first letter
            var d = levenshtein(s, v, max);
            if (d < bestD || (d === bestD && best && df[v] > df[best])) { bestD = d; best = v; }
          }
          if (best && bestD <= max) {
            corrected.push({ from: x.word, to: shown(best) });
            s = best;
            alts = (ALTS[s] || []).filter(function (a) { return df[a.stem]; });
          }
        }
        if (used[s]) return;
        used[s] = 1;
        out.push({ stem: s, word: x.word, known: !!df[s], alts: alts });
      });
      return out;
    }

    function sat(tf, k) { return tf * (K1 + 1) / (tf + k); }
    function score(p, groups, ctxDoc, defining, procedural, trouble) {
      var total = 0, matched = 0, reached = 0, hardW = 0, hardReached = 0, weight = 0, unknown = 0, i, j;
      var norm = K1 * (1 - B + B * p.len / avgLen);
      for (i = 0; i < groups.length; i++) {
        var g = groups[i], gi = idf(g.stem);
        if (!g.known && !g.alts.length) {                           // a word the knowledge base never uses counts against the answer
          var u = UNKNOWN_SHARE * maxIdf * (SOFT[g.stem] ? 0.3 : 1);
          unknown += u; if (!SOFT[g.stem]) hardW += u;
          continue;
        }
        if (!g.known) gi = idf(g.alts[0].stem);
        var soft = SOFT[g.stem] ? 0.3 : 1;
        gi *= soft;
        weight += gi;
        if (!SOFT[g.stem]) hardW += gi;
        var best = 0, hit = 0;
        var cands = g.known ? [{ stem: g.stem, w: 1 }].concat(g.alts) : g.alts;
        for (j = 0; j < cands.length; j++) {
          var c = cands[j], own = p.tf[c.stem] || 0, shared = p.docTf[c.stem] || 0;
          if (!own && !shared) continue;
          var v = soft * c.w * idf(c.stem) * ((own ? sat(own, norm) : 0) + DOC_SHARE * (shared ? sat(shared, K1) : 0));
          if (v > best) best = v;
          if (c.w > hit) hit = c.w;
        }
        total += best;
        matched += hit * gi;
        if (hit) { reached += gi; if (!SOFT[g.stem]) hardReached += gi; }
      }
      /* words that sit next to each other in the question and in the text */
      for (i = 0; i + 1 < groups.length; i++) {
        var pair = groups[i].stem + ' ' + groups[i + 1].stem, pw = 0.6 * Math.min(idf(groups[i].stem), idf(groups[i + 1].stem));
        if (p.bigrams[pair]) total += pw;
        if (p.docBigrams[pair]) total += 0.8 * pw;            // "live chat" is in the article's title or tags
      }
      /* the question is the heading: the passage that is named after it wins */
      if (groups.length && groups.every(function (g) { return p.headStems.indexOf(g.stem) >= 0; })) total *= 1.35;
      if (defining && p.intro) total *= 1.3;                      // "what is X": the start of the article about X
      if (procedural) {                                           // "how do I X": the steps, not a side question about X
        if (p.intro) total *= 0.9;
        if (/\?$/.test(p.heading)) total *= 0.85;
        if (p.numbered) total *= 1.12;
      }
      if (ctxDoc && p.doc.id === ctxDoc) total *= 1.6;
      if (!trouble && (p.doc.id === 'troubleshooting' || /go wrong|stuck/i.test(p.heading))) total *= 0.88;   // a problem page only when the question is about a problem
      if (p.doc.audience === 'maintainer') total *= 0.93;         // an operator rarely means the developer notes
      var all = weight + unknown;
      return { score: total, coverage: all ? matched / all : 0, reach: all ? reached / all : 0, hard: hardW ? hardReached / hardW : 1 };
    }

    function expand(p) {
      var md = p.md, len = md.length, k = passages.indexOf(p) + 1, parts = 1;
      while (len < EXPAND_TO && k < passages.length && passages[k].docIndex === p.docIndex && passages[k].secIndex === p.secIndex && parts < 3) {
        md += '\n\n' + passages[k].md; len = md.length; k++; parts++;
      }
      return cut(md);
    }
    /* never longer than SHOW_MAX: cut at a line end, close an open code fence, and say it was cut */
    function cut(md) {
      if (md.length <= SHOW_MAX) return { md: md, truncated: false };
      var lines = md.split('\n'), out = [], size = 0, fenced = false;
      for (var i = 0; i < lines.length; i++) {
        if (size + lines[i].length > SHOW_MAX && out.length) break;
        if (/^\s*```/.test(lines[i])) fenced = !fenced;
        out.push(lines[i]); size += lines[i].length + 1;
      }
      if (fenced) out.push('```');
      return { md: out.join('\n').replace(/\s+$/, ''), truncated: true };
    }

    /* The article is chosen; now pick its best section. Every section is about the article's subject ("broadcast"), so the words that name the
     * subject say nothing about which section is meant: rank the sections by the remaining words ("schedule"). */
    function refine(p, groups, procedural, trouble) {
      var subject = {};
      words(p.doc.title).forEach(function (x) { subject[x.stem] = 1; });
      var rest = groups.filter(function (g) { return !subject[g.stem]; });
      if (!rest.length && procedural && p.intro) rest = groups;                 // "how do I send a broadcast": every word is in the title, so look for the steps among all of them
      else if (!rest.length || rest.length === groups.length) return p;
      var restHard = rest.filter(function (g) { return !SOFT[g.stem]; }).length || rest.length;
      var best = null;
      for (var i = 0; i < passages.length; i++) {
        var q = passages[i];
        if (q.doc !== p.doc || (procedural && (q.intro || /\?$/.test(q.heading)))) continue;     // "how do I" wants the steps, not the introduction or a side question
        var r = score(q, rest, '', false, procedural, trouble);
        var ok = restHard <= 2 ? r.hard >= 0.97 && r.reach >= 0.5 : r.reach >= 0.6;
        var named = rest.reduce(function (n, g) { return n + (q.headStems.indexOf(g.stem) >= 0 ? 1 : 0); }, 0);     // a section named after the word is the one meant
        var sc = r.score * (1 + 0.6 * named);
        if (ok && r.score > 0 && (!best || sc > best.score)) best = { p: q, score: sc };
      }
      return best ? best.p : p;
    }

    function link(p) { return { docId: p.doc.id, title: p.doc.title, heading: p.heading, headingId: p.headingId }; }

    function ask(text, o) {
      o = o || {};
      var allowed = o.allowed || function () { return true; };
      var raw = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
      if (!raw) return { kind: 'empty' };
      var low = raw.toLowerCase().replace(/[!.,;:]+$/g, '').replace(/\s+/g, ' ').trim();
      if (RE_HELLO.test(low)) return { kind: 'smalltalk', reply: 'hello' };
      if (RE_THANKS.test(low)) return { kind: 'smalltalk', reply: 'thanks' };
      if (RE_BYE.test(low)) return { kind: 'smalltalk', reply: 'bye' };
      if (RE_HELP.test(low)) return { kind: 'help' };

      var corrected = [], groups = queryGroups(raw, corrected);
      var known = groups.filter(function (g) { return g.known || g.alts.length; });
      if (!known.length) return { kind: 'none', query: raw, unknownWords: groups.map(function (g) { return g.word; }) };

      var needy = known.length <= 2 && /(^(?:and|also|then|so|what about|how about|why)\b|\b(?:it|that|this|them|those|these|its|there|same)\b)/.test(low);
      var defining = /^(?:what(?:'?s| is| are| does)|whats|define|meaning of|explain|tell me about|about)\b/.test(low);
      var procedural = /^(?:how (?:do|can|to|should|would|could|does)|how-to|steps? |ways? to|where (?:do|can|to)|show me how)\b/.test(low);
      var trouble = groups.some(function (g) { return g.stem === 'not' || g.stem === 'stuck' || g.stem === 'blank' || g.stem === 'fail' || g.stem === 'wrong' || g.stem === 'slow' || (ALTS.issue || []).some(function (a) { return a.stem === g.stem; }) || g.stem === 'issue'; });
      var prev = needy && o.previous && o.previous.kind === 'answer' ? o.previous.best.docId : '';
      var ranked = [];
      for (var i = 0; i < passages.length; i++) {
        var p = passages[i];
        if (!allowed(p.doc)) continue;
        var r = score(p, groups, prev, defining, procedural, trouble);
        if (r.score > 0) ranked.push({ p: p, score: r.score, coverage: r.coverage, reach: r.reach, hard: r.hard });
      }
      ranked.sort(function (a, b) { return b.score - a.score || a.p.docIndex - b.p.docIndex || a.p.secIndex - b.p.secIndex || a.p.part - b.p.part; });
      if (!ranked.length) return { kind: 'none', query: raw };
      var top = ranked[0];
      var hardN = known.filter(function (g) { return !SOFT[g.stem]; }).length || known.length;
      /* one or two topic words must all be found (a synonym counts); longer questions may miss one */
      function good(q) { return hardN <= 2 ? q.hard >= 0.97 && q.reach >= 0.5 : q.reach >= (hardN >= 4 ? 0.55 : 0.6); }
      /* among the near-best passages prefer the one that covers the most of the question */
      for (var c = 1; c < ranked.length && c < 6; c++) {
        if (ranked[c].score >= top.score * 0.85 && ranked[c].reach > top.reach + 0.05) top = ranked[c];
      }

      /* closest other articles */
      function others(exceptDoc, minScore, minCover, limit) {
        var seen = {}, list = [];
        seen[exceptDoc] = 1;
        for (var k = 0; k < ranked.length && list.length < limit; k++) {
          var q = ranked[k];
          if (seen[q.p.doc.id] || q.score < minScore || q.reach < minCover) continue;
          seen[q.p.doc.id] = 1; list.push(link(q.p));
        }
        return list;
      }

      if (good(top)) {
        top = { p: refine(top.p, groups, procedural, trouble), score: top.score, coverage: top.coverage, reach: top.reach };
        var shownMd = expand(top.p);
        return {
          kind: 'answer', query: raw, corrected: corrected, followUp: !!prev,
          best: { docId: top.p.doc.id, title: top.p.doc.title, category: top.p.doc.category, audience: top.p.doc.audience, heading: top.p.heading, parent: top.p.parent,
            headingId: top.p.headingId, md: shownMd.md, truncated: shownMd.truncated },
          others: others(top.p.doc.id, top.score * 0.5, 0.5, 3),
          score: top.score, coverage: top.coverage, reach: top.reach,
        };
      }
      if (top.reach >= 0.6 || (groups.length === 1 && top.reach > 0.3)) {
        return { kind: 'weak', query: raw, corrected: corrected, suggestions: [link(top.p)].concat(others(top.p.doc.id, 0, 0.3, 2)), coverage: top.coverage, reach: top.reach };
      }
      return { kind: 'none', query: raw, corrected: corrected };
    }

    /** for maintainers and tests: the best passages for a question with their scores, no thresholds */
    function explain(text, limit) {
      var corrected = [], groups = queryGroups(text, corrected), out = [], low = String(text).toLowerCase().trim();
      var proc = /^(?:how (?:do|can|to|should|would|could|does)|how-to|steps? |ways? to|where (?:do|can|to)|show me how)\b/.test(low), def = /^(?:what(?:'?s| is| are| does)|whats|define|meaning of|explain|tell me about|about)\b/.test(low);
      passages.forEach(function (p) { var r = score(p, groups, '', def, proc, true); if (r.score > 0) out.push({ docId: p.doc.id, heading: p.heading, score: +r.score.toFixed(2), coverage: +r.coverage.toFixed(2) }); });
      out.sort(function (a, b) { return b.score - a.score; });
      return out.slice(0, limit || 8);
    }

    return { ask: ask, explain: explain, passages: N, vocabulary: vocab.length };
  }

  return { create: create, stem: stem, words: words, levenshtein: levenshtein };
});
