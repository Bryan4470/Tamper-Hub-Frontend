import { execFile } from "node:child_process";
import { lstat, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const remove = (directory: string) => rm(directory, { recursive: true });
const docker = async (args: string[]) => {
  await execute("docker", args, { timeout: 120000, maxBuffer: 64 * 1024 });
};

// Call only after validating the discovered run and checking associated jobs.
export async function deleteRunDirectory(
  directory: string,
  revalidate: () => Promise<void>,
  dependencies: {
    remove: typeof remove;
    docker: typeof docker;
    stat?: (
      path: string,
    ) => Promise<{ uid: number; gid: number; isDirectory(): boolean }>;
  } = { remove, docker },
) {
  if (!isAbsolute(directory) || directory === "/" || directory.includes(","))
    throw new Error("Invalid run directory for deletion.");
  try {
    await dependencies.remove(directory);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const readOnlyFallback =
      code === "EROFS" && process.env.TAMPER_STUDIO_DELETE_READONLY === "1";
    if (code !== "EACCES" && code !== "EPERM" && !readOnlyFallback) throw error;
    await revalidate();
    const cleanup = (identity: string[]) =>
      dependencies.docker([
        "run",
        "--rm",
        "--pull=never",
        "--network=none",
        "--read-only",
        "--cap-drop=ALL",
        ...identity,
        "--security-opt=no-new-privileges",
        "--mount",
        `type=bind,src=${dirname(directory)},dst=/runs`,
        "--entrypoint=rm",
        process.env.TAMPER_STUDIO_DELETE_IMAGE || "alpine:latest",
        "-rf",
        "--",
        `/runs/${basename(directory)}`,
      ]);
    try {
      await cleanup([
        "--user=0:0",
        "--cap-add=DAC_OVERRIDE",
        "--cap-add=FOWNER",
      ]);
    } catch (error) {
      const stderr = (error as { stderr?: string }).stderr ?? "";
      if (!/^rm: .*Permission denied/im.test(stderr)) {
        throw new Error(`Docker cleanup failed: ${(error as Error).message}`);
      }
      await revalidate();
      const stat = dependencies.stat ?? lstat;
      const [run, parent] = await Promise.all([
        stat(directory),
        stat(dirname(directory)),
      ]);
      if (!run.isDirectory() || !parent.isDirectory())
        throw new Error("Run directory changed. Refresh and retry.");
      try {
        await cleanup([
          `--user=${run.uid}:${run.gid}`,
          `--group-add=${parent.gid}`,
        ]);
      } catch (reason) {
        throw new Error(
          `Docker cleanup as the run owner failed: ${(reason as Error).message}`,
        );
      }
    }
  }
}
