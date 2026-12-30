import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildProjectListParams,
  buildTaskListParams,
  computeTaskProgress,
  getProjectPermissions,
  parseProjectIdParam,
  parseProjectStatus,
  parseProjectsPage,
  parseProjectsTab,
  parseTaskStatus,
} from "../projects-helpers.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), "utf8");
}

describe("Projects & Tasks URL param parsing", () => {
  it("parses tabs, statuses, UUID project_id, and pages safely", () => {
    assert.equal(parseProjectsTab("tasks"), "tasks");
    assert.equal(parseProjectsTab("projects"), "projects");
    assert.equal(parseProjectsTab("other"), "projects");

    assert.equal(parseProjectStatus("active"), "active");
    assert.equal(parseProjectStatus("on_hold"), "on_hold");
    assert.equal(parseProjectStatus("todo"), "");

    assert.equal(parseTaskStatus("in_progress"), "in_progress");
    assert.equal(parseTaskStatus("review"), "review");
    assert.equal(parseTaskStatus("planning"), "");

    const uuid = "11111111-2222-3333-4444-555555555555";
    assert.equal(parseProjectIdParam(uuid), uuid);
    assert.equal(parseProjectIdParam("not-a-uuid"), "");
    assert.equal(parseProjectIdParam(null), "");

    assert.equal(parseProjectsPage("4"), 4);
    assert.equal(parseProjectsPage("0"), 1);
    assert.equal(parseProjectsPage("bad"), 1);
  });
});

describe("Project & Task query param builders", () => {
  it("constructs exact backend query params with trimming and 150-char search cap", () => {
    assert.equal(
      buildProjectListParams({ page: 2, pageSize: 20, search: "  site  ", status: "active" }),
      "skip=20&limit=20&search=site&status=active"
    );
    const longProject = new URLSearchParams(
      buildProjectListParams({ page: 1, pageSize: 20, search: "p".repeat(200) })
    );
    assert.equal(longProject.get("search")?.length, 150);

    const uuid = "11111111-2222-3333-4444-555555555555";
    assert.equal(
      buildTaskListParams({
        page: 1,
        pageSize: 20,
        search: " wire ",
        status: "review",
        projectId: uuid,
      }),
      `skip=0&limit=20&search=wire&status=review&project_id=${uuid}`
    );
    assert.equal(
      buildTaskListParams({ page: 1, pageSize: 20, projectId: "invalid" }),
      "skip=0&limit=20"
    );
  });
});

describe("Project permissions & task progress calculation", () => {
  it("enforces role permissions and roleReady fail-closed guard", () => {
    assert.deepEqual(getProjectPermissions("owner", true), {
      canModify: true,
      canDelete: true,
    });
    assert.deepEqual(getProjectPermissions("admin", true), {
      canModify: true,
      canDelete: true,
    });
    assert.deepEqual(getProjectPermissions("manager", true), {
      canModify: true,
      canDelete: false,
    });
    assert.deepEqual(getProjectPermissions("staff", true), {
      canModify: false,
      canDelete: false,
    });
    assert.deepEqual(getProjectPermissions("owner", false), {
      canModify: false,
      canDelete: false,
    });
  });

  it("computes progress only from complete authoritative counts excluding cancelled tasks", () => {
    assert.equal(computeTaskProgress(null, 10), null);
    assert.equal(
      computeTaskProgress(
        { todo: 0, in_progress: 0, review: 0, completed: 0, cancelled: 0 },
        0
      ),
      null
    );
    assert.equal(
      computeTaskProgress(
        { todo: 0, in_progress: 0, review: 0, completed: 0, cancelled: 3 },
        3
      ),
      null
    );
    assert.deepEqual(
      computeTaskProgress(
        { todo: 1, in_progress: 1, review: 0, completed: 2, cancelled: 1 },
        5
      ),
      { completed: 2, activeTotal: 4, total: 5, percent: 50 }
    );
  });
});

describe("Project detail contract checks", () => {
  it("replaces stale AI Project Agent notice with live link", () => {
    const page = readSrc("app/app/projects/[projectId]/page.tsx");
    assert.doesNotMatch(page, /not yet connected to a backend API/i);
    assert.match(page, /\/app\/insights\?tab=agents/);
    assert.doesNotMatch(page, /127\.0\.0\.1:8000/);
  });
});
