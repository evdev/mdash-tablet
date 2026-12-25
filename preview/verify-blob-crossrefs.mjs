#!/usr/bin/env node
// Cross-chunk reference audit for split JS blobs.
// Run: node preview/verify-blob-crossrefs.mjs  (after npm run build)

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const upload = join(root, "dist", "upload");
const srcApp = join(root, "src", "app.js");
const srcPre = join(root, "src", "app-pre.js");

const MLD_SPLIT_CORE = "// __MLD_SPLIT_CORE__";
const MLD_SPLIT = "// __MLD_SPLIT__";
const MLD_SPLIT2 = "// __MLD_SPLIT2__";
const MLD_SPLIT3 = "// __MLD_SPLIT3__";

const CHUNKS = [
  "mdt-app.js",
  "mdt-app-core.js",
  "mdt-app-post.js",
  "mdt-app-post2.js",
  "mdt-app-post3.js",
];

let failures = 0;
function fail(msg) {
  failures++;
  console.error("FAIL:", msg);
}
function ok(msg) {
  console.log("ok:", msg);
}

function parseTopLevelIdsFromLines(text) {
  const ids = new Set();
  for (const line of text.split("\n")) {
    if (!line.startsWith("  ")) continue;
    let m = line.match(/^  (?:let|const) ([A-Za-z_$][\w$]*)/);
    if (m) {
      ids.add(m[1]);
      continue;
    }
    m = line.match(/^  (?:async )?function ([A-Za-z_$][\w$]*)/);
    if (m) ids.add(m[1]);
  }
  return ids;
}

function stripStringsAndComments(code) {
  const parts = [];
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === "/" && code[i + 1] === "/") {
      i += 2;
      while (i < code.length && code[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const q = ch;
      i++;
      while (i < code.length) {
        if (code[i] === "\\") {
          i += 2;
          continue;
        }
        if (code[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    const start = i;
    while (i < code.length) {
      const c = code[i];
      if (c === '"' || c === "'" || c === "`") break;
      if (c === "/" && (code[i + 1] === "/" || code[i + 1] === "*")) break;
      i++;
    }
    parts.push(code.slice(start, i));
    i = start + parts[parts.length - 1].length;
  }
  return parts.join("");
}

function countBareRefs(code, symbol) {
  const escaped = symbol.replace(/\$/g, "\\$");
  const re = new RegExp(
    `(?<!(?:const|let|var|function|async function) )\\b${escaped}\\b`,
    "g"
  );
  const stripped = stripStringsAndComments(code);
  let count = 0;
  for (const m of stripped.matchAll(re)) {
    const before = stripped.slice(0, m.index);
    const after = stripped.slice(m.index + symbol.length);
    if (/^\s*:/.test(after) && /[{,]\s*$/.test(before)) continue;
    count++;
  }
  return count;
}

function isAllowedForwardRef(partSource, symbol) {
  const esc = symbol.replace(/\$/g, "\\$");
  if (new RegExp(`postCall\\(\\s*["'\`]${esc}["'\`]`).test(partSource)) return true;
  if (new RegExp(`__MLD[^\\n;]{0,120}${esc}`).test(partSource)) return true;
  if (new RegExp(`globalThis\\.\\__MLD\\?\\.\\[?["'\`]${esc}["'\`]\\]?`).test(partSource)) return true;
  return false;
}

function splitSourceParts() {
  const raw = readFileSync(srcApp, "utf8");
  const splitCoreIdx = raw.indexOf(MLD_SPLIT_CORE);
  const split1Idx = raw.indexOf(MLD_SPLIT);
  const split2Idx = raw.indexOf(MLD_SPLIT2);
  const split3Idx = raw.indexOf(MLD_SPLIT3);
  if (splitCoreIdx < 0 || split1Idx < 0 || split2Idx < 0 || split3Idx < 0) {
    throw new Error("Missing split markers in src/app.js");
  }
  return {
    part1: raw.slice(0, splitCoreIdx),
    core: raw.slice(splitCoreIdx + MLD_SPLIT_CORE.length, split1Idx),
    post: raw.slice(split1Idx + MLD_SPLIT.length, split2Idx),
    post2: raw.slice(split2Idx + MLD_SPLIT2.length, split3Idx),
    post3: raw.slice(split3Idx + MLD_SPLIT3.length),
  };
}

function auditSourceCrossRefs() {
  const parts = splitSourceParts();
  const order = ["part1", "core", "post", "post2", "post3"];
  const idsByPart = {};
  for (const k of order) idsByPart[k] = parseTopLevelIdsFromLines(parts[k]);
  const preIds = parseTopLevelIdsFromLines(readFileSync(srcPre, "utf8"));

  // Part 1 must not bare-reference symbols that only exist in later chunks.
  const part1Available = new Set([...preIds, ...idsByPart.part1]);
  const laterOnlyFromPart1 = new Set();
  for (const k of order.slice(1)) {
    for (const id of idsByPart[k]) {
      if (!part1Available.has(id)) laterOnlyFromPart1.add(id);
    }
  }
  const part1Offenders = [];
  for (const id of laterOnlyFromPart1) {
    if (!countBareRefs(parts.part1, id)) continue;
    if (isAllowedForwardRef(parts.part1, id)) continue;
    part1Offenders.push(id);
  }
  if (part1Offenders.length) {
    fail(
      `part1 has bare refs to later-chunk symbols: ${part1Offenders.sort().slice(0, 16).join(", ")}` +
        (part1Offenders.length > 16 ? ` (+${part1Offenders.length - 16} more)` : "")
    );
  } else {
    ok("part1: forward refs use postCall/__MLD only");
  }
}

function auditBuiltBlobs() {
  if (!existsSync(upload)) {
    fail("dist/upload missing — run npm run build first");
    return;
  }

  for (const name of CHUNKS) {
    const path = join(upload, name);
    if (!existsSync(path)) {
      fail(`${name} missing`);
      continue;
    }
    try {
      execSync(`node --check "${path}"`, { stdio: "pipe" });
      ok(`${name} syntax valid`);
    } catch (e) {
      fail(`${name} syntax error: ${e.stderr?.toString().trim() || e.message}`);
    }
  }

  const app = readFileSync(join(upload, "mdt-app.js"), "utf8");
  if (!app.includes("globalThis.__MLD")) fail("mdt-app.js missing globalThis.__MLD bootstrap");
  else ok("mdt-app.js bootstraps globalThis.__MLD");

  for (const name of CHUNKS.slice(1)) {
    const body = readFileSync(join(upload, name), "utf8");
    if (!body.includes("globalThis.__MLD")) fail(`${name} missing __MLD wrapper`);
    if (!/const (\w+)=globalThis\.__MLD;[\s\S]*?Object\.assign\(\1,\{/.test(body)) fail(`${name} missing Object.assign export block`);
  }
  ok("post chunks use __MLD IIFE wrapper + Object.assign exports");

  const html = readFileSync(join(upload, "mdt-index.html"), "utf8");
  const srcHtml = readFileSync(join(root, "src", "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  const expected = ["app.js", "app-core.js", "app-post.js", "tablet.js", "app-post2.js", "app-post3.js", "app-holiday.js", "app-synagogue.js"];
  for (let i = 0; i < expected.length; i++) {
    if (!scripts[i] || !scripts[i].includes(expected[i])) {
      fail(`mdt-index.html script[${i}] should be ${expected[i]} (got ${scripts[i] || "missing"})`);
    }
  }
  if (scripts.length !== expected.length) {
    fail(`mdt-index.html unexpected extra scripts: ${scripts.join(", ")}`);
  }
  if (!/<head>[\s\S]*meta name="mdt-post3"[\s\S]*<\/head>/.test(html)
    || !/<head>[\s\S]*meta name="mdt-post3"[\s\S]*<\/head>/.test(srcHtml)) {
    fail("index.html missing mdt-post3 meta in head");
  }
  if (!/<script[^>]+src="[^"]*app-post3\.js/.test(srcHtml)) {
    fail("src/index.html must parser-load app-post3.js after app-post2.js");
  } else {
    ok("mdt-index.html boot scripts include parser-loaded post3");
  }
}

auditSourceCrossRefs();
auditBuiltBlobs();
if (failures) {
  console.error(`\n${failures} blob cross-reference check(s) failed.`);
  process.exit(1);
}
console.log("\nAll blob cross-reference checks passed. verify:tablet loads the scripts in a browser.");
