#!/usr/bin/env node
/**
 * One command that gets the npm packages ready for an EAS build.
 *
 *   update-packages.bat            (then run build-app.bat)
 *   update-packages.bat --reset    also delete node_modules and package-lock.json and start from package.json
 *   node scripts/update-packages.js
 *
 * Why it exists: EAS installs with npm 10.8.2 ("npm ci"), but a newer npm on this computer writes a package-lock.json that npm 10.8.2
 * rejects ("Missing: typescript@... from lock file"). Everything here therefore runs through npm 10.8.2, the version EAS uses.
 *
 * What it does, in order:
 *   1. checks Node.js and npm, and that package.json's `expo` is on the same SDK as the other Expo packages (if not, it sets `expo` to the
 *      newest version of that SDK and says so);
 *   2. rewrites package-lock.json with npm 10.8.2 and checks it the way EAS does (`npm ci --dry-run`); if that still fails it rebuilds the
 *      lockfile from package.json alone (the old file is kept as package-lock.json.bak until the new one passes);
 *   3. installs node_modules from that lockfile when they are missing, out of date or the lockfile changed;
 *   4. checks the Expo SDK package versions (`expo install --check`) and, only when something is still off, fixes them
 *      (`expo install --fix`) and repeats steps 2 and 3;
 *   5. says what to run next.
 *
 * The pure parts (parseArgs, lockProblem, expoFixNeeded, sdkMismatch, newestExpo, withExpoRange, fixCrossesSdk) are unit tested in scripts/__tests__/update-packages.test.js.
 */
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const EAS_NPM = 'npm@10.8.2'; // the npm that EAS runs "npm ci" with
const LOCK = path.join(ROOT, 'package-lock.json');
const LOCK_BACKUP = `${LOCK}.bak`;
const NPM_QUIET = ['--include=dev', '--no-audit', '--no-fund'];

const USAGE = `Usage:  update-packages.bat [--reset]

  (no option)  make package-lock.json and node_modules match what EAS installs, then run build-app.bat
  --reset      first delete node_modules and package-lock.json, then rebuild both from package.json (slower, fixes a stubborn mess)`;

// ── pure parts ───────────────────────────────────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = { reset: false, help: false, errors: [] };
  for (const raw of argv) {
    const a = String(raw).trim().toLowerCase();
    if (!a) continue;
    if (['-h', '--help', '/?', 'help'].includes(a)) out.help = true;
    else if (a === '--reset' || a === 'reset') out.reset = true;
    else out.errors.push(`Unknown argument "${raw}".`);
  }
  return out;
}

function nodeVersionIsSupported(version) {
  const major = Number(String(version).split('.')[0]);
  return Number.isInteger(major) && major >= 20;
}

function commandOutput(result) {
  return [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
}

/** null when the lockfile installs with the EAS npm, else the reason (npm's own words, trimmed to the useful lines). */
function lockProblem(result) {
  if (result && result.status === 0) return null;
  const text = commandOutput(result || {});
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^npm (error|ERR!)\s?/i, '').trim()).filter(Boolean);
  const useful = lines.filter((l) => /^(Missing|Invalid|Extraneous|code |peer |Could not|ETARGET|ERESOLVE|notarget)/i.test(l) || /lock file|in sync/i.test(l));
  return (useful.length ? useful : lines).slice(0, 8).join('\n') || 'npm ci --dry-run failed without a message';
}

const majorOf = (range) => {
  const m = /(\d+)\./.exec(String(range || ''));
  return m ? Number(m[1]) : null;
};

/**
 * package.json whose `expo` is on a different SDK than the other Expo packages (e.g. expo ^52 next to expo-router ~58): npm cannot make a
 * lockfile of that, and "expo install --fix" would then drag every package to the wrong SDK. Returns a message, or null when consistent.
 */
function sdkProblem(pkg) {
  const deps = { ...((pkg && pkg.devDependencies) || {}), ...((pkg && pkg.dependencies) || {}) };
  const expoMajor = majorOf(deps.expo);
  if (expoMajor === null) return null;
  const others = Object.entries(deps)
    .filter(([name]) => /^expo-(?!modules)/.test(name) || name === '@expo/metro-runtime')
    .map(([name, range]) => [name, majorOf(range)])
    .filter(([, major]) => major !== null && major >= 40);
  if (others.length < 3) return null;
  const counts = new Map();
  others.forEach(([, major]) => counts.set(major, (counts.get(major) || 0) + 1));
  const [sdk] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (sdk === expoMajor) return null;
  const sample = others.filter(([, major]) => major === sdk).slice(0, 3).map(([name]) => name).join(', ');
  return { current: deps.expo, expoMajor, sdk, sample };
}

function sdkMismatch(pkg) {
  const p = sdkProblem(pkg);
  if (!p) return null;
  return `package.json has "expo": "${p.current}" (SDK ${p.expoMajor}) but most Expo packages (${p.sample}, ...) are SDK ${p.sdk}. They must be the same SDK.`;
}

/** The newest published `expo` of one SDK major, from the output of `npm view expo@^<major> version --json` (one version or a list). */
function newestExpo(viewOutput, sdk) {
  let list;
  try { list = JSON.parse(String(viewOutput || '').trim()); } catch { return null; }
  list = (Array.isArray(list) ? list : [list]).filter((v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) && Number(v.split('.')[0]) === sdk);
  if (!list.length) return null;
  const num = (v) => v.split('.').map(Number);
  list.sort((a, b) => { const x = num(a), y = num(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  return list[list.length - 1];
}

/** package.json text with the `expo` dependency set to `range`; null when the line is not found exactly once. */
function withExpoRange(raw, range) {
  const re = /("expo"\s*:\s*")[^"]*(")/g;
  if ((raw.match(re) || []).length !== 1) return null;
  return raw.replace(re, `$1${range}$2`);
}

/** True when the Expo check wants `expo` itself on another major (a different SDK): never apply that automatically. */
function fixCrossesSdk(checkOutput) {
  const m = /^\s*expo@(\d+)\.\S*\s+-\s+expected version:\s*[~^]?(\d+)\./m.exec(String(checkOutput || ''));
  return !!m && m[1] !== m[2];
}

/** `expo install --check` exits non-zero (and says so) when a package is not the version this Expo SDK wants. */
function expoFixNeeded(result) {
  return !!result && result.status !== 0;
}

// ── side effects ─────────────────────────────────────────────────────────────────────────────────────────────────
function run(cmd, args, extra = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, shell: process.platform === 'win32', encoding: 'utf8', ...extra });
}

const say = (m = '') => console.log(m);
const heading = (m) => say(`\n== ${m}`);

function sha(file) {
  return fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
}

const easNpm = (args, extra) => run('npx', ['--yes', EAS_NPM, ...args], extra);
const lockDryRun = () => easNpm(['ci', '--dry-run', ...NPM_QUIET]);
const regenerateLock = () => easNpm(['install', '--package-lock-only', ...NPM_QUIET], { stdio: 'inherit' });

/** Makes package-lock.json installable with the EAS npm and node_modules equal to it. Returns an error text, or null when all is well. */
function syncLockAndModules(lockHashBefore, when = '') {
  heading(`Writing package-lock.json with ${EAS_NPM}${when ? ` (${when})` : ''}`);
  let regen = regenerateLock();
  let problem = regen.status === 0 ? lockProblem(lockDryRun()) : `npm install --package-lock-only failed (exit code ${regen.status})`;

  if (problem) {
    say(`\nThe lockfile still does not install with ${EAS_NPM}:\n${problem}`);
    heading('Rebuilding package-lock.json from package.json alone');
    fs.rmSync(LOCK, { force: true });
    regen = regenerateLock();
    problem = regen.status === 0 ? lockProblem(lockDryRun()) : `npm install --package-lock-only failed (exit code ${regen.status})`;
    if (problem) {
      if (fs.existsSync(LOCK_BACKUP)) fs.copyFileSync(LOCK_BACKUP, LOCK);
      return `still not installable with ${EAS_NPM}:\n${problem}\nThe previous package-lock.json was put back. Fix the package named above in package.json (a version that does not exist or conflicts), then run this again.`;
    }
  }
  say(`package-lock.json installs cleanly with ${EAS_NPM}, the same as EAS.`);
  const changed = sha(LOCK) !== lockHashBefore;
  say(changed ? 'package-lock.json was updated. Commit it with your other changes.' : 'package-lock.json did not change.');

  heading('Checking node_modules');
  const ls = run('npm', ['ls', '--depth=0']);
  if (!changed && ls.status === 0 && fs.existsSync(path.join(ROOT, 'node_modules', 'expo'))) {
    say('node_modules already matches package-lock.json.');
    return null;
  }
  say(`Installing node_modules from package-lock.json with ${EAS_NPM} (this can take a few minutes)...`);
  const install = easNpm(['ci', ...NPM_QUIET], { stdio: 'inherit' });
  if (install.status !== 0) {
    return 'the install failed. If the message above mentions EBUSY or EPERM, close Metro, VS Code terminals and anything using this folder. Otherwise run "update-packages.bat --reset".';
  }
  const verify = run('npm', ['ls', '--depth=0']);
  if (verify.status !== 0) return `the install finished but npm still reports problems:\n${commandOutput(verify)}`;
  say('node_modules installed and verified.');
  return null;
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) { say(USAGE); return 0; }
  if (opts.errors.length) { opts.errors.forEach((e) => say(`Error: ${e}`)); say(`\n${USAGE}`); return 2; }

  heading('Checking Node.js and npm');
  if (!nodeVersionIsSupported(process.versions.node)) {
    say(`Error: Node.js 20 or newer is required; found ${process.versions.node}. Install it, open a new terminal and run this again.`);
    return 1;
  }
  const npmV = run('npm', ['--version']);
  if (npmV.status !== 0) { say('Error: npm was not found on PATH. Reinstall Node.js, open a new terminal and run this again.'); return 1; }
  say(`Node.js ${process.versions.node}, npm ${String(npmV.stdout).trim()} on this computer. EAS installs with ${EAS_NPM}, so that is what is used below.`);
  if (!fs.existsSync(path.join(ROOT, 'package.json'))) { say('Error: package.json was not found. Run this from the project folder.'); return 1; }
  try {
    const pkgPath = path.join(ROOT, 'package.json');
    const raw = fs.readFileSync(pkgPath, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) { // a byte-order mark (some editors and PowerShell add it) makes Expo's own tools fail with "Unexpected token"
      fs.writeFileSync(pkgPath, raw.slice(1));
      say('Removed a byte-order mark from the start of package.json (Expo and npm cannot read it).');
    }
    const problem = sdkProblem(JSON.parse(raw.replace(/^\uFEFF/, '')));
    if (problem) {
      heading('Fixing the Expo SDK in package.json');
      say(sdkMismatch(JSON.parse(raw.replace(/^\uFEFF/, ''))));
      const view = run('npm', ['view', `expo@^${problem.sdk}`, 'version', '--json']);
      const newest = view.status === 0 ? newestExpo(view.stdout, problem.sdk) : null;
      const current = fs.readFileSync(pkgPath, 'utf8');
      const fixed = newest ? withExpoRange(current, `^${newest}`) : null;
      if (!fixed) {
        say(`Error: could not look up the newest SDK ${problem.sdk} version of expo (is the internet on?). Set "expo" to "^${problem.sdk}.x" in package.json by hand, then run this again. Nothing was changed.`);
        return 1;
      }
      fs.writeFileSync(pkgPath, fixed);
      say(`Set "expo" to "^${newest}" (SDK ${problem.sdk}, the same as the other Expo packages). Look at the change with "git diff package.json" before you commit.`);
    }
  } catch (e) {
    say(`Error: package.json could not be read: ${e.message}`);
    return 1;
  }

  if (fs.existsSync(LOCK)) fs.copyFileSync(LOCK, LOCK_BACKUP); // restored if nothing installable can be produced

  if (opts.reset) {
    heading('Reset: removing node_modules and package-lock.json');
    fs.rmSync(path.join(ROOT, 'node_modules'), { recursive: true, force: true });
    fs.rmSync(LOCK, { force: true });
    if (fs.existsSync(path.join(ROOT, 'node_modules'))) {
      say('Error: node_modules could not be deleted. Close Metro, VS Code terminals and anything else using this folder, then run again.');
      return 1;
    }
  }

  let failure = syncLockAndModules(sha(LOCK));
  if (failure) { say(`\nError: ${failure}`); return 1; }

  // The Expo check compares what is installed with what this Expo SDK expects, so it only means something once node_modules matches
  // the lockfile (above). When it still fails the package.json versions themselves are off: fix them, then sync again.
  heading('Checking Expo SDK package versions');
  let check = run('npx', ['expo', 'install', '--check']);
  if (expoFixNeeded(check)) {
    if (fixCrossesSdk(commandOutput(check))) {
      say(`\nError: the Expo check wants a different Expo SDK than the one installed, so nothing was changed automatically:\n${commandOutput(check).split(/\r?\n/).slice(0, 8).join('\n')}`);
      say('Check the "expo" version in package.json, then run this again.');
      return 1;
    }
    say('Some packages are not the versions this Expo SDK expects. Fixing them with "expo install --fix"...');
    const lockBeforeFix = sha(LOCK);
    const fix = run('npx', ['expo', 'install', '--fix'], { stdio: 'inherit' });
    if (fix.status !== 0) { say('\nError: "expo install --fix" failed. Read the npm message above, then run this again.'); return 1; }
    failure = syncLockAndModules(lockBeforeFix, 'after the Expo fix');
    if (failure) { say(`\nError: ${failure}`); return 1; }
    check = run('npx', ['expo', 'install', '--check']);
    if (expoFixNeeded(check)) {
      say(`\nError: some packages still do not match the Expo SDK:\n${commandOutput(check).split(/\r?\n/).slice(0, 14).join('\n')}`);
      say('Build-app.bat would stop at the same check. Update those packages in package.json, then run this again.');
      return 1;
    }
  }
  say('Expo SDK package versions are right.');

  if (fs.existsSync(LOCK_BACKUP)) fs.rmSync(LOCK_BACKUP, { force: true });
  say('\nDone. Now run:  build-app.bat <android|ios> <development|preview|production>');
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`Error: ${e && e.message ? e.message : e}`); process.exitCode = 1; }
}

module.exports = { parseArgs, nodeVersionIsSupported, lockProblem, expoFixNeeded, sdkMismatch, sdkProblem, newestExpo, withExpoRange, fixCrossesSdk, EAS_NPM };
