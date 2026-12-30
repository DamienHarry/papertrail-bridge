"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8").replaceAll("\r\n", "\n");
const hash = (code) => createHash("sha256").update(code).digest("base64");
function build() {
  const examples = Object.fromEntries(
    ["original", "updated", "manuscript"].map((name) => [
      name,
      JSON.parse(read("examples/keys/" + name + ".json")),
    ]),
  );
  examples.drafts = Object.fromEntries(
    ["before", "after", "copies", "revised", "rekeyed"].flatMap((name) =>
      ["", "-zh"].map((lang) => [
        name + lang,
        JSON.parse(read("examples/drafts/" + name + lang + ".json")),
      ]),
    ),
  );
  const demo = JSON.stringify(examples).replaceAll("<", "\\u003c");
  const css = "\n" + read("src/style.css") + "\n" + read("src/draft-view.css");
  const js = [
    "\n/*",
    read("LICENSE"),
    "*/",
    "(() => {",
    '"use strict";',
    read("src/keys.js"),
    read("src/drafts.js"),
    "const examples = " + demo + ";",
    read("src/app.js"),
    read("src/draft-view.js"),
    "})();\n",
  ].join("\n");
  if (/<\/script/i.test(js) || /<\/style/i.test(css))
    throw Error("Unexpected tag in bundled source");
  const values = {
    CSS: css,
    CSS_HASH: hash(css),
    JS: js,
    JS_HASH: hash(js),
    DRAFT_VIEW: read("src/draft-view.html"),
    DRAFT_DIALOGS: read("src/draft-dialogs.html"),
  };
  const template = read("src/index.html");
  for (const key of Object.keys(values)) {
    if (template.split("@@" + key + "@@").length !== 2)
      throw Error("Expected one marker for " + key);
  }
  return template.replace(/@@([A-Z_]+)@@/g, (_, k) => values[k]);
}
if (require.main === module) {
  const page = build();
  if (process.argv.includes("--check")) {
    if (read("index.html") !== page) throw Error("Run node build.cjs to update index.html.");
  } else fs.writeFileSync(path.join(__dirname, "index.html"), page);
}
module.exports = build;
