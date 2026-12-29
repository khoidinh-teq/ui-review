// Init script: forces data states by answering fetch/XHR in the page. RULES is replaced by the CLI.
// Rule: { match: "/api/orders", mode: "loading" | "error" | "empty" | "body", status?, body? }
(() => {
  const rules = __RULES__;
  window.__uiReviewMockHits = 0;
  const find = (url) => rules.find((r) => String(url).includes(r.match));
  const answer = (r) => ({
    status: r.status ?? (r.mode === "error" ? 500 : 200),
    text: JSON.stringify(r.body ?? (r.mode === "error" ? { message: "ui-review: simulated error" } : [])),
  });
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const rule = find(input?.url || input);
    if (!rule) return realFetch.call(this, input, init);
    window.__uiReviewMockHits++;
    if (rule.mode === "loading") return new Promise(() => {});
    const a = answer(rule);
    return Promise.resolve(new Response(a.text, { status: a.status, headers: { "content-type": "application/json" } }));
  };
  const { open, send } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__uiReviewUrl = url;
    return open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const rule = find(this.__uiReviewUrl);
    if (!rule) return send.call(this, body);
    window.__uiReviewMockHits++;
    if (rule.mode === "loading") return;
    const a = answer(rule);
    const fixed = {
      readyState: 4, status: a.status, statusText: String(a.status), responseText: a.text,
      response: this.responseType === "json" ? JSON.parse(a.text) : a.text, responseURL: String(this.__uiReviewUrl),
    };
    setTimeout(() => {
      for (const [k, value] of Object.entries(fixed)) Object.defineProperty(this, k, { value, configurable: true });
      this.getAllResponseHeaders = () => "content-type: application/json\r\n";
      this.getResponseHeader = (h) => (/^content-type$/i.test(h) ? "application/json" : null);
      for (const e of ["readystatechange", "load", "loadend"]) this.dispatchEvent(new ProgressEvent(e));
    }, 0);
  };
})();
