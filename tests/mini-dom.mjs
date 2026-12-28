// A small HTML parser for the playground's starter templates, so the Node tests can run the
// scanner the browser runs on DOMParser's output. It handles what the templates use:
// elements with double-quoted or bare attributes, void elements, comments and text. It
// throws on anything else, including a tag closed out of order.
const VOID = new Set(["br", "hr", "img", "input", "link", "meta"]);
const TOKEN = /<!--[\s\S]*?-->|<\/([A-Za-z][\w-]*)\s*>|<([A-Za-z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|[^<]+/y;
const SELECTOR = /^([A-Za-z][\w-]*)?(?:\[([\w-]+)\])?$/;

class Element {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    this.childNodes = [];
  }

  get textContent() { return this.childNodes.map((node) => (typeof node === "string" ? node : node.textContent)).join(""); }

  getAttribute(name) { return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null; }

  hasAttribute(name) { return Object.hasOwn(this.attrs, name); }

  /** A comma list of `tag`, `[attr]` or `tag[attr]`. */
  matches(selectors) {
    return selectors.split(",").some((selector) => {
      const parts = selector.trim().match(SELECTOR);
      if (!parts) throw new Error(`mini-dom cannot match ${selector}`);
      const [, tag, attr] = parts;
      return (!tag || this.tagName === tag.toUpperCase()) && (!attr || this.hasAttribute(attr));
    });
  }

  querySelectorAll(selectors) {
    const found = [];
    for (const node of this.childNodes) {
      if (typeof node === "string") continue;
      if (node.matches(selectors)) found.push(node);
      found.push(...node.querySelectorAll(selectors));
    }
    return found;
  }

  querySelector(selectors) { return this.querySelectorAll(selectors)[0] || null; }
}

/** Parse an HTML fragment into a root element that holds it. */
export function parseHtml(html) {
  const stack = [new Element("body")];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < html.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(html);
    if (!match) throw new Error(`mini-dom cannot read the HTML at: ${html.slice(at, at + 40)}`);
    const [token, closing, opening, attributes] = match;
    if (token.startsWith("<!--")) continue;
    const parent = stack.at(-1);
    if (closing) {
      if (parent.tagName !== closing.toUpperCase()) throw new Error(`</${closing}> closes <${parent.tagName.toLowerCase()}>`);
      stack.pop();
    } else if (opening) {
      const element = new Element(opening, Object.fromEntries([...attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], m[2] ?? ""])));
      parent.childNodes.push(element);
      if (!VOID.has(opening.toLowerCase())) stack.push(element);
    } else parent.childNodes.push(token);
  }
  if (stack.length !== 1) throw new Error(`<${stack.at(-1).tagName.toLowerCase()}> is never closed`);
  return stack[0];
}
