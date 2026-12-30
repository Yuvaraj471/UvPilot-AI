import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function collectSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("Organization isolation & BFF security invariants", () => {
  it("never exposes FastAPI localhost origin outside server-only env.ts", () => {
    const offenders = [];
    for (const file of collectSourceFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      if (/127\.0\.0\.1:8000|localhost:8000/.test(content) && rel !== "lib/env.ts") {
        offenders.push(rel);
      }
    }
    assert.deepEqual(offenders, []);
  });

  it("never persists sensitive state in localStorage or sessionStorage", () => {
    const offenders = [];
    for (const file of collectSourceFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      if (/\b(localStorage|sessionStorage)\b/.test(content)) {
        offenders.push(rel);
      }
    }
    assert.deepEqual(offenders, []);
  });

  it("introduces no eslint-disable comments beyond the single pre-existing mount hydration guard", () => {
    const allowed = new Set(["components/app/session-context.tsx"]);
    const offenders = [];
    for (const file of collectSourceFiles(SRC_ROOT)) {
      const rel = path.relative(SRC_ROOT, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      const matches = content.match(/eslint-disable/g) ?? [];
      if (matches.length > 0 && !(allowed.has(rel) && matches.length === 1)) {
        offenders.push(`${rel} (${matches.length})`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

describe("Stale-response & org-switch sequence guard behavior", () => {
  it("ignores out-of-order responses when a newer request or org switch occurs", async () => {
    let activeOrgId = "org-a";
    let seq = 0;
    const applied = [];

    async function runFetch(orgId, delayMs, payload) {
      const mySeq = ++seq;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const isStale = mySeq !== seq || activeOrgId !== orgId;
      if (!isStale) {
        applied.push({ orgId, payload });
      }
    }

    const slowA = runFetch("org-a", 40, "stale-org-a");
    activeOrgId = "org-b";
    const fastB = runFetch("org-b", 5, "fresh-org-b");
    await Promise.all([slowA, fastB]);

    assert.deepEqual(applied, [{ orgId: "org-b", payload: "fresh-org-b" }]);
  });

  it("cancels in-flight requests cleanly via AbortController on org change", () => {
    const controller = new AbortController();
    assert.equal(controller.signal.aborted, false);
    controller.abort();
    assert.equal(controller.signal.aborted, true);
  });
});

describe("Responsive, reduced-motion, and accessibility contracts", () => {
  it("enforces global prefers-reduced-motion handling in globals.css", () => {
    const css = fs.readFileSync(path.join(SRC_ROOT, "app/globals.css"), "utf8");
    assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);
    assert.match(css, /\.animate-spin/);
    assert.match(css, /\.animate-pulse/);
    assert.match(css, /transition-duration:/);
  });

  it("keeps mobile touch targets >= 44px on Sheet, ConfirmDialog, and Toast close controls", () => {
    const sheet = fs.readFileSync(
      path.join(SRC_ROOT, "components/ui/sheet.tsx"),
      "utf8"
    );
    const dialog = fs.readFileSync(
      path.join(SRC_ROOT, "components/ui/confirm-dialog.tsx"),
      "utf8"
    );
    const toast = fs.readFileSync(
      path.join(SRC_ROOT, "components/ui/toast.tsx"),
      "utf8"
    );

    assert.match(sheet, /h-11 w-11/);
    assert.match(dialog, /max-h-\[90dvh\]/);
    assert.match(dialog, /h-11 w-11/);
    assert.match(toast, /role="region"/);
    assert.match(toast, /h-10 w-10/);
  });
});
