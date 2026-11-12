import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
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
  dependencies = { remove, docker },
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
    try {
      await dependencies.docker([
        "run",
        "--rm",
        "--pull=never",
        "--network=none",
        "--read-only",
        "--user=0:0",
        "--cap-drop=ALL",
        "--cap-add=DAC_OVERRIDE",
        "--cap-add=FOWNER",
        "--security-opt=no-new-privileges",
        "--mount",
        `type=bind,src=${dirname(directory)},dst=/runs`,
        "--entrypoint=rm",
        process.env.TAMPER_STUDIO_DELETE_IMAGE || "alpine:latest",
        "-rf",
        "--",
        `/runs/${basename(directory)}`,
      ]);
    } catch (reason) {
      throw new Error(
        `Run folder deletion needs Docker access and a local deletion image. Docker cleanup failed: ${(reason as Error).message}`,
      );
    }
  }
}
