// API_BASE must be injected by the CI/CD deploy step — never commit a real URL here.
// Local dev: set window.CLOCKYN_CONSOLE_API_BASE before this file loads, or un-comment the localhost line.
const API_BASE = (function () {
  if (typeof window !== 'undefined' && window.CLOCKYN_CONSOLE_API_BASE) return window.CLOCKYN_CONSOLE_API_BASE;
  //return 'http://localhost:8080';
  if (typeof document !== 'undefined') {
    // Show a visible error in the Console UI so a misconfigured deploy is caught immediately.
    document.addEventListener('DOMContentLoaded', function () {
      var el = document.createElement('div');
      el.style.cssText = 'position:fixed;top:0;left:0;right:0;background:#c0001a;color:#fff;font:600 14px sans-serif;padding:12px 16px;z-index:9999;text-align:center';
      el.textContent = '⚠ Clockyn Console: API_BASE is not configured. Set window.CLOCKYN_CONSOLE_API_BASE before this script loads.';
      document.body.prepend(el);
    });
  }
  return '';
}());
const LOGO_URL = '../assets/images/clockyn-logo.png';
