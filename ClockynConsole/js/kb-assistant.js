/* Knowledge Base assistant: the chat window on pages/kb.html. It answers from the articles with js/kb-answer.js. No AI, no network.
 *
 * The page owns the articles (kb/index.json and the loaded documents). It calls KbAssistant.init() with small helpers; this file builds the
 * launcher button and the chat panel, reads every article once (the first question), and shows the best passage as the article's own Markdown.
 *
 * init({
 *   getIndex()         -> kb/index.json as loaded (or null while it loads)
 *   getDocs()          -> { slug: { sections, ... } } the page's loaded documents
 *   ensureAll(cb)      -> Promise: every article loaded (the page's search uses the same one)
 *   failedCount()      -> how many articles could not be read
 *   allowed(doc)       -> the page's audience filter
 *   audienceLabel()    -> text for the audience in use ("For everyone", "For operators", ...)
 *   route()            -> show whatever the address bar says (used when a link points to the page already shown)
 *   copyText(text, ok) -> copy to the clipboard with the page's toast
 * })
 * KbAssistant.reset()  forget the engine (the page reloaded its articles);  .audienceChanged()  the audience chips changed.
 */
(function () {
  'use strict';
  var R = window.KbRender, A = window.KbAnswer;
  if (!R || !A) return;

  var cfg = null, engine = null, building = null, last = null, busy = false, built = false;
  var els = {}, openFocus = null;
  var STARTERS = ['How do I send a broadcast?', 'How do I sign in?', 'What can each role do?', 'How do I add a coupon?', 'Something is not working'];
  var esc = R.esc;

  function $(id) { return document.getElementById(id); }
  function narrow() { return window.matchMedia('(max-width: 640px)').matches; }

  /* ───────────────────────── markup ───────────────────────── */
  var ICON_BOOK = '<svg class="kba-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7"/><path d="M9 11h5"/></svg>';
  var ICON_SEND = '<svg class="kba-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>';
  var ICON_CLOSE = '<svg class="kba-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  var ICON_CLEAR = '<svg class="kba-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/></svg>';

  function build() {
    if (built) return;
    built = true;
    var launch = document.createElement('button');
    launch.type = 'button'; launch.id = 'kba-launch'; launch.className = 'kba-launch';
    launch.setAttribute('aria-haspopup', 'dialog'); launch.setAttribute('aria-expanded', 'false'); launch.setAttribute('aria-controls', 'kba-panel');
    launch.innerHTML = ICON_BOOK + '<span>Ask the KB</span>';

    var panel = document.createElement('section');
    panel.id = 'kba-panel'; panel.className = 'kba-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false'); panel.setAttribute('aria-labelledby', 'kba-title');
    panel.innerHTML =
      '<header class="kba-head">' +
        '<div class="kba-head-text"><h2 id="kba-title">Ask the knowledge base</h2><p id="kba-scope" class="kba-scope"></p></div>' +
        '<button type="button" class="kba-iconbtn" id="kba-clear" aria-label="Clear the conversation" title="Clear the conversation">' + ICON_CLEAR + '</button>' +
        '<button type="button" class="kba-iconbtn" id="kba-close" aria-label="Close the assistant" title="Close">' + ICON_CLOSE + '</button>' +
      '</header>' +
      '<div class="kba-log" id="kba-log" role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation" tabindex="0"></div>' +
      '<form class="kba-form" id="kba-form" autocomplete="off">' +
        '<label class="sr-only" for="kba-input">Your question</label>' +
        '<textarea id="kba-input" rows="1" maxlength="300" placeholder="Ask a question, for example: How do I send a broadcast?" spellcheck="true"></textarea>' +
        '<button type="submit" class="kba-send" id="kba-send" aria-label="Send the question">' + ICON_SEND + '</button>' +
      '</form>' +
      '<p class="kba-foot">Answers are copied from the articles. This is a search, not an AI.</p>';
    document.body.appendChild(launch);
    document.body.appendChild(panel);
    document.body.classList.add('kba-on');
    els = { launch: launch, panel: panel, log: $('kba-log'), input: $('kba-input'), form: $('kba-form'), send: $('kba-send'), scope: $('kba-scope') };

    launch.addEventListener('click', openPanel);
    $('kba-close').addEventListener('click', function () { closePanel(true); });
    $('kba-clear').addEventListener('click', function () { clearChat(); els.input.focus(); });
    els.form.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    els.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    els.input.addEventListener('input', grow);
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePanel(true); }
    });
    els.log.addEventListener('click', onLogClick);
    window.addEventListener('resize', syncModal);
    /* one floating panel at a time: opening the live-chat button closes this one, and this one closes the live chat */
    document.addEventListener('click', function (e) {
      var fab = e.target && e.target.closest && e.target.closest('.ck-chat-fab');
      if (fab && !els.panel.hidden && fab.getAttribute('aria-expanded') !== 'true') closePanel(false);
    }, true);
    showWelcome();
    updateScope();
  }

  /* ───────────────────────── open / close ───────────────────────── */
  function openPanel() {
    build();
    var fab = document.querySelector('.ck-chat-fab[aria-expanded="true"]');
    if (fab) fab.click();                                         // close the live chat panel that sits in the same corner
    openFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : els.launch;
    els.panel.hidden = false;
    els.launch.hidden = true;
    els.launch.setAttribute('aria-expanded', 'true');
    syncModal();
    updateScope();
    els.input.focus();
    scrollEnd();
  }
  function closePanel(restoreFocus) {
    if (!built || els.panel.hidden) return;
    els.panel.hidden = true;
    els.launch.hidden = false;
    els.launch.setAttribute('aria-expanded', 'false');
    setInert(false);
    els.panel.setAttribute('aria-modal', 'false');
    if (restoreFocus) els.launch.focus();
  }
  /* on a phone the panel covers the page: the page behind it must not take focus */
  function syncModal() {
    if (!built || els.panel.hidden) return;
    var modal = narrow();
    els.panel.setAttribute('aria-modal', modal ? 'true' : 'false');
    setInert(modal);
  }
  function setInert(on) {
    ['.main', '.sidebar'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    });
  }

  /* ───────────────────────── messages ───────────────────────── */
  function scrollEnd() { els.log.scrollTop = els.log.scrollHeight; }
  function add(cls, html, label) {
    var div = document.createElement('div');
    div.className = 'kba-msg ' + cls;
    if (label) div.setAttribute('aria-label', label);
    div.innerHTML = html;
    els.log.appendChild(div);
    return div;
  }
  function chips(list) {
    return '<div class="kba-chips" role="group" aria-label="Suggested questions">' + list.map(function (q) {
      return '<button type="button" class="kba-chip" data-q="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('') + '</div>';
  }
  function showWelcome() {
    els.log.innerHTML = '';
    add('kba-bot', '<p>Hello. Ask me how something works in the console and I will show you the part of the knowledge base that answers it.</p>' +
      '<p class="kba-dim">I find and copy text from the articles. If the answer is not written there, I will say so.</p>' + chips(STARTERS));
  }
  function clearChat() {
    last = null; busy = false;
    showWelcome();
    els.send.disabled = false;
  }
  function updateScope() {
    if (!built || !cfg) return;
    els.scope.textContent = 'Searching: ' + (cfg.audienceLabel ? cfg.audienceLabel() : 'all articles');
  }

  function href(link) { return '#' + link.docId + (link.headingId ? '/' + link.headingId : ''); }
  function where(link) { return link.heading && link.heading !== link.title ? link.title + ' › ' + link.heading : link.title; }
  function linkHtml(link) { return '<a href="' + esc(href(link)) + '">' + esc(where(link)) + '</a>'; }

  function answerHtml(r) {
    var b = r.best, rendered = R.render(b.md, { slug: b.docId }).html;
    var crumb = '<a href="' + esc(href(b)) + '">' + esc(b.title) + '</a>' + (b.parent ? ' › ' + esc(b.parent) : '') + (b.heading ? ' › ' + esc(b.heading) : '');
    var html = '<p class="kba-from"><span>From</span> ' + crumb + '</p>';
    if (r.corrected && r.corrected.length) {
      html += '<p class="kba-dim">Showing results for ' + r.corrected.map(function (c) { return '“' + esc(c.to) + '”'; }).join(', ') +
        ' (you typed ' + r.corrected.map(function (c) { return '“' + esc(c.from) + '”'; }).join(', ') + ').</p>';
    }
    html += '<div class="kb-body kba-body">' + rendered + '</div>';
    if (b.truncated) html += '<p class="kba-dim">There is more in the article.</p>';
    html += '<div class="kba-actions"><a class="btn btn-primary btn-sm kba-open" href="' + esc(href(b)) + '">Open in the article</a></div>';
    if (r.others && r.others.length) {
      html += '<div class="kba-also"><span>Also see</span><ul>' + r.others.map(function (o) { return '<li>' + linkHtml(o) + '</li>'; }).join('') + '</ul></div>';
    }
    return html;
  }

  function reply(r) {
    switch (r.kind) {
      case 'answer': return add('kba-bot kba-answer', answerHtml(r), 'Answer');
      case 'weak':
        return add('kba-bot', '<p>I am not sure I found what you are looking for. These are the closest parts of the knowledge base:</p>' +
          '<ul class="kba-list">' + r.suggestions.map(function (s) { return '<li>' + linkHtml(s) + '</li>'; }).join('') + '</ul>' +
          '<p class="kba-dim">Try asking again with the name of the page or the task.</p>');
      case 'none':
        return add('kba-bot', '<p>I could not find that in the knowledge base.</p><p class="kba-dim">Try other words, or name the page or the task, for example “organizations”, “coupon” or “export”. ' +
          'If it is something the articles do not cover, ask the console maintainer.</p>' + chips(STARTERS.slice(0, 3)));
      case 'help':
        return add('kba-bot', '<p>I answer questions about the Clockyn Console from its knowledge base: every page, every task, who may do what, and what to do when something goes wrong.</p>' +
          '<p class="kba-dim">I do not use AI and I do not make anything up: I find the best matching part of the articles and show it as written. I cannot see live data such as how many companies signed up.</p>' + chips(STARTERS));
      case 'smalltalk':
        if (r.reply === 'hello') return add('kba-bot', '<p>Hello. What would you like to know about the console?</p>' + chips(STARTERS.slice(0, 3)));
        if (r.reply === 'thanks') return add('kba-bot', '<p>You are welcome. Ask me anything else about the console.</p>');
        return add('kba-bot', '<p>Goodbye. I am here whenever you need the knowledge base.</p>');
      default: return null;
    }
  }

  /* ───────────────────────── asking ───────────────────────── */
  function buildEngine() {
    if (engine) return Promise.resolve(engine);
    if (building) return building;
    var gen = ++generation;
    building = cfg.ensureAll().then(function () {
      if (gen !== generation) throw new Error('reloaded');
      var index = cfg.getIndex(), docs = cfg.getDocs(), list = [];
      (index ? index.docs : []).forEach(function (d) { if (docs[d.id] && docs[d.id].sections) list.push({ doc: d, sections: docs[d.id].sections }); });
      engine = A.create(list, { stripInline: R.stripInline });
      building = null;
      return engine;
    }, function (e) { building = null; throw e; });
    return building;
  }
  var generation = 0;

  function submit() {
    var text = els.input.value.replace(/\s+/g, ' ').trim();
    if (!text || busy || !cfg) return;
    ask(text);
  }
  function ask(text) {
    busy = true; els.send.disabled = true;
    add('kba-user', '<p>' + esc(text) + '</p>', 'You asked');
    els.input.value = ''; grow();
    var wait = engine ? null : add('kba-bot kba-wait', '<p role="status">Reading the knowledge base…</p>');
    scrollEnd();
    buildEngine().then(function (eng) {
      if (wait && wait.parentNode) wait.parentNode.removeChild(wait);
      var r = eng.ask(text, { allowed: cfg.allowed, previous: last });
      var msg = reply(r);
      if (r.kind === 'answer') last = r;
      var failed = cfg.failedCount ? cfg.failedCount() : 0;
      if (failed && msg && (r.kind === 'none' || r.kind === 'weak' || r.kind === 'answer')) msg.insertAdjacentHTML('beforeend', '<p class="kba-dim">' + failed + ' article' + (failed === 1 ? '' : 's') + ' could not be read, so the answer may be missing.</p>');
      finish(msg);
    }, function (e) {
      if (wait && wait.parentNode) wait.parentNode.removeChild(wait);
      if (e && e.message === 'reloaded') { engine = null; building = null; busy = false; els.send.disabled = false; ask(text); return; }
      var msg = add('kba-bot kba-error', '<p role="alert">I could not read the knowledge base just now. Check your connection and ask again.</p>');
      finish(msg);
    });
  }
  function finish(msg) {
    busy = false; els.send.disabled = false;
    if (msg) {                                                    // start reading at the top of the new answer
      var top = msg.offsetTop - 8;
      els.log.scrollTop = Math.max(0, top);
    } else scrollEnd();
    els.input.focus();
  }
  function grow() {
    var t = els.input;
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 110) + 'px';
  }

  function onLogClick(e) {
    var chip = e.target.closest && e.target.closest('.kba-chip');
    if (chip) { ask(chip.getAttribute('data-q')); return; }
    var copy = e.target.closest && e.target.closest('.kb-copy');
    if (copy) {
      var code = copy.parentNode.querySelector('code');
      if (cfg.copyText) cfg.copyText(code ? code.textContent : '', 'Code copied');
      return;
    }
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    var m = /^(?:kb\.html)?(#.+)$/.exec(h);
    if (!m) return;                                               // an external link opens in its own tab
    var target = m[1];
    if (location.hash === target) { e.preventDefault(); cfg.route(); }
    else if (h !== target) { e.preventDefault(); location.hash = target; }
    if (narrow()) closePanel(false);                              // the panel covers the page on a phone
  }

  /* ───────────────────────── public ───────────────────────── */
  function init(c) {
    cfg = c;
    build();
  }
  function reset() { engine = null; building = null; last = null; generation++; }

  window.KbAssistant = { init: init, reset: reset, audienceChanged: updateScope, open: function () { if (built) openPanel(); }, close: function () { closePanel(false); } };
})();
