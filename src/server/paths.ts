import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/**
 * Where persistent state lives: the SQLite database and the synthesised audio.
 *
 * NOT derived from `process.cwd()` in production, and this is the whole point
 * of the file. Next's standalone server calls `process.chdir(__dirname)` on its
 * sixth line, so once deployed the working directory is `.next/standalone` -
 * a directory every rebuild throws away and recreates.
 *
 * Left to default, that means each deploy silently starts from a brand-new
 * empty database and orphans the entire audio cache, which costs real money to
 * regenerate. Nothing errors; the app just quietly forgets everything. So
 * production sets DATA_DIR explicitly, and the guard below turns the mistake
 * into a startup failure rather than a slow data leak.
 *
 * Since 2026-11-28 production state lives OUTSIDE the application directory,
 * at /home/deploy/1-percent-more-fluent-data - moved there by the droplet agent
 * as the first gate of phase 2. See assertSurvivesDeploys for what that means
 * for the guard.
 */
export const DATA_DIR = resolve(process.env.DATA_DIR ?? join(process.cwd(), "data"));

/** Synthesised audio. Served by src/app/audio/[file], never from public/. */
export const AUDIO_DIR = resolve(process.env.AUDIO_DIR ?? join(DATA_DIR, "audio"));

/**
 * Is `child` the same directory as `parent`, or inside it?
 *
 * `relative()`, never a string-prefix test, and the reason is specific: the
 * production state directory is `/home/deploy/1-percent-more-fluent-data`,
 * which STARTS WITH the application directory `/home/deploy/1-percent-more-fluent`
 * as a string. A `startsWith` check would reject the correct location, and the
 * app would refuse to start in production - an outage caused by the guard.
 */
export function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  if (rel === "") return true;
  return !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
}

/**
 * The application directory a deploy REPLACES, or null if no deploy does.
 *
 * Under phase 2 every build unpacks into `releases/<stamp>-<sha>` inside the
 * application directory, behind a `current` symlink that `getcwd()` has already
 * resolved, and `rsync --delete` removes anything the artifact does not carry.
 * So the code running from inside a `releases/` directory is the signal that the
 * whole application directory above it is deploy-managed.
 *
 * Deliberately NOT "any path under the working tree", which is what a naive
 * version of this would check. In-tree state is correct in two places that
 * matter: local development, where `<repo>/data` is the default and nothing ever
 * replaces the tree, and the in-place deploy this app used until phase 2, under
 * which `/home/deploy/1-percent-more-fluent/data` survived every deploy for
 * months. A structural check cannot tell those apart from phase 2 - and one keyed
 * on NODE_ENV fails too, because `next build` runs with NODE_ENV=production and
 * no DATA_DIR, and check-verify-serving.sh runs the production server locally
 * with an in-tree DATA_DIR on purpose. Both would break.
 */
export function deployManagedRoot(cwd: string): string | null {
  let dir = cwd;
  // The standalone server chdir's into its own directory before loading us.
  if (basename(dir) === "standalone" && basename(dirname(dir)) === ".next") {
    dir = dirname(dirname(dir));
  }
  return basename(dirname(dir)) === "releases" ? dirname(dirname(dir)) : null;
}

/**
 * Throw if `dir` would be destroyed by a deploy.
 *
 * Two hazards, checked separately because they have different scopes:
 *
 *   - Inside the standalone build output. Wiped on every rebuild in every
 *     layout, so this one holds everywhere.
 *   - Inside a deploy-managed application directory. Only true under phase 2,
 *     so this one applies only where deployManagedRoot can see it. The droplet
 *     agent found the gap on 2026-11-28: the old value of DATA_DIR,
 *     `/home/deploy/1-percent-more-fluent/data`, passed the first check and
 *     would still have been erased by phase 2's `rsync --delete`.
 *
 * `cwd` is a parameter rather than read here so scripts/check-paths.ts can prove
 * every layout without a real /home/deploy tree.
 */
export function assertSurvivesDeploys(name: string, dir: string, cwd: string): void {
  if (dir.includes(`.next${sep}standalone`)) {
    throw new Error(
      `${name} resolved to ${dir}, inside the build output. The standalone ` +
        `server chdir's into .next/standalone, so this would be wiped on every ` +
        `deploy. Set ${name} to a path outside the build - see DEPLOY.md.`,
    );
  }
  const root = deployManagedRoot(cwd);
  if (root && isInside(dir, root)) {
    throw new Error(
      `${name} resolved to ${dir}, inside ${root}, which every deploy replaces: ` +
        `the build unpacks into ${root}/releases and rsync --delete removes ` +
        `anything the artifact does not carry. Set ${name} to a path outside ` +
        `the application directory, such as ${root}-data - see DEPLOY.md.`,
    );
  }
}

// getcwd() already resolves symlinks on Linux; realpath is belt and braces for
// the `current` symlink phase 2 runs behind.
let cwd = process.cwd();
try {
  cwd = realpathSync(cwd);
} catch {
  // Keep the unresolved path - the checks still work on it.
}

for (const [name, dir] of [
  ["DATA_DIR", DATA_DIR],
  ["AUDIO_DIR", AUDIO_DIR],
] as const) {
  assertSurvivesDeploys(name, dir, cwd);
}
