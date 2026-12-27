import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const reposDir = resolve(import.meta.dirname, "../repos");

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function summarizeLocalDrift(cwd: string): { modified: string[]; untracked: string[] } {
  const modified = git(cwd, ["diff", "--ignore-cr-at-eol", "--name-only"])
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const untracked = git(cwd, ["ls-files", "--others", "--exclude-standard"])
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { modified, untracked };
}

function main(): void {
  console.log("\n=== LuxAlgo-AI Upstream Checker (All 9 LuxAlgo Repos) ===\n");
  const entries = readdirSync(reposDir)
    .filter((name) => statSync(join(reposDir, name)).isDirectory())
    .sort((a, b) => a.localeCompare(b));

  let updatesFound = 0;
  let patchedRepos = 0;

  for (const name of entries) {
    const dir = join(reposDir, name);
    try {
      const branch = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
      const localSha = git(dir, ["rev-parse", "--short", "HEAD"]);
      const localDate = git(dir, ["show", "-s", "--format=%cd", "--date=short", "HEAD"]);
      git(dir, ["fetch", "origin", branch, "--quiet"]);
      const remoteSha = git(dir, ["rev-parse", "--short", `origin/${branch}`]);
      const remoteDate = git(dir, ["show", "-s", "--format=%cd", "--date=short", `origin/${branch}`]);
      const drift = summarizeLocalDrift(dir);
      const driftTags: string[] = [];
      if (drift.modified.length > 0) {
        patchedRepos += 1;
        driftTags.push(`local-patch:${drift.modified.length}`);
      }
      if (drift.untracked.length > 0) {
        driftTags.push(`untracked:${drift.untracked.length}`);
      }
      const suffix = driftTags.length > 0 ? ` [${driftTags.join(", ")}]` : "";

      if (localSha === remoteSha) {
        console.log(`[UP-TO-DATE] ${name.padEnd(16)} (${branch}) @ ${localSha} (${localDate})${suffix}`);
      } else {
        updatesFound += 1;
        console.log(
          `[UPDATE]     ${name.padEnd(16)} (${branch}) local=${localSha} (${localDate}) -> origin=${remoteSha} (${remoteDate})${suffix}`,
        );
        const log = git(dir, [
          "log",
          `HEAD..origin/${branch}`,
          "--no-merges",
          "--pretty=format:             - %h (%ad) %s",
          "--date=short",
          "-n",
          "8",
        ]);
        if (log) console.log(log);
      }
      if (drift.modified.length > 0) {
        console.log(`             local patches (preserve on sync): ${drift.modified.join(", ")}`);
      }
    } catch (e) {
      console.log(`[ERROR]      ${name.padEnd(16)} ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  console.log(
    updatesFound > 0
      ? `\nFound upstream updates in ${updatesFound}/${entries.length} repo(s).`
      : `\nAll ${entries.length} LuxAlgo repos are up to date with GitHub origin.`,
  );
  console.log(
    patchedRepos > 0
      ? `Local tracked patch guard: ${patchedRepos}/${entries.length} repo(s) carry local patches — merge carefully, never hard-reset.\n`
      : `Local tracked patch guard: 0/${entries.length} repo(s) carry local patches.\n`,
  );
}

main();
