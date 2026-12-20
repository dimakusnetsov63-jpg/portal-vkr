import { setTimeout as delay } from "node:timers/promises";

if (process.env.VERCEL_ENV === "production") {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  if (!sha || !/^[a-f0-9]{40}$/i.test(sha) || process.env.VERCEL_GIT_COMMIT_REF !== "main") {
    throw new Error("Production requires a Git deployment from main with a commit SHA.");
  }

  const url = new URL(`https://api.github.com/repos/dimakusnetsov63-jpg/portal-vkr/commits/${sha}/check-runs`);
  url.searchParams.set("check_name", "release-ready");
  url.searchParams.set("filter", "latest");
  url.searchParams.set("app_id", "15368"); // GitHub Actions

  const token = process.env.PORTAL_RELEASE_GITHUB_TOKEN;
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const deadline = Date.now() + 20 * 60_000;
  let passed = false;
  while (Date.now() < deadline) {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Could not verify GitHub release checks (HTTP ${response.status}).`);
    const { check_runs: checks } = await response.json();
    const check = checks
      .filter((run) => run.head_sha === sha && run.app?.slug === "github-actions" && run.name === "release-ready")
      .sort((a, b) => b.id - a.id)[0];
    if (check?.status === "completed") {
      if (check.conclusion !== "success") {
        throw new Error(`GitHub release-ready check ended with status ${check.conclusion}.`);
      }
      passed = true;
      break;
    }
    await delay(30_000);
  }

  if (!passed) throw new Error("Timed out waiting for the GitHub release-ready check.");
  console.log(`GitHub release-ready passed for ${sha}.`);
}
