const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

class FakeElement {
  constructor(dataset = {}) {
    this.dataset = dataset;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.hidden = false;
    this.value = "";
    this.textContent = "";
    this.open = false;
  }

  addEventListener(type, callback) {
    this.listeners[type] = callback;
  }

  append(child) {
    this.children.push(child);
  }

  replaceChildren() {
    this.children = [];
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  focus() {}
}

test("language picker searches the full language list and translates supported locales", () => {
  const picker = new FakeElement();
  const label = new FakeElement();
  const search = new FakeElement();
  const options = new FakeElement();
  const fallback = new FakeElement();
  const sampleText = new FakeElement({ i18n: "host.start" });
  const nextUpdateText = new FakeElement({ i18n: "desktop.nextUpdate" });
  const elements = new Map([
    ["#language-picker", picker],
    ["#language-label", label],
    ["#language-search", search],
    ["#language-options", options],
    ["#language-fallback", fallback],
  ]);
  const storage = new Map();
  const document = {
    documentElement: {},
    querySelector: (selector) => elements.get(selector) || null,
    querySelectorAll: (selector) => selector === "[data-i18n]" ? [sampleText, nextUpdateText] : [],
    createElement: () => new FakeElement(),
    dispatchEvent: () => {},
  };
  const window = {
    localStorage: {
      getItem: (key) => storage.get(key) || null,
      setItem: (key, value) => storage.set(key, value),
    },
  };

  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/language.js"), "utf8"), {
    CustomEvent: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    document,
    window,
  });

  assert.ok(window.topinLanguage.languages.length >= 250);
  assert.ok(window.topinLanguage.search("Arabic").some((language) => language.code === "ar"));
  assert.equal(nextUpdateText.textContent, "下次更新：2027年2月以后。");
  window.topinLanguage.setLanguage("en");
  assert.equal(document.documentElement.lang, "en");
  assert.equal(sampleText.textContent, "Choose a screen and start");
  assert.equal(nextUpdateText.textContent, "Next update: after February 2027.");
  assert.ok(window.topinLanguage.search("Japanese").some((language) => language.code === "ja"));
  window.topinLanguage.setLanguage("fr");
  assert.equal(sampleText.textContent, "Choisir un écran et démarrer");
  window.topinLanguage.setLanguage("sw");
  assert.equal(sampleText.textContent, "Choose a screen and start");
  assert.match(fallback.textContent, /English/);
  assert.equal(storage.get("topin-language"), "sw");
});
