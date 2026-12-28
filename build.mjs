#!/usr/bin/env node
// Build outputs:
//   dist/mDashTablet.groovy      — paste into Apps Code (manual / HPM)
//   dist/mDashTabletSpeakers.groovy — the same; plays announcements
//   dist/upload/mdt-*            — upload to File Manager (manual / HPM)
//   dist/mDashTablet.bundle.zip  — Hubitat Bundles → Import ZIP
//   hubitat/packageManifest.json          — HPM manifest (apps + files)

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as esbuild from "esbuild";
import { iconBase64, createIconPng } from "./lib/pwa-icons.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = __dirname;
const dist = join(root, "dist");
const upload = join(dist, "upload");
const staging = join(dist, "bundle-staging");
const hubitat = join(root, "hubitat");

const MLD_SPLIT_CORE = "// __MLD_SPLIT_CORE__";
const MLD_SPLIT = "// __MLD_SPLIT__";
const MLD_SPLIT2 = "// __MLD_SPLIT2__";
const MLD_SPLIT3 = "// __MLD_SPLIT3__";
// File Manager's documented ceiling is ~124 KB, but uploads near that size have
// truncated in practice. Keep a 120 KB safety cap so local blobs actually load.
const HUB_MAX_BLOB = 120 * 1024;
// Hubitat Cloud MQTT drops OAuth responses near ~122 KB in practice (see 0.3.20 /
// post2 split). Keep cloud-critical chunks (boot mdt-app.js, post2/init, deferred
// post3) under 118 KB so the cloud URL loads.
const CLOUD_SAFE_JS_BLOB = 118 * 1024;
const CLOUD_CRITICAL_JS = new Set(["mdt-app.js", "mdt-app-post2.js", "mdt-app-post3.js", "mdt-tablet.js", "mdt-announce.js", "mdt-mp3-1.js", "mdt-mp3-2.js"]);

// Must match definition(namespace:, name:) in the Groovy template
const NS = "mDash";
const APP_FILE = `${NS}.mDashTablet.groovy`;
const SPEAKERS_APP_FILE = "mDashTabletSpeakers.groovy";
const BUNDLE_NAME = "mDashTablet";
const APP_DISPLAY_NAME = "mDash Tablet";

const HPM_BASE_URL =
  process.env.HPM_BASE_URL ??
  "https://raw.githubusercontent.com/evdev/mdash-tablet/main/dist";
const APP_AUTHOR = "Ephrayim (evdev)";
const GITHUB_URL = "https://github.com/evdev/mdash-tablet";
const LICENSE_NAME = "Apache License 2.0";
const LICENSE_URL =
  "https://raw.githubusercontent.com/evdev/mdash-tablet/main/LICENSE";
const PACKAGE_DESCRIPTION =
  "Hubitat dashboard made for wall and table tablets: two views side by side, a side menu, a whole-house drawer and a screensaver you design. Copies its device choices and settings from the mDash phone dashboard on the same hub.";
const FEATURE_SUMMARY =
  "mDash for tablets: lights by room with any second view beside them, every device of a room on one page, a pull-out drawer for hub mode, security and scenes, and a screensaver with clock, weather, photos, sensors and alerts. Copy your devices and settings from the phone dashboard in one step. Runs entirely on your hub.";
// Set to your Hubitat Community thread URL after posting docs/hubitat-community-post.md
const COMMUNITY_LINK =
  process.env.COMMUNITY_LINK ??
  "https://community.hubitat.com/t/release-modern-dashboard-mdash-minimal-setup-pwa-with-built-in-scheduler-runs-entirely-on-your-hub/165028";
const HPM_REPO_PACKAGE_ID = "5c1f0a5e-7d0b-4a53-9a41-6f1f4c0b8e21";
const REPOSITORY_JSON_URL =
  "https://raw.githubusercontent.com/evdev/mdash-tablet/main/hubitat/repository.json";
const PACKAGE_MANIFEST_URL =
  process.env.HPM_PACKAGE_MANIFEST_URL ??
  "https://raw.githubusercontent.com/evdev/mdash-tablet/main/hubitat/packageManifest.json";

// Stable UUIDs for HPM update tracking (do not regenerate per build)
const HPM_APP_ID = "2b7b1c9e-4f0d-4c86-8f5a-90c3d7e1a4b6";
const HPM_SPEAKERS_APP_ID = "2b7b1c9e-4f0d-4c86-8f5a-90c3d7e1a4b7";
// The same driver the phone package installs, so both dashboards can use one copy.
const HPM_DRIVER_ID = "e2f3a4b5-c6d7-8901-ef23-456789012bcd";
const DRIVER_FILE = "mDashNotifications.groovy";
const DRIVER_DISPLAY_NAME = "mDash Notifications";
// HPM serves the driver from drivers/ (source), not dist/ — avoids dist publish gaps.
const HPM_REPO_RAW_URL =
  process.env.HPM_REPO_RAW_URL ?? HPM_BASE_URL.replace(/\/dist\/?$/, "");
const HPM_DRIVER_LOCATION = `${HPM_REPO_RAW_URL}/drivers/${DRIVER_FILE}`;
const FILE_MANAGER_ASSETS = [
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d01", name: "mdt-index.html" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d02", name: "mdt-app.css" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d03", name: "mdt-app-post.css" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d04", name: "mdt-tablet.css" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d05", name: "mdt-app.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d06", name: "mdt-app-core.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d07", name: "mdt-app-post.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d08", name: "mdt-tablet.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d09", name: "mdt-app-post2.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d0a", name: "mdt-app-post3.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d0b", name: "mdt-manifest.webmanifest" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d0c", name: "mdt-sw.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d0d", name: "mdt-icon-192.b64" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d0e", name: "mdt-icon-512.b64" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d0f", name: "mdt-history.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d10", name: "mdt-announce.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d11", name: "mdt-mp3-1.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d12", name: "mdt-mp3-2.js" },
  { id: "0d5c8a10-93f4-4b0e-8c61-1f2a7be34d13", name: "mdt-now.js" },
];

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

function parseTopLevelIds(lines) {
  const ids = [];
  for (const line of lines) {
    if (!line.startsWith("  ")) continue;
    let m = line.match(/^  (?:let|const) ([A-Za-z_$][\w$]*)/);
    if (m) {
      ids.push(m[1]);
      continue;
    }
    m = line.match(/^  (?:async )?function ([A-Za-z_$][\w$]*)/);
    if (m) ids.push(m[1]);
  }
  return [...new Set(ids)];
}

function listContextOpener(str, offset) {
  let depth = 0;
  for (let i = offset - 1; i >= 0; i--) {
    const ch = str[i];
    if (ch === "}" || ch === ")") depth++;
    else if (ch === "{" || ch === "(") {
      if (depth === 0) return ch;
      depth--;
    }
  }
  return null;
}

function inObjectValuePosition(before) {
  const propStart = Math.max(before.lastIndexOf("{"), before.lastIndexOf(","));
  const propPrefix = before.slice(propStart + 1);
  return propPrefix.includes(":");
}

function assertNoBareExportRefs(label, code, replaceIds) {
  const localDecl = new Set();
  for (const m of code.matchAll(/(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/g)) {
    localDecl.add(m[1]);
  }
  const offenders = [];
  for (const id of replaceIds) {
    if (localDecl.has(id)) continue;
    // Same spread-aware lookbehind as rewriteCodeSegment.
    const re = new RegExp(
      `(?<!(?:const|let|var)\\s+)(?<=\\.\\.\\.\\s*|[^.\\w]|^)${id.replace(/\$/g, "\\$")}(?![\\w$])`,
      "g"
    );
    for (const m of code.matchAll(re)) {
      const offset = m.index;
      const after = code.slice(offset + id.length);
      const before = code.slice(0, offset);
      const inObjectLiteral =
        listContextOpener(code, offset) === "{" && /(?:\{|,)\s*$/.test(before);
      if (inObjectLiteral && /^\s*:/.test(after)) continue;
      if (inObjectLiteral && /^\s*[,}]/.test(after) && !inObjectValuePosition(before)) continue;
      offenders.push(id);
      break;
    }
  }
  if (offenders.length) {
    throw new Error(
      `${label} still has bare export refs (need M. prefix): ${offenders.sort().slice(0, 12).join(", ")}` +
        (offenders.length > 12 ? ` (+${offenders.length - 12} more)` : "")
    );
  }
}

function rewriteCodeSegment(segment, replaceIds) {
  let out = segment;
  for (const id of replaceIds) {
    // Match bare ids, including after object spread (`...id`). The old
    // `(?<![.\\w])` lookbehind treated the final `.` of `...` as property
    // access and left `{...favoriteSizes}` unrewritten (runtime ReferenceError).
    const re = new RegExp(
      `(?<!(?:const|let|var)\\s+)(?<=\\.\\.\\.\\s*|[^.\\w]|^)${id.replace(/\$/g, "\\$")}(?![\\w$])`,
      "g"
    );
    // Rewrite bare ids to M.id, but leave object-literal keys alone
    // (`{ foo: … }` / `, foo: …`). Expand shorthand (`{ foo }`) to `{ foo: M.foo }`.
    // Ternaries (`? foo : bar`) must still rewrite.
    out = out.replace(re, (match, offset, str) => {
      const after = str.slice(offset + match.length);
      const before = str.slice(0, offset);
      const inObjectLiteral =
        listContextOpener(str, offset) === "{" && /(?:\{|,)\s*$/.test(before);
      if (inObjectLiteral) {
        if (/^\s*:/.test(after)) return match;
        if (/^\s*[,}]/.test(after) && !inObjectValuePosition(before)) {
          return `${match}: M.${match}`;
        }
      }
      return `M.${match}`;
    });
  }
  return out;
}

function rewritePart2PreservingStrings(code, replaceIds) {
  const parts = [];
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === "/" && code[i + 1] === "/") {
      const start = i;
      i += 2;
      while (i < code.length && code[i] !== "\n") i++;
      parts.push({ literal: false, text: code.slice(start, i) });
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      parts.push({ literal: false, text: code.slice(start, i) });
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const start = i;
      i++;
      while (i < code.length) {
        if (code[i] === "\\") {
          i += 2;
          continue;
        }
        if (code[i] === ch) {
          i++;
          break;
        }
        i++;
      }
      parts.push({ literal: true, text: code.slice(start, i) });
      continue;
    }
    const start = i;
    while (i < code.length) {
      const c = code[i];
      if (c === '"' || c === "'" || c === "`") break;
      if (c === "/" && (code[i + 1] === "/" || code[i + 1] === "*")) break;
      i++;
    }
    parts.push({ literal: false, text: code.slice(start, i) });
  }
  return parts
    .map((p) => (p.literal ? p.text : rewriteCodeSegment(p.text, replaceIds)))
    .join("");
}

function parseTopLevelFunctions(lines) {
  const ids = [];
  for (const line of lines) {
    if (!line.startsWith("  ")) continue;
    const m = line.match(/^  (?:async )?function ([A-Za-z_$][\w$]*)/);
    if (m) ids.push(m[1]);
  }
  return [...new Set(ids)];
}

function parseTopLevelIdsFromLines(lines) {
  const ids = new Set();
  for (const line of lines) {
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
      const start = i;
      i += 2;
      while (i < code.length && code[i] !== "\n") i++;
      parts.push({ literal: true, text: code.slice(start, i) });
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) i++;
      i += 2;
      parts.push({ literal: true, text: code.slice(start, i) });
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const start = i;
      i++;
      while (i < code.length) {
        if (code[i] === "\\") {
          i += 2;
          continue;
        }
        if (code[i] === ch) {
          i++;
          break;
        }
        i++;
      }
      parts.push({ literal: true, text: code.slice(start, i) });
      continue;
    }
    const start = i;
    while (i < code.length) {
      const c = code[i];
      if (c === '"' || c === "'" || c === "`") break;
      if (c === "/" && (code[i + 1] === "/" || code[i + 1] === "*")) break;
      i++;
    }
    parts.push({ literal: false, text: code.slice(start, i) });
  }
  return parts.filter((p) => !p.literal).map((p) => p.text).join("");
}

function assertNoPart1BarePart2Refs(part1Lines, part2Lines) {
  const part1Ids = parseTopLevelIdsFromLines(part1Lines);
  const part2Ids = parseTopLevelIdsFromLines(part2Lines);
  const part2Only = [...part2Ids].filter((id) => !part1Ids.has(id));
  const part1Code = stripStringsAndComments(part1Lines.join("\n"));
  const offenders = [];
  for (const id of part2Only) {
    const escaped = id.replace(/\$/g, "\\$");
    const declRe = new RegExp(`(?:const|let|var|function|async function)\\s+${escaped}\\b`);
    const propRe = new RegExp(`\\b${escaped}\\s*:`);
    const refRe = new RegExp(
      `(?<!(?:const|let|var|function|async function) )\\b${escaped}\\b`
    );
    if (!refRe.test(part1Code)) continue;
    if (declRe.test(part1Code) || propRe.test(part1Code)) continue;
    offenders.push(id);
  }
  if (offenders.length) {
    throw new Error(
      `Part 1 references part-2-only symbols without postCall(): ${offenders.sort().join(", ")}`
    );
  }
}

function rewritePart2(part2Lines, exportIds) {
  const localIds = new Set(parseTopLevelIds(part2Lines));
  const replaceIds = exportIds.filter((id) => !localIds.has(id));
  replaceIds.sort((a, b) => b.length - a.length);
  return rewritePart2PreservingStrings(part2Lines.join("\n"), replaceIds);
}

function wrapPostChunk(body, exportIds, priorMissingMsg) {
  const localIds = new Set(parseTopLevelIds(body.split("\n")));
  const replaceIds = exportIds.filter((id) => !localIds.has(id));
  replaceIds.sort((a, b) => b.length - a.length);
  const rewritten = rewritePart2PreservingStrings(body, replaceIds);
  // Function declarations are hoisted in the IIFE, so export them BEFORE any
  // top-level statements in the body (e.g. post3 used to call
  // updateQuickNavVisibility before Object.assign ran, aborting exports).
  const chunkIds = parseTopLevelFunctions(body.split("\n")).filter((id) => !exportIds.includes(id));
  const assign = chunkIds.length ? `  Object.assign(M, { ${chunkIds.join(", ")} });\n` : "";
  return `(() => {\n  "use strict";\n  const M = globalThis.__MLD;\n  if (!M) {\n    console.error("mDash Tablet: ${priorMissingMsg}");\n    return;\n  }\n${assign}${rewritten}})();\n`;
}

function splitAppJs(srcPath) {
  const raw = readFileSync(srcPath, "utf8");
  const splitCoreIdx = raw.indexOf(MLD_SPLIT_CORE);
  if (splitCoreIdx < 0) throw new Error(`Missing ${MLD_SPLIT_CORE} in src/app.js`);
  const split1Idx = raw.indexOf(MLD_SPLIT);
  if (split1Idx < 0 || split1Idx <= splitCoreIdx) {
    throw new Error(`Missing ${MLD_SPLIT} after ${MLD_SPLIT_CORE} in src/app.js`);
  }
  const split2Idx = raw.indexOf(MLD_SPLIT2);
  if (split2Idx < 0 || split2Idx <= split1Idx) {
    throw new Error(`Missing ${MLD_SPLIT2} after ${MLD_SPLIT} in src/app.js`);
  }
  const split3Idx = raw.indexOf(MLD_SPLIT3);
  if (split3Idx < 0 || split3Idx <= split2Idx) {
    throw new Error(`Missing ${MLD_SPLIT3} after ${MLD_SPLIT2} in src/app.js`);
  }

  const part1Lines = raw.slice(0, splitCoreIdx).trimEnd().split("\n");
  const trimLeadingBlankLines = (s) => s.replace(/^(?:\s*\n)+/, "");
  let partCoreLines = trimLeadingBlankLines(
    raw.slice(splitCoreIdx + MLD_SPLIT_CORE.length, split1Idx)
  ).split("\n");
  let part2Lines = trimLeadingBlankLines(raw.slice(split1Idx + MLD_SPLIT.length, split2Idx)).split("\n");
  let part3Lines = trimLeadingBlankLines(raw.slice(split2Idx + MLD_SPLIT2.length, split3Idx)).split("\n");
  let part4Lines = trimLeadingBlankLines(raw.slice(split3Idx + MLD_SPLIT3.length)).split("\n");

  const trimTrailing = (lines) => {
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    while (lines.length && /^}\)\(\);?\s*$/.test(lines[lines.length - 1])) lines.pop();
    return lines;
  };
  trimTrailing(part1Lines);
  trimTrailing(partCoreLines);
  trimTrailing(part2Lines);
  trimTrailing(part3Lines);
  trimTrailing(part4Lines);

  assertNoPart1BarePart2Refs(part1Lines, [
    ...partCoreLines,
    ...part2Lines,
    ...part3Lines,
    ...part4Lines,
  ]);

  const exportIds1 = parseTopLevelIds(part1Lines.slice(1));
  const exportBlock = `  globalThis.__MLD = { ${exportIds1.join(", ")} };`;
  const part1Out = `${part1Lines.join("\n")}\n${exportBlock}\n})();\n`;

  const exportIdsCoreSet = new Set(parseTopLevelIds(partCoreLines));
  const exportIds2Set = new Set(parseTopLevelIds(part2Lines));
  const exportIds3Set = new Set(parseTopLevelIds(part3Lines));
  const exportIds4Set = new Set(parseTopLevelIds(part4Lines));
  const exportIds3Only = [...exportIds3Set].filter((id) => !exportIds2Set.has(id));
  const exportIds4Only = [...exportIds4Set].filter((id) => !exportIds2Set.has(id));
  const exportIdsForCore = [...exportIds1];
  const exportIdsForPart2 = [
    ...exportIds1,
    ...[...exportIdsCoreSet].filter((id) => !exportIds1.includes(id)),
    ...exportIds3Only,
    ...exportIds4Only,
  ];
  const exportIdsForPart3 = [
    ...exportIds1,
    ...[...exportIdsCoreSet].filter((id) => !exportIds3Set.has(id)),
    ...[...exportIds2Set].filter((id) => !exportIds3Set.has(id)),
    ...[...exportIds4Set].filter((id) => !exportIds3Set.has(id)),
  ];
  const exportIdsForPart4 = [
    ...exportIds1,
    ...[...exportIdsCoreSet].filter((id) => !exportIds4Set.has(id)),
    ...[...exportIds2Set].filter((id) => !exportIds4Set.has(id)),
    ...[...exportIds3Set].filter((id) => !exportIds4Set.has(id)),
  ];

  const partCoreOut = wrapPostChunk(
    partCoreLines.join("\n"),
    exportIdsForCore,
    "upload mdt-app.js before mdt-app-core.js"
  );
  const part2Out = wrapPostChunk(
    part2Lines.join("\n"),
    exportIdsForPart2,
    "upload mdt-app-core.js before mdt-app-post.js"
  );
  const part3Out = wrapPostChunk(
    part3Lines.join("\n"),
    exportIdsForPart3,
    "upload mdt-app-post.js before mdt-app-post2.js"
  );
  const part4Out = wrapPostChunk(
    part4Lines.join("\n"),
    exportIdsForPart4,
    "upload mdt-app-post2.js before mdt-app-post3.js"
  );

  assertNoBareExportRefs("mdt-app-post.js", part2Out, ["stageLayout", "viewOn", "tileIndex", "tilesOf"]);
  assertNoBareExportRefs("mdt-app-post2.js", part3Out, ["stageLayout", "viewOn", "tileIndex", "tilesOf"]);

  return { part1Out, partCoreOut, part2Out, part3Out, part4Out };
}

function byteSize(content) {
  return Buffer.byteLength(content, "utf8");
}

function assertUnderHubLimit(label, content) {
  const size = typeof content === "number" ? content : byteSize(content);
  if (size >= HUB_MAX_BLOB) {
    throw new Error(
      `${label} is ${size} bytes (limit ${HUB_MAX_BLOB} / 120 KB). Split src/app.js further or trim the asset.`
    );
  }
}

function assertUnderCloudSafeJsLimit(label, content) {
  const size = typeof content === "number" ? content : byteSize(content);
  if (size >= CLOUD_SAFE_JS_BLOB) {
    throw new Error(
      `${label} is ${size} bytes (cloud-safe limit ${CLOUD_SAFE_JS_BLOB} / 118 KB). ` +
        `Hubitat Cloud can drop OAuth JS near ~122 KB — move code out of this cloud-critical chunk.`
    );
  }
}

function assertUploadBlobLimits() {
  for (const { name } of FILE_MANAGER_ASSETS) {
    const path = join(upload, name);
    const body = readFileSync(path);
    assertUnderHubLimit(name, body);
    if (CLOUD_CRITICAL_JS.has(name)) assertUnderCloudSafeJsLimit(name, body);
  }
}

// The later chunks call tablet functions by name only, so a missing one would show up
// first on the hub. Check here that every postCall target exists somewhere.
function assertPostCallTargets(chunks) {
  const all = chunks.join("\n");
  const missing = new Set();
  for (const m of all.matchAll(/postCall\("([\w$]+)"/g)) {
    const name = m[1];
    if (!new RegExp(`function ${name.replace(/\$/g, "\\$")}\\(`).test(all)) missing.add(name);
  }
  // The tablet scripts reach the dashboard through M.
  for (const m of (tabletSrc + historySrc + announceSrc + nowSrc).matchAll(/\bM\??\.([\w$]+)/g)) {
    if (!new RegExp(`(?:function|let|const) ${m[1].replace(/\$/g, "\\$")}\\b`).test(chunks.join("\n"))) missing.add(m[1]);
  }
  if (missing.size) throw new Error(`Names that no script defines: ${[...missing].sort().join(", ")}`);
}

function minifyJs(label, source) {
  const result = esbuild.transformSync(source, {
    loader: "js",
    minifyWhitespace: true,
    minifySyntax: true,
    // Renames locals only. Script top-level names (app-pre globals) are kept, and chunks
    // reach each other through __MLD property names, which renaming never touches.
    minifyIdentifiers: true,
    legalComments: "none",
    target: ["es2018"],
  });
  if (result.warnings?.length) {
    for (const w of result.warnings) {
      console.warn(`${label}: ${w.text}`);
    }
  }
  return result.code;
}

function minifyCss(label, source) {
  const result = esbuild.transformSync(source, {
    loader: "css",
    minify: true,
    legalComments: "none",
    target: ["es2018"],
  });
  if (result.warnings?.length) {
    for (const w of result.warnings) {
      console.warn(`${label}: ${w.text}`);
    }
  }
  return result.code;
}

function assertJsSyntax(label, path) {
  try {
    execSync(`node --check "${path}"`, { stdio: "pipe" });
  } catch (e) {
    const detail = e?.stderr?.toString().trim() || e?.message || "syntax error";
    throw new Error(`${label} has invalid JavaScript:\n${detail}`);
  }
}

function fileManagerAssetList() {
  return FILE_MANAGER_ASSETS.map((a) => `   - ${a.name}`).join("\n");
}

function substituteDriverSource(template) {
  return template.replaceAll("__DRIVER_IMPORT_URL__", HPM_DRIVER_LOCATION);
}

function substituteGroovyTemplate(template) {
  return template
    .replaceAll("__APP_VERSION__", pkg.version)
    .replaceAll("__APP_AUTHOR__", APP_AUTHOR)
    .replaceAll("__GITHUB_URL__", GITHUB_URL)
    .replaceAll("__PWA_ICON_BASE_URL__", `${HPM_BASE_URL}/upload`)
    .replaceAll("__LICENSE_NAME__", LICENSE_NAME)
    .replaceAll("__APP_NAMESPACE__", NS)
    .replaceAll("__NOTIF_DRIVER_NAME__", DRIVER_DISPLAY_NAME);
}

function changelogEntryForVersion(version) {
  const changelogPath = join(root, "CHANGELOG.md");
  let changelog;
  try {
    changelog = readFileSync(changelogPath, "utf8");
  } catch {
    return PACKAGE_DESCRIPTION;
  }
  const escaped = version.replace(/\./g, "\\.");
  const re = new RegExp(`## ${escaped}\\s+([\\s\\S]*?)(?=\\n## |$)`);
  const match = changelog.match(re);
  if (!match) return PACKAGE_DESCRIPTION;
  return match[1]
    .trim()
    .split("\n")
    .map((line) => line.replace(/^- /, ""))
    .filter(Boolean)
    .join("; ");
}

function hpmReleaseNotes() {
  const entry = changelogEntryForVersion(pkg.version);
  return `${pkg.version}: ${entry}\n${FEATURE_SUMMARY}`;
}

mkdirSync(upload, { recursive: true });

const indexHtml = readFileSync(join(root, "src", "index.html"), "utf8")
  .replaceAll("__APP_VERSION__", pkg.version);
writeFileSync(join(upload, "mdt-index.html"), indexHtml);

const cssSource = readFileSync(join(root, "src", "styles.css"), "utf8");
const CSS_SPLIT = "/* __MLD_CSS_SPLIT__ */";
const cssSplitIdx = cssSource.indexOf(CSS_SPLIT);
if (cssSplitIdx < 0) throw new Error(`Missing ${CSS_SPLIT} in src/styles.css`);
const cssPart1 = minifyCss("mdt-app.css", cssSource.slice(0, cssSplitIdx));
const cssPart2 = minifyCss("mdt-app-post.css", cssSource.slice(cssSplitIdx + CSS_SPLIT.length));
assertUnderHubLimit("mdt-app.css", cssPart1);
assertUnderHubLimit("mdt-app-post.css", cssPart2);
writeFileSync(join(upload, "mdt-app.css"), cssPart1);
writeFileSync(join(upload, "mdt-app-post.css"), cssPart2);
writeFileSync(join(upload, "mdt-tablet.css"), minifyCss("mdt-tablet.css", readFileSync(join(root, "src", "tablet.css"), "utf8")));

copyFileSync(join(root, "src", "manifest.webmanifest"), join(upload, "mdt-manifest.webmanifest"));
copyFileSync(join(root, "src", "sw.js"), join(upload, "mdt-sw.js"));
writeFileSync(join(upload, "mdt-icon-192.b64"), iconBase64(192) + "\n");
writeFileSync(join(upload, "mdt-icon-512.b64"), iconBase64(512) + "\n");
writeFileSync(join(upload, "mdt-icon-192.png"), createIconPng(192));
writeFileSync(join(upload, "mdt-icon-512.png"), createIconPng(512));
// Public release asset for hi-DPI Android splash (not a hub File Manager upload).
writeFileSync(join(upload, "mdt-icon-1024.png"), createIconPng(1024));
// Version-in-FILENAME copies for the public manifest/index URLs (raw.githubusercontent.com
// caches by path only and ignores query strings, so a bare "?v=" never busts its edge
// cache — a distinct path per release is the only reliable way to guarantee fresh bytes).
for (const size of [192, 512, 1024]) {
  writeFileSync(join(upload, `mdt-icon-${size}-${pkg.version}.png`), createIconPng(size));
}

const { part1Out, partCoreOut, part2Out, part3Out, part4Out } = splitAppJs(join(root, "src", "app.js"));
const appPre = readFileSync(join(root, "src", "app-pre.js"), "utf8").trimEnd();
const part1Merged = `${appPre}\n${part1Out}`;
const tabletSrc = ["calendar-core.js", "cards.js", "tablet.js", "calendar.js", "saver.js", "saver-editor.js"].map((name) => readFileSync(join(root, "src", name), "utf8")).join("\n");
// Loaded at the first tap that opens a history. It brings its own styles, so that nothing of it is in the page before.
const historySrc = readFileSync(join(root, "src", "history.js"), "utf8")
  .replace('"__HISTORY_CSS__"', () => JSON.stringify(minifyCss("history.css", readFileSync(join(root, "src", "history.css"), "utf8")).trim()));
// Loaded when its card is first shown, which is only with a speaker chosen in the Hubitat app.
const announceSrc = readFileSync(join(root, "src", "announce.js"), "utf8")
  .replace('"__ANNOUNCE_CSS__"', () => JSON.stringify(minifyCss("announce.css", readFileSync(join(root, "src", "announce.css"), "utf8")).trim()));
// Loaded once the dashboard has been drawn.
const nowSrc = readFileSync(join(root, "src", "now.js"), "utf8")
  .replace('"__NOW_CSS__"', () => JSON.stringify(minifyCss("now.css", readFileSync(join(root, "src", "now.css"), "utf8")).trim()));
assertPostCallTargets([part1Merged, partCoreOut, part2Out, tabletSrc, part3Out, part4Out, historySrc, announceSrc, nowSrc]);

const jsOutputs = [
  ["mdt-app.js", minifyJs("mdt-app.js", part1Merged)],
  ["mdt-app-core.js", minifyJs("mdt-app-core.js", partCoreOut)],
  ["mdt-app-post.js", minifyJs("mdt-app-post.js", part2Out)],
  ["mdt-app-post2.js", minifyJs("mdt-app-post2.js", part3Out)],
  ["mdt-app-post3.js", minifyJs("mdt-app-post3.js", part4Out)],
  ["mdt-tablet.js", minifyJs("mdt-tablet.js", tabletSrc)],
  ["mdt-history.js", minifyJs("mdt-history.js", historySrc)],
  ["mdt-announce.js", minifyJs("mdt-announce.js", announceSrc)],
  ["mdt-now.js", minifyJs("mdt-now.js", nowSrc)],
];

for (const [name, content] of jsOutputs) {
  assertUnderHubLimit(name, content);
  // Boot chunks plus post3 are cloud-critical OAuth responses — keep under 118 KB.
  if (CLOUD_CRITICAL_JS.has(name)) assertUnderCloudSafeJsLimit(name, content);
  writeFileSync(join(upload, name), content);
}

for (const [name] of jsOutputs) {
  assertJsSyntax(name, join(upload, name));
}
// The MP3 encoder is over the limit for one file. announce.js puts the halves together again.
const encoder = `/* lamejs 1.2.7, a port of LAME (https://lame.sourceforge.net), LGPL-3.0. Source and license: ${GITHUB_URL}/tree/main/vendor/lamejs */\n${readFileSync(join(root, "vendor", "lamejs", "lamejs.iife.js"), "utf8")}`;
if (/[^\x00-\x7f]/.test(encoder)) throw new Error("The MP3 encoder must be plain ASCII: the hub reads it as text");
writeFileSync(join(upload, "mdt-mp3-1.js"), encoder.slice(0, Math.ceil(encoder.length / 2)));
writeFileSync(join(upload, "mdt-mp3-2.js"), encoder.slice(Math.ceil(encoder.length / 2)));
assertUnderHubLimit("mdt-sw.js", readFileSync(join(upload, "mdt-sw.js"), "utf8"));
assertUploadBlobLimits();

const groovyRaw = readFileSync(join(root, "app", "mDashTablet.groovy.template"), "utf8");
const groovy = substituteGroovyTemplate(groovyRaw);
if (groovy.includes("__PWA_ICON_BASE_URL__")) {
  throw new Error("PWA icon base URL placeholder was not replaced");
}
// Version-in-filename (not query string): raw.githubusercontent.com ignores query
// strings for cache-key purposes, so "?v=" alone never busts its edge cache.
const expectedIconUrlTemplate =
  `${HPM_BASE_URL}/upload/mdt-icon-\${size}-${pkg.version}.png`;
if (
  !groovy.includes(expectedIconUrlTemplate) ||
  !groovy.includes('for (def size : ["192", "512", "1024"])')
) {
  throw new Error("Generated Groovy manifest is missing public 192/512/1024px PWA icon URLs");
}
// Keep the 0.3.77 install contract: small manifest + public PNGs only.
const manifestBody = groovy.slice(
  groovy.indexOf("def renderManifest()"),
  groovy.indexOf("def renderSw()"),
);
if (manifestBody.includes("data:image")) {
  throw new Error("renderManifest must not embed data: URI icons (breaks Android PWA install)");
}
if (/icons\/icon-\$\{size\}\.png|icons\/icon-192\.png|icons\/icon-512\.png/.test(manifestBody)) {
  throw new Error("renderManifest must not use hub-proxied icons/icon-*.png URLs (corrupt over cloud)");
}
if (!groovy.includes(`${HPM_BASE_URL}/upload/mdt-icon-192-${pkg.version}.png`)) {
  throw new Error("Generated Groovy index is missing public 192px apple-touch / favicon URL");
}
const builtIndex = readFileSync(join(upload, "mdt-index.html"), "utf8");
if (!builtIndex.includes("rel=\"manifest\"") || !builtIndex.includes("crossorigin=\"use-credentials\"")) {
  throw new Error("Built index is missing crossorigin=use-credentials on manifest link");
}
if (!groovy.includes(',"id":"/mDashTablet"')) {
  throw new Error("Generated Groovy manifest is missing stable PWA id");
}
writeFileSync(join(dist, "mDashTablet.groovy"), groovy);
const speakersGroovy = substituteGroovyTemplate(readFileSync(join(root, "app", `${SPEAKERS_APP_FILE}.template`), "utf8"));
writeFileSync(join(dist, SPEAKERS_APP_FILE), speakersGroovy);

const driverSrc = join(root, "drivers", DRIVER_FILE);
const driverOutDir = join(dist, "drivers");
mkdirSync(driverOutDir, { recursive: true });
const driverGroovy = substituteDriverSource(readFileSync(driverSrc, "utf8"));
writeFileSync(join(driverOutDir, DRIVER_FILE), driverGroovy);

// Hubitat bundle manifest (install.txt / update.txt format)
const manifest = `${NS}\n${BUNDLE_NAME}\napp ${APP_FILE}\napp ${NS}.${SPEAKERS_APP_FILE}\ndriver ${NS}.${DRIVER_FILE}\n`;

rmSync(staging, { recursive: true, force: true });
mkdirSync(join(staging, "file-manager"), { recursive: true });

writeFileSync(join(staging, APP_FILE), groovy);
writeFileSync(join(staging, `${NS}.${SPEAKERS_APP_FILE}`), speakersGroovy);
writeFileSync(join(staging, `${NS}.${DRIVER_FILE}`), driverGroovy);
writeFileSync(join(staging, "install.txt"), manifest);
writeFileSync(join(staging, "update.txt"), manifest);

for (const { name } of FILE_MANAGER_ASSETS) {
  copyFileSync(join(upload, name), join(staging, "file-manager", name));
}

writeFileSync(
  join(staging, "file-manager", "README.txt"),
  `mDash Tablet — File Manager assets

After the Groovy app is installed, upload these ${FILE_MANAGER_ASSETS.length} files (exact names).
Then Apps → Add User App → ${APP_DISPLAY_NAME} → copy the settings of your phone dashboard, or select your devices → Done.

Upload to Settings → File Manager (root folder):
${fileManagerAssetList()}

For automatic OAuth and File Manager deployment, install via Hubitat Package Manager instead.
See ${GITHUB_URL}#readme
`
);

writeFileSync(
  join(staging, "BUNDLE-README.txt"),
  `mDash Tablet — Hubitat bundle

IMPORT (installs the Groovy app):
  Settings → Developer Tools → Bundles → Import ZIP
  Upload: mDashTablet.bundle.zip

THEN (required — bundles cannot install File Manager files or enable OAuth):
  Upload these ${FILE_MANAGER_ASSETS.length} files to Settings → File Manager (root folder, exact names):
  Open Apps Code → ${APP_DISPLAY_NAME} → enable OAuth → Save
  Apps → Add User App → ${APP_DISPLAY_NAME} → select devices → Done

HPM INSTALL (recommended):
  Hubitat Package Manager → search for ${APP_DISPLAY_NAME} → Install
  OAuth and File Manager files are handled automatically.
`
);

const bundleZip = join(dist, "mDashTablet.bundle.zip");
rmSync(bundleZip, { force: true });
execSync(`cd "${staging}" && zip -rq "${bundleZip}" .`, { stdio: "inherit" });

const hpmManifest = {
  packageName: APP_DISPLAY_NAME,
  minimumHEVersion: "2.3.0",
  author: APP_AUTHOR,
  version: pkg.version,
  dateReleased: new Date().toISOString().slice(0, 10),
  licenseFile: LICENSE_URL,
  releaseNotes: hpmReleaseNotes(),
  documentationLink: `${GITHUB_URL}#readme`,
  communityLink: COMMUNITY_LINK,
  gitHubUrl: GITHUB_URL,
  apps: [
    {
      id: HPM_APP_ID,
      name: APP_DISPLAY_NAME,
      namespace: NS,
      location: `${HPM_BASE_URL}/mDashTablet.groovy`,
      required: true,
      oauth: true,
      primary: true,
    },
    {
      id: HPM_SPEAKERS_APP_ID,
      name: `${APP_DISPLAY_NAME} Speakers`,
      namespace: NS,
      location: `${HPM_BASE_URL}/${SPEAKERS_APP_FILE}`,
      required: true,
      oauth: false,
      primary: false,
    },
  ],
  drivers: [
    {
      id: HPM_DRIVER_ID,
      name: DRIVER_DISPLAY_NAME,
      namespace: NS,
      location: HPM_DRIVER_LOCATION,
      required: true,
    },
  ],
  files: FILE_MANAGER_ASSETS.map(({ id, name }) => ({
    id,
    name,
    location: `${HPM_BASE_URL}/upload/${name}`,
  })),
};

const hpmManifestJson = JSON.stringify(hpmManifest, null, "\t") + "\n";
mkdirSync(hubitat, { recursive: true });
writeFileSync(join(hubitat, "packageManifest.json"), hpmManifestJson);
writeFileSync(join(dist, "packageManifest.json"), hpmManifestJson);

const currentRepositoryPackage = {
  id: HPM_REPO_PACKAGE_ID,
  name: APP_DISPLAY_NAME,
  category: "Convenience",
  location: PACKAGE_MANIFEST_URL,
  description: PACKAGE_DESCRIPTION,
  tags: [
    "Cloud",
    "Dashboards",
    "Lights & Switches",
    "Climate Control",
    "Temperature & Humidity",
    "Multimedia",
  ],
};
const hpmRepository = {
  author: APP_AUTHOR,
  gitHubUrl: GITHUB_URL,
  packages: [currentRepositoryPackage],
};
writeFileSync(join(hubitat, "repository.json"), JSON.stringify(hpmRepository, null, "\t") + "\n");

const kb = (p) => (byteSize(readFileSync(p)) / 1024).toFixed(1);
const blobHeadroom = (p, name) => {
  const limit = CLOUD_CRITICAL_JS.has(name) ? CLOUD_SAFE_JS_BLOB : HUB_MAX_BLOB;
  return ((limit - byteSize(readFileSync(p))) / 1024).toFixed(1);
};
console.log("Built:");
console.log(`  dist/mDashTablet.groovy       ${kb(join(dist, "mDashTablet.groovy"))} KB`);
console.log(`  dist/mDashTablet.bundle.zip   ${kb(bundleZip)} KB  ← manual Bundles → Import`);
for (const { name } of FILE_MANAGER_ASSETS) {
  const path = join(upload, name);
  const limitNote = CLOUD_CRITICAL_JS.has(name) ? "vs 118 KB cloud" : "vs 120 KB";
  console.log(`  dist/upload/${name.padEnd(24)} ${kb(path).padStart(6)} KB  (${blobHeadroom(path, name)} KB headroom ${limitNote})`);
}
console.log(`  hubitat/packageManifest.json            (HPM: 2 apps + oauth + driver + ${FILE_MANAGER_ASSETS.length} files)`);
console.log(`  hubitat/repository.json                 (HPM repository listing)`);
console.log(`  dist/packageManifest.json               (copy of HPM manifest)`);
console.log(`  dist/drivers/${DRIVER_FILE}             (${DRIVER_DISPLAY_NAME} driver, dist copy)`);
console.log(`  HPM driver URL: ${HPM_DRIVER_LOCATION}`);
if (HPM_BASE_URL.includes("UPDATE_USER")) {
  console.log("\nHPM: set HPM_BASE_URL to your hosted dist/ raw URL before publishing, then rebuild.");
}
console.log("\nHPM install: Package Manager → OAuth + File Manager files handled automatically");
console.log("Bundle install: Import ZIP → enable OAuth → upload file-manager/ files");
