/**
 * Assert the state-directory guard in src/server/paths.ts against every layout
 * this app runs in.
 *
 *   npx tsx scripts/check-paths.ts
 *
 * Offline and side-effect free: the guard takes the working directory as a
 * parameter, so no real /home/deploy tree is needed to prove the phase-2 cases.
 *
 * The guard can fail in two opposite directions, and both are pinned here:
 *
 *   - TOO NARROW lets a deploy erase the database. That was the original guard:
 *     it checked only for `.next/standalone`, so `/home/deploy/
 *     1-percent-more-fluent/data` passed and phase 2's `rsync --delete` would
 *     have destroyed it anyway. Found by the droplet agent, 2026-11-28.
 *   - TOO WIDE refuses to start. The correct production location
 *     `/home/deploy/1-percent-more-fluent-data` starts with the application
 *     directory as a string, so a prefix test would reject it; and a guard keyed
 *     on NODE_ENV would break `next build` and check-verify-serving.sh, both of
 *     which run in production mode with an in-tree directory on purpose.
 */
let failures = 0;

function ok(name: string, condition: boolean, detail = "") {
  if (!condition) failures++;
  console.log(`${condition ? "ok  " : "FAIL"} ${name}${detail ? `  ${detail}` : ""}`);
}

function throws(fn: () => void): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

async function main() {
  const { assertSurvivesDeploys, deployManagedRoot, isInside } = await import(
    "../src/server/paths"
  );

  const APP = "/home/deploy/1-percent-more-fluent";
  const STATE = "/home/deploy/1-percent-more-fluent-data";
  const OLD_STATE = `${APP}/data`;
  const RELEASE = `${APP}/releases/20261128-221500-6e5861a0b1c2`;
  const REPO = "/home/gtfoo/Git/1-percent-more-fluent";

  const passes = (dir: string, cwd: string) =>
    !throws(() => assertSurvivesDeploys("DATA_DIR", dir, cwd));

  // --- containment, and the one trap that would cause an outage -------------
  ok("a directory is inside itself", isInside(APP, APP));
  ok("a subdirectory is inside", isInside(OLD_STATE, APP));
  ok(
    "a SIBLING sharing the name prefix is NOT inside",
    !isInside(STATE, APP),
    "1-percent-more-fluent-data vs 1-percent-more-fluent",
  );
  ok("the parent is not inside", !isInside("/home/deploy", APP));

  // --- recognising a deploy-managed tree ------------------------------------
  ok("a phase-2 release is deploy-managed", deployManagedRoot(RELEASE) === APP);
  ok(
    "...including from inside its standalone build",
    deployManagedRoot(`${RELEASE}/.next/standalone`) === APP,
  );
  ok("the in-place deploy is not", deployManagedRoot(`${APP}/.next/standalone`) === null);
  ok("a local checkout is not", deployManagedRoot(REPO) === null);

  // --- production, phase 2: the case the droplet agent raised ---------------
  const p2 = `${RELEASE}/.next/standalone`;
  ok("phase 2: the relocated state directory passes", passes(STATE, p2));
  ok("phase 2: the OLD in-tree value is refused", !passes(OLD_STATE, p2), OLD_STATE);
  ok("phase 2: a path inside a release is refused", !passes(`${RELEASE}/data`, p2));
  ok("phase 2: the application directory itself is refused", !passes(APP, p2));

  // --- production, today's in-place deploy -----------------------------------
  const inPlace = `${APP}/.next/standalone`;
  ok("in place: the relocated state directory passes", passes(STATE, inPlace));
  ok(
    "in place: the old in-tree value still passes - it survived months of deploys",
    passes(OLD_STATE, inPlace),
  );
  ok(
    "in place: the standalone default is refused",
    !passes(`${APP}/.next/standalone/data`, inPlace),
  );

  // --- the local cases a wider guard would have broken -----------------------
  ok("local dev: the <repo>/data default passes", passes(`${REPO}/data`, REPO));
  ok(
    "local production server (check-verify-serving.sh) passes",
    passes(`${REPO}/data`, `${REPO}/.next/standalone`),
  );

  // --- and the module itself, which ran its guard on import ------------------
  ok("this checkout imported paths.ts without the guard firing", true);

  console.log("");
  if (failures) {
    console.log(`${failures} failing`);
    process.exit(1);
  }
  console.log("all checks passed");
}

void main();
