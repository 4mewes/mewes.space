const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../pigeon-webring.js"), "utf8");

function load(config = {}, { nested = false, random = 0.5, attributes = {}, scriptAvailable = true } = {}) {
  const timers = new Map();
  let timerId = 0;
  function element(tagName) {
    return {
      tagName,
      children: [],
      attributes: {},
      style: { setProperty() {} },
      setAttribute(name, value) { this.attributes[name] = value; },
      appendChild(child) { this.children.push(child); }
    };
  }
  const document = {
    currentScript: scriptAvailable ? {
      src: "https://mewes.space/webring/pigeon-webring.js",
      getAttribute(name) { return attributes[name] ?? null; }
    } : null,
    body: element("body"),
    head: element("head"),
    createElement: element,
    querySelector() { return null; },
    addEventListener() {}
  };
  const settings = { sites: [], heartbeatEndpoint: "", ...config };
  const window = {
    location: new URL("https://member.example/"),
    addEventListener() {},
    setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); }
  };
  if (nested) window.PigeonWebring = { config: settings };
  else window.PigeonWebringConfig = settings;
  const math = Object.create(Math);
  math.random = () => random;
  const context = vm.createContext({ window, document, URL, Image: function () {}, Math: math });
  vm.runInContext(source, context);
  return {
    api: window.PigeonWebring,
    document,
    timers,
    firstDelay: [...timers.values()][0].delay,
    reload() { vm.runInContext(source, context); }
  };
}

test("unconfigured embeds keep the 2–7 second arrival range and original badge class", () => {
  assert.equal(load({}, { random: 0 }).firstDelay, 2000);
  const runtime = load({}, { random: 1 });
  assert.equal(runtime.firstDelay, 7000);
  assert.equal(runtime.document.body.children[0].className, "pigeon-webring-info");
});

test("legacy fixed delay still supports a minute and an immediate arrival", () => {
  assert.equal(load({ initialDelayMs: 60000 }).firstDelay, 60000);
  assert.equal(load({ initialDelayMs: 0 }).firstDelay, 0);
});

test("the supplied minimum/maximum delay config still waits one minute", () => {
  assert.equal(load({ initialDelayMinMs: 60000, initialDelayMaxMs: 60000 }).firstDelay, 60000);
});

test("explicit timing ranges retain priority over the legacy fixed delay", () => {
  assert.equal(load({ initialDelayMs: 1000, initialDelayMinMs: 4000, initialDelayMaxMs: 6000 }).firstDelay, 5000);
});

test("the older PigeonWebring.config form supports delay and position", () => {
  const runtime = load({ initialDelayMs: 60000, infoPosition: "top-right" }, { nested: true });
  assert.equal(runtime.firstDelay, 60000);
  assert.equal(runtime.document.body.children[0].className, "pigeon-webring-info pigeon-webring-info--top-right");
});

for (const position of ["top-left", "top-right", "bottom-left"]) {
  test(`badge supports ${position} while retaining the original CSS class`, () => {
    assert.equal(load({ infoPosition: position }).document.body.children[0].className,
      `pigeon-webring-info pigeon-webring-info--${position}`);
  });
}

test("the default corner and invalid positions retain the original badge", () => {
  for (const infoPosition of ["bottom-right", "sideways", null, 42]) {
    assert.equal(load({ infoPosition }).document.body.children[0].className, "pigeon-webring-info");
  }
});

test("hiding the badge and including the script twice still work", () => {
  assert.equal(load({ showInfoLink: false }).document.body.children.length, 0);
  const runtime = load({ infoPosition: "top-left" });
  runtime.reload();
  assert.equal(runtime.document.body.children.length, 1);
  assert.equal(runtime.document.head.children.length, 1);
  assert.equal(runtime.timers.size, 1);
});

test("the delay attribute sets a fixed base with an automatic 0–5000ms offset", () => {
  for (const delay of ["60000", "0", " 1200 ", "2147478647"]) {
    const attributes = { "intitial-delay-ms": delay };
    for (const random of [0, 0.5, 1]) {
      const runtime = load({}, { attributes, random });
      assert.equal(runtime.api.config.initialDelayMs, Number(delay));
      assert.equal(runtime.firstDelay, Number(delay) + random * 5000);
    }
  }
});

test("script attributes override the corresponding settings in either legacy config form", () => {
  for (const nested of [false, true]) {
    const config = { initialDelayMs: 800, initialDelayMinMs: 1000, initialDelayMaxMs: 1500, infoPosition: "bottom-left", infoText: "custom badge" };
    const attributes = { "intitial-delay-ms": "60000", position: "top-right" };
    const runtime = load(config, { nested, attributes });
    assert.equal(runtime.firstDelay, 62500);
    assert.equal(runtime.api.config.initialDelayMs, 60000);
    assert.equal(runtime.api.config.infoText, "custom badge");
    assert.equal(runtime.document.body.children[0].className, "pigeon-webring-info pigeon-webring-info--top-right");
    assert.equal(config.infoPosition, "bottom-left");
  }
});

test("invalid delay attributes retain the existing configuration", () => {
  for (const delay of ["", " ", "-1", "1.5", "later", "2000-7000", "7000-2000", "1-2-3", "Infinity", "2147478648", "2147483648", "0-2147483648", "60000ms"]) {
    const attributes = { "intitial-delay-ms": delay };
    assert.equal(load({}, { attributes }).firstDelay, 4500, delay);
    assert.equal(load({ initialDelayMs: 60000 }, { attributes }).firstDelay, 60000, delay);
  }
});

test("position attributes support all corners and ignore invalid values", () => {
  for (const position of ["bottom-right", "bottom-left", "top-right", "top-left"]) {
    assert.equal(load({}, { attributes: { position: ` ${position} ` } }).api.config.infoPosition, position);
  }
  assert.equal(load({ infoPosition: "top-left", initialDelayMs: 60000 }, { attributes: { position: "sideways" } }).api.config.infoPosition, "top-left");
  assert.equal(load({ initialDelayMs: 60000 }, { attributes: { position: "top-left" } }).firstDelay, 60000);
});

test("the published snippet uses one script tag and the unchanged default behavior", () => {
  const page = fs.readFileSync(path.join(__dirname, "../../pages/webring.html"), "utf8");
  const snippet = page.match(/<code id="pigeon-webring-embed">([\s\S]*?)<\/code>/)[1]
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  assert.equal((snippet.match(/<script/g) || []).length, 1);
  assert.ok(!snippet.includes("PigeonWebringConfig"));
  const attributes = Object.fromEntries([...snippet.matchAll(/([\w-]+)="([^"]*)"/g)].map(match => [match[1], match[2]]));
  assert.equal(attributes["intitial-delay-ms"], "2000");
  assert.equal(load({}, { attributes, random: 0 }).firstDelay, 2000);
  assert.equal(load({}, { attributes, random: 1 }).firstDelay, 7000);
  assert.equal(load({}, { attributes }).document.body.children[0].className, "pigeon-webring-info");
});

test("missing document.currentScript preserves legacy configuration", () => {
  assert.equal(load({ initialDelayMs: 60000 }, { scriptAvailable: false }).firstDelay, 60000);
});
