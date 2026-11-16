import worker from "../server.js";

export const call = (path, { env = {}, method = "GET", headers = {} } = {}) =>
  worker.fetch(new Request(`https://proxy.test${path}`, { method, headers }), env, {});

// Minimal recording stand-in for Cloudflare's HTMLRewriter (not available in Node).
// It only records .on() registrations so handler logic can be driven with fake elements.
export class FakeRewriter {
  static last = null;
  constructor() {
    this.handlers = [];
    FakeRewriter.last = this;
  }
  on(selector, handler) {
    this.handlers.push({ selector, handler });
    return this;
  }
  transform(res) {
    res.headers.set("X-Fake-Rewritten", "1");
    return res;
  }
}

export const fakeElement = (attrs = {}) => {
  const el = {
    removed: false,
    prepended: null,
    getAttribute: (n) => (n in attrs ? attrs[n] : null),
    remove() {
      el.removed = true;
    },
    prepend(html) {
      el.prepended = html;
    },
  };
  return el;
};
