import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteRunDirectory } from "./deleteRunDirectory.ts";

test("permission failures revalidate and use a fixed Docker command for only the selected folder", async () => {
  const events: string[] = [];
  let args: string[] = [];
  await deleteRunDirectory(
    "/saved/run with spaces",
    async () => {
      events.push("verify");
    },
    {
      remove: async () => {
        events.push("remove");
        throw Object.assign(new Error("denied"), { code: "EACCES" });
      },
      docker: async (value) => {
        events.push("docker");
        args = value;
      },
    },
  );
  assert.deepEqual(events, ["remove", "verify", "docker"]);
  assert.ok(args.includes("--network=none"));
  assert.ok(args.includes("type=bind,src=/saved,dst=/runs"));
  assert.deepEqual(args.slice(-3), ["-rf", "--", "/runs/run with spaces"]);
});

test("normal deletion and unrelated errors never invoke Docker", async () => {
  const unexpected = async () => {
    throw new Error("Unexpected Docker or verification");
  };
  await deleteRunDirectory("/saved/run", unexpected, {
    remove: async () => {},
    docker: unexpected,
  });
  await assert.rejects(
    deleteRunDirectory("/saved/run", unexpected, {
      remove: async () => {
        throw Object.assign(new Error("read-only"), { code: "EROFS" });
      },
      docker: unexpected,
    }),
    /read-only/,
  );
});

test("failed revalidation prevents Docker deletion", async () => {
  await assert.rejects(
    deleteRunDirectory(
      "/saved/run",
      async () => {
        throw new Error("Associated job");
      },
      {
        remove: async () => {
          throw Object.assign(new Error("denied"), { code: "EPERM" });
        },
        docker: async () => {
          assert.fail("Must not delete");
        },
      },
    ),
    /Associated job/,
  );
});

test("read-only Docker deployment retries only when explicitly enabled", async () => {
  const previous = process.env.TAMPER_STUDIO_DELETE_READONLY;
  process.env.TAMPER_STUDIO_DELETE_READONLY = "1";
  try {
    let verified = false;
    let called = false;
    await deleteRunDirectory(
      "/saved/run",
      async () => {
        verified = true;
      },
      {
        remove: async () => {
          throw Object.assign(new Error("read-only"), { code: "EROFS" });
        },
        docker: async () => {
          assert.equal(verified, true);
          called = true;
        },
      },
    );
    assert.equal(called, true);
  } finally {
    if (previous === undefined)
      delete process.env.TAMPER_STUDIO_DELETE_READONLY;
    else process.env.TAMPER_STUDIO_DELETE_READONLY = previous;
  }
});

test("Docker permission denial retries with run ownership and the parent group after revalidation", async () => {
  const calls: string[][] = [];
  let checks = 0;
  await deleteRunDirectory(
    "/saved/run",
    async () => {
      checks++;
    },
    {
      remove: async () => {
        throw Object.assign(new Error(), { code: "EACCES" });
      },
      stat: async (path) => ({
        uid: 1003,
        gid: path === "/saved" ? 65534 : 1003,
        isDirectory: () => true,
      }),
      docker: async (args) => {
        calls.push(args);
        assert.equal(checks, calls.length);
        if (calls.length === 1)
          throw Object.assign(new Error(), {
            stderr: "rm: can't remove '/runs/run/file': Permission denied",
          });
      },
    },
  );
  assert.equal(calls.length, 2);
  assert.ok(calls[1].includes("--user=1003:1003"));
  assert.ok(calls[1].includes("--group-add=65534"));
  assert.ok(!calls[1].some((arg) => arg.startsWith("--cap-add")));
  assert.deepEqual(calls[1].slice(-3), ["-rf", "--", "/runs/run"]);
});
