/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from "vitest";
import { localize, pageMessages, tagsOf } from "./localize";

const page = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.body;
};

const using =
  (dictionary: Record<string, string>) =>
  (text: string): string =>
    dictionary[text] ?? text;

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("pageMessages", () => {
  it("names plain texts and translated attributes, each once", () => {
    const body = page(`<button title="Delete this board">Delete</button><button aria-label="Delete">Delete</button><input placeholder="At least 12 characters">`);
    expect(pageMessages(body)).toEqual(["Delete", "Delete this board", "At least 12 characters"]);
  });

  it("collapses the whitespace of wrapped lines", () => {
    expect(pageMessages(page("<p>\n  Your boards stay\n  on your device.\n</p>"))).toEqual(["Your boards stay on your device."]);
  });

  it("keeps elements inside a sentence as numbered tags", () => {
    expect(pageMessages(page("<p>Choose <strong>New</strong> to start, see <em>the tour</em>.</p>"))).toEqual(["Choose <0>New</0> to start, see <1>the tour</1>."]);
  });

  it("makes keys and empty elements their own messages, referred to by a tag", () => {
    expect(pageMessages(page("<dd>hold <kbd>Alt</kbd></dd><p>after <strong id=days></strong> without changes</p>"))).toEqual([
      "hold <0/>",
      "Alt",
      "after <0/> without changes",
    ]);
  });

  it("leaves fields and icons at either end out of the message", () => {
    const body = page(`<label>Your name <input name="name"></label><label><input type="checkbox"> Show password</label><button><svg></svg>Undo</button>`);
    expect(pageMessages(body)).toEqual(["Your name", "Show password", "Undo"]);
  });

  it("skips what has no word in it", () => {
    expect(pageMessages(page(`<button title="100 %">A+</button><span>100%</span><dd><kbd>V</kbd> + <kbd>Z</kbd></dd>`))).toEqual([]);
  });

  it("skips elements marked translate=no and everything in them", () => {
    expect(pageMessages(page(`<strong translate="no">Tafel</strong><ul translate="no"><li title="Licence">MIT licence</li></ul><p>Made with <b translate="no">Tafel</b> today</p>`))).toEqual([
      "Made with <0/> today",
    ]);
  });
});

describe("localize", () => {
  it("translates texts and attributes", () => {
    const body = page(`<button title="Delete this board">Delete</button>`);
    localize(body, using({ Delete: "Löschen", "Delete this board": "Dieses Board löschen" }));
    expect(body.innerHTML).toBe(`<button title="Dieses Board löschen">Löschen</button>`);
  });

  it("leaves untranslated texts untouched", () => {
    const html = `<p>Choose <strong>New</strong> to start.</p>`;
    const body = page(html);
    localize(body, using({}));
    expect(body.innerHTML).toBe(html);
  });

  it("moves the very same elements into the translated sentence", () => {
    const body = page(`<dd>hold <kbd>Alt</kbd></dd><p>Choose <strong id="new">New</strong> to start.</p>`);
    const key = body.querySelector("kbd");
    const strong = body.querySelector("strong");
    localize(body, using({ "hold <0/>": "<0/> gedrückt halten", "Choose <0>New</0> to start.": "Mit <0>Neu</0> beginnst du." }));
    expect(body.innerHTML).toBe(`<dd><kbd>Alt</kbd> gedrückt halten</dd><p>Mit <strong id="new">Neu</strong> beginnst du.</p>`);
    expect(body.querySelector("kbd")).toBe(key);
    expect(body.querySelector("strong")).toBe(strong);
  });

  it("translates a key on its own as well as the sentence around it", () => {
    const body = page(`<dd><kbd>Ctrl</kbd> + <kbd>Shift</kbd> or <kbd>Del</kbd></dd>`);
    localize(body, using({ "<0/> + <1/> or <2/>": "<0/> + <1/> oder <2/>", Ctrl: "Strg", Shift: "Umschalt", Del: "Entf" }));
    expect(body.textContent).toBe("Strg + Umschalt oder Entf");
  });

  it("keeps fields where they are, with the space between field and text", () => {
    const body = page(`<label>Your name <input name="name"></label><label><input type="checkbox"> Show password</label>`);
    localize(body, using({ "Your name": "Dein Name", "Show password": "Passwort anzeigen" }));
    expect(body.innerHTML).toBe(`<label>Dein Name <input name="name"></label><label><input type="checkbox"> Passwort anzeigen</label>`);
  });

  it("handles tags nested in tags", () => {
    const body = page(`<p>Made in 2026<span id="v"> (version <b id="label"></b>)</span>: <a href="#">source</a></p>`);
    localize(body, using({ "Made in 2026<0> (version <1/>)</0>: <2>source</2>": "<2>Quellcode</2>, 2026<0> (Version <1/>)</0>" }));
    expect(body.innerHTML).toBe(`<p><a href="#">Quellcode</a>, 2026<span id="v"> (Version <b id="label"></b>)</span></p>`);
  });

  it("keeps the English text when a translation drops, repeats or misnests a tag", () => {
    const html = `<p>Choose <strong>New</strong> or <em>Import</em> now.</p>`;
    for (const broken of ["Nur <0>Neu</0>.", "<0>Neu</0> und <0>Neu</0> und <1>Import</1>", "<0>Neu <1>Import</0></1>", "<0>Neu</0> <1>Import</1> <2>mehr</2>"]) {
      const body = page(html);
      localize(body, using({ "Choose <0>New</0> or <1>Import</1> now.": broken }));
      expect(body.innerHTML).toBe(html);
    }
  });

  it("writes translations as text, never as markup", () => {
    const body = page(`<p>Hello there</p>`);
    localize(body, using({ "Hello there": `<img src=x onerror=alert(1)> & <b>fett</b>` }));
    expect(body.querySelector("img, b")).toBeNull();
  });
});

describe("tagsOf", () => {
  it("lists each tag once, however it is written", () => {
    expect(tagsOf("<1>b</1> and <0/>")).toEqual(["0", "1"]);
  });
});
