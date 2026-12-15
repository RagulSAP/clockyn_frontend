#!/usr/bin/env node
/**
 * One command for an EAS build.
 *
 *   build-app.bat <android|ios> <development|preview|production> [--simulator] [--clear-cache] [--dry-run]
 *   node scripts/eas-build.js ios production
 *   npm run build:app -- android preview
 *
 * What it does, in order:
 *   1. checks the arguments, profile, and required project files;
 *   2. checks Node.js/npm and runs `npm ci` if package.json dependencies are missing or invalid;
 *   3. checks lockfile compatibility with npm 10.8.2, then validates app.config.ts and Expo SDK packages;
 *   4. checks Expo login and the EAS environment variables required by the app;
 *   5. runs `eas build` for that platform and profile (interactive, so credential questions work);
 *   6. after a successful iOS production build, optionally submits it to App Store Connect;
 *   7. when the build fails, downloads its log from Expo and explains the usual causes in plain words.
 *
 * `--simulator` (iOS + development only) builds for the iOS simulator (profile development-simulator, Mac needed to run it).
 * `--clear-cache` is passed to EAS (use it after changing native things). `--dry-run` only prints the checks and the command.
 * The pure parts (parseArgs, easProfile, preflight, diagnose) are unit tested in scripts/__tests__/eas-build.test.js.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');

const ROOT = path.resolve(__dirname, '..');
const PLATFORMS = ['android', 'ios'];
const PROFILES = ['development', 'preview', 'production'];
const ALIASES = { dev: 'development', prod: 'production', apple: 'ios' };

const USAGE = `Usage:  build-app.bat <android|ios> <development|preview|production> [--simulator] [--clear-cache] [--dry-run]

Examples:
  build-app.bat android preview          APK to share with colleagues
  build-app.bat ios preview              iPhone build for registered devices
  build-app.bat android production       .aab for Google Play
  build-app.bat ios production           build for App Store Connect / TestFlight
  build-app.bat ios development --simulator    iOS simulator build (Mac needed to run it)`;

// ── pure parts ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Arguments in any order, any letter case: one platform, one type, optional flags. */
function parseArgs(argv) {
  const out = { platform: null, profile: null, simulator: false, clearCache: false, dryRun: false, help: false, errors: [] };
  for (const raw of argv) {
    let a = String(raw).trim().toLowerCase();
    if (!a) continue;
    a = ALIASES[a] || a;
    if (['-h', '--help', '/?', 'help'].includes(a)) out.help = true;
    else if (a === '--simulator' || a === '--sim') out.simulator = true;
    else if (a === '--clear-cache') out.clearCache = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (PLATFORMS.includes(a)) {
      if (out.platform && out.platform !== a) out.errors.push('Give only one platform (android or ios).');
      out.platform = a;
    } else if (PROFILES.includes(a)) {
      if (out.profile && out.profile !== a) out.errors.push('Give only one type (development, preview or production).');
      out.profile = a;
    } else out.errors.push(`Unknown argument "${raw}".`);
  }
  if (!out.help) {
    if (!out.platform) out.errors.push('Missing the platform: android or ios.');
    if (!out.profile) out.errors.push('Missing the type: development, preview or production.');
    if (out.simulator && !(out.platform === 'ios' && out.profile === 'development')) {
      out.errors.push('--simulator only works with: ios development.');
    }
  }
  return out;
}

/** The profile name in eas.json. */
function easProfile(opts) {
  return opts.simulator ? 'development-simulator' : opts.profile;
}

/** The EAS environment (Expo project variables) of a profile: eas.json maps each profile to the environment of the same name. */
function easEnvironment(opts) {
  return opts.profile;
}

/** Checks of the project files, no network. Returns { errors, warnings, notes }. */
function preflight(opts, root = ROOT) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const profile = easProfile(opts);

  let easJson = null;
  try {
    easJson = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
  } catch (e) {
    errors.push(`eas.json is missing or not valid JSON (${e.message}).`);
  }
  if (easJson && !(easJson.build && easJson.build[profile])) errors.push(`eas.json has no build profile "${profile}".`);
  if (!fs.existsSync(path.join(root, 'app.config.ts'))) errors.push('app.config.ts is missing: run this from the Clockyn frontend project.');
  if (!fs.existsSync(path.join(root, 'package.json'))) errors.push('package.json is missing: run this from the Clockyn frontend project.');
  if (!fs.existsSync(path.join(root, 'package-lock.json'))) {
    errors.push('package-lock.json is missing: EAS installs with "npm ci", which needs it. Run "npm install" and commit the file.');
  }

  if (opts.platform === 'android') {
    if (!fs.existsSync(path.join(root, 'google-services.json'))) {
      warnings.push('google-services.json was not found here: Android push needs it (or the EAS file variable GOOGLE_SERVICES_JSON). The build still works without push.');
    }
  } else {
    if (!fs.existsSync(path.join(root, 'GoogleService-Info.plist'))) {
      warnings.push('GoogleService-Info.plist was not found here. iOS push needs it, either as this file or as the EAS file variable GOOGLE_SERVICE_INFO_PLIST. Without it the build still works, but the iPhone app has no push notifications.');
    }
    if (opts.simulator) {
      notes.push('Simulator build: it runs only in the iOS simulator on a Mac, and needs no Apple developer certificates.');
    } else if (opts.profile === 'production') {
      notes.push('iOS production: needs a paid Apple Developer account. EAS asks for your Apple ID the first time and can create the certificate and profile for you (answer yes).');
    } else {
      notes.push('iOS internal build: it installs only on iPhones registered with your Apple account. Run "eas device:create" once per phone before building. EAS asks for your Apple ID the first time.');
    }
    if (!opts.simulator) {
      notes.push('The iPhone app includes a notification extension (it shows the picture of a notification). Its app id is the bundle id plus ".notification-service"; EAS registers it and creates its profile on the first build (answer yes when asked).');
    }
  }
  return { errors, warnings, notes };
}

/** Plain-words explanations of the usual causes found in a build log (or an error message). */
function diagnose(text, opts = {}) {
  const t = String(text || '');
  const hints = [];
  const add = (re, hint) => {
    if (re.test(t) && !hints.includes(hint)) hints.push(hint);
  };
  const env = opts.profile || 'production';
  add(/EXPO_PUBLIC_API_BASE_URL is not set/i,
    `The EAS environment "${env}" has no EXPO_PUBLIC_API_BASE_URL. Add it:\n    eas env:create --name EXPO_PUBLIC_API_BASE_URL --value https://your-backend-address --environment ${env} --visibility plaintext`);
  add(/not authenticated|Apple (ID|account|Developer)|Apple Team|Authentication with Apple|Invalid Apple|two-factor|2FA/i,
    'Apple sign-in is the problem. Run the build in a normal terminal (not a scheduled job), sign in with the Apple ID that owns the paid Apple Developer account, and finish the two-factor prompt.');
  add(/Distribution Certificate|provisioning profile|Provisioning profile|credentials.*(invalid|expired|revoked|not found)|certificate.*(expired|revoked)/i,
    'The iOS signing certificate or provisioning profile is invalid or missing. Run "eas credentials", choose iOS and this profile, and let EAS generate new ones (or remove the old ones and build again).');
  add(/no (registered )?devices|device.*not (registered|included)|ad[- ]?hoc|does not include.*device/i,
    'Internal iOS builds install only on registered iPhones. Run "eas device:create", register the phone, then build again.');
  add(/bundle identifier.*(not available|already|in use|registered|cannot be registered)|Bundle ID.*(unavailable|not available|in use)/i,
    'The bundle identifier (APP_ID, default com.clockyn.app) is already taken by another Apple account or cannot be registered. Set APP_ID to an identifier you own, in the EAS environment, and use the same value everywhere.');
  add(/(?:missing|not found|could not|unable to|failed to|ENOENT)[^\r\n]*GoogleService-Info\.plist|GoogleService-Info\.plist[^\r\n]*(?:missing|not found|invalid|could not|unable to|failed)/i,
    'The iOS Firebase file is missing or wrong. Upload it as a file variable:\n    eas env:create --name GOOGLE_SERVICE_INFO_PLIST --type file --value ./GoogleService-Info.plist --environment ' + env + ' --visibility secret\n  Its bundle id must equal APP_ID.');
  add(/(?:missing|not found|could not|unable to|failed to|ENOENT)[^\r\n]*google-services\.json|google-services\.json[^\r\n]*(?:missing|not found|invalid|could not|unable to|failed)/i,
    'The Android Firebase file is missing or does not match the package name (APP_ID). Check google-services.json or the EAS file variable GOOGLE_SERVICES_JSON.');
  add(/npm (ERR!|error)|ERESOLVE|npm ci|package-lock\.json|lockfile/i,
    'Installing the packages failed. Regenerate the lockfile with "npx --yes npm@10.8.2 install --package-lock-only --include=dev", then verify with "npx --yes npm@10.8.2 ci --dry-run --include=dev".');
  add(/pod install|CocoaPods|\[!\].*Pod|Podfile|Pods\//i,
    'CocoaPods (iOS native libraries) failed. Open the "Install pods" phase in the build log. Try again with --clear-cache. A newly added native package or Firebase setting is the usual cause.');
  add(/xcodebuild|Run fastlane|\*\* BUILD FAILED \*\*|error: .*\.swift|Swift Compiler Error|Undefined symbols/i,
    'Xcode could not compile the app. Open the "Run fastlane" phase in the build log and read the first "error:" line.');
  add(/Execution failed for task|> Task :app:[^\r\n]*FAILED|FAILURE: Build failed|Gradle build failed/i,
    'The Android build (Gradle) failed. Open the "Run gradlew" phase in the build log and read the first "What went wrong" line.');
  add(/quota|limit.*(builds|plan)|free tier|monthly.*builds/i,
    'Your Expo plan has no builds left this month (check the Billing page on expo.dev).');
  return hints;
}

// ── running things ──────────────────────────────────────────────────────────────────────────────────────────────────
function run(cmd, args, extra = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, shell: process.platform === 'win32', encoding: 'utf8', ...extra });
}

function nodeVersionIsSupported(version) {
  const major = Number(String(version).split('.')[0]);
  return Number.isInteger(major) && major >= 20;
}

function commandOutput(result) {
  return [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
}

function ensureDependenciesInstalled(commandRunner = run, print = say) {
  const npm = commandRunner('npm', ['--version']);
  if (npm.status !== 0) {
    return 'npm is not available. Install Node.js 20 or newer with npm, then open a new terminal.';
  }

  const check = commandRunner('npm', ['ls', '--depth=0']);
  if (check.status === 0) {
    print('All package.json dependencies are installed.');
    return null;
  }

  print('\n== Restoring npm dependencies from package-lock.json');
  print('Dependencies are missing or out of sync. Running "npm ci"...');
  const install = commandRunner('npm', ['ci'], { stdio: 'inherit' });
  if (install.status !== 0) {
    return `npm ci failed${install.error ? `: ${install.error.message}` : ` (exit code ${install.status})`}. Fix the npm error above, then run the build again.`;
  }

  const verify = commandRunner('npm', ['ls', '--depth=0']);
  if (verify.status !== 0) {
    const output = commandOutput(verify);
    return `npm ci completed, but package.json dependencies are still missing or invalid.${output ? `\n${output}` : ''}`;
  }

  print('Dependencies are installed and verified.');
  return null;
}

function checkEasNpmLock(commandRunner = run) {
  const result = commandRunner('npx', ['--yes', 'npm@10.8.2', 'ci', '--dry-run', '--include=dev', '--no-audit', '--no-fund']);
  if (result.status === 0) return null;
  const output = commandOutput(result);
  return `package-lock.json is not compatible with npm 10.8.2, which EAS uses to install dependencies.${output ? `\n${output}` : ''}\nRegenerate the lockfile with "npx --yes npm@10.8.2 install --package-lock-only --include=dev", then retry.`;
}

/** `eas` when installed, else `npx eas-cli`. */
function easCommand() {
  if (run('eas', ['--version']).status === 0) return { cmd: 'eas', pre: [] };
  return { cmd: 'npx', pre: ['--yes', 'eas-cli'] };
}

const say = (m = '') => console.log(m);
const heading = (m) => say(`\n== ${m}`);

async function promptForSubmission(input = process.stdin, output = process.stdout) {
  const prompt = readline.createInterface({ input, output });
  try {
    const answer = await prompt.question('Submit this iOS production build to App Store Connect now? [y/N] ');
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

async function maybeSubmitIosBuild(opts, eas, dependencies = {}) {
  if (opts.platform !== 'ios' || opts.profile !== 'production' || opts.simulator) return 0;

  const prompt = dependencies.prompt || promptForSubmission;
  const commandRunner = dependencies.commandRunner || run;
  const print = dependencies.print || say;
  const isInteractive = dependencies.isInteractive || (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
  const submitArgs = [...eas.pre, 'submit', '--platform', 'ios', '--latest', '--profile', 'production'];
  const submitCommand = [eas.cmd, ...submitArgs].join(' ');

  if (!isInteractive()) {
    print('No interactive terminal; skipping App Store Connect submission.');
    print(`Submit manually with: ${submitCommand}`);
    return 0;
  }

  if (!(await prompt())) {
    print(`Submission skipped. You can submit later with: ${submitCommand}`);
    return 0;
  }

  print('\n== Submitting to App Store Connect');
  const result = commandRunner(eas.cmd, submitArgs, { stdio: 'inherit' });
  if (result.status === 0) {
    print('Build submitted to App Store Connect.');
    return 0;
  }

  print(`Error: App Store Connect submission failed${result.error ? `: ${result.error.message}` : ` (exit code ${result.status})`}.`);
  print(`Retry manually with: ${submitCommand}`);
  return result.status || 1;
}

function checkConfigLoads(opts) {
  // Loads app.config.ts the way Expo does. EXPO_PUBLIC_API_BASE_URL is an EAS variable and is not expected here.
  const r = run('npx', ['expo', 'config', '--type', 'public', '--json'], { env: { ...process.env, EAS_BUILD: 'false' } });
  if (r.status === 0) return null;
  const output = commandOutput(r);
  return `app.config.ts could not be evaluated${r.error ? `: ${r.error.message}` : ''}.${output ? `\n${output}` : ''}`;
}

function checkExpoDependencies() {
  const r = run('npx', ['expo', 'install', '--check']);
  if (r.status === 0) return null;
  const output = commandOutput(r);
  return `Expo SDK dependency compatibility check failed${r.error ? `: ${r.error.message}` : ''}.${output ? `\n${output}` : ''}\nRun "npx expo install --fix", review the package.json/package-lock.json changes, then retry the build.`;
}

function checkExpoLogin(eas) {
  const who = run(eas.cmd, [...eas.pre, 'whoami']);
  if (who.status === 0) {
    say(`Logged in to Expo as ${String(who.stdout).trim().split('\n').pop()}.`);
    return true;
  }
  say('You are not logged in to Expo. Starting "eas login" ...');
  const login = run(eas.cmd, [...eas.pre, 'login'], { stdio: 'inherit' });
  return login.status === 0;
}

/** Best effort: reads the names of the variables of the EAS environment. Returns null when it cannot be read (nothing is then reported). */
function readEnvironmentNames(eas, environment) {
  const r = run(eas.cmd, [...eas.pre, 'env:list', environment, '--format', 'short', '--non-interactive']);
  if (r.status !== 0) return null;
  return String(r.stdout);
}

async function explainFailure(eas, opts, startedAt) {
  const r = run(eas.cmd, [...eas.pre, 'build:list', '--platform', opts.platform, '--limit', '1', '--json', '--non-interactive']);
  if (r.status !== 0) return;
  let build;
  try {
    const list = JSON.parse(r.stdout);
    build = Array.isArray(list) ? list[0] : null;
  } catch {
    return;
  }
  if (!build || !/error/i.test(String(build.status)) || Date.parse(build.createdAt) < startedAt - 120000) return;

  let text = `${build.error ? `${build.error.errorCode || ''} ${build.error.message || ''}` : ''}\n`;
  for (const url of build.logFiles || []) {
    try {
      const res = await fetch(url);
      if (res.ok) text += `${await res.text()}\n`;
    } catch {
      /* the log is only an extra: the summary below still helps */
    }
  }
  const dir = path.join(ROOT, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `eas-build-${opts.platform}-${easProfile(opts)}-${Date.now()}.log`);
  fs.writeFileSync(file, text);

  heading('What went wrong');
  if (build.error && build.error.message) say(`EAS says: ${String(build.error.message).trim()}`);
  const hints = diagnose(text, opts);
  if (hints.length) hints.forEach((h) => say(`- ${h}`));
  else say('No known cause matched. Open the build page and read the first red error line:');
  if (build.id) say(`Build page: https://expo.dev/accounts/${build.project && build.project.ownerAccount ? build.project.ownerAccount.name : '_'}/projects/${build.project ? build.project.slug : '_'}/builds/${build.id}`);
  say(`Full log saved to ${file}`);
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help || opts.errors.length) {
    if (opts.errors.length) opts.errors.forEach((e) => say(`Error: ${e}`));
    say(USAGE);
    return opts.help && !opts.errors.length ? 0 : 2;
  }

  const profile = easProfile(opts);
  const environment = easEnvironment(opts);
  heading(`Build ${opts.platform} / ${profile}`);
  const pre = preflight(opts);
  pre.notes.forEach((n) => say(`Note: ${n}`));
  pre.warnings.forEach((w) => say(`Warning: ${w}`));
  if (pre.errors.length) {
    pre.errors.forEach((e) => say(`Error: ${e}`));
    return 1;
  }

  const args = ['build', '--platform', opts.platform, '--profile', profile];
  if (opts.clearCache) args.push('--clear-cache');

  if (opts.dryRun) {
    heading('Dry run (nothing was started)');
    say(`Would run: eas ${args.join(' ')}`);
    say(`EAS environment used by this profile: ${environment}`);
    return 0;
  }

  if (!nodeVersionIsSupported(process.versions.node)) {
    say(`Error: Node.js 20 or newer is required; found ${process.versions.node}.`);
    return 1;
  }

  heading('Checking npm dependencies');
  const dependencyError = ensureDependenciesInstalled();
  if (dependencyError) {
    say(`Error: ${dependencyError}`);
    return 1;
  }

  heading('Checking lockfile against EAS npm');
  const lockError = checkEasNpmLock();
  if (lockError) {
    say(`Error: ${lockError}`);
    return 1;
  }
  say('package-lock.json is compatible with the EAS npm installer.');

  heading('Checking app.config.ts');
  const configError = checkConfigLoads(opts);
  if (configError) {
    say(`Error: ${configError}`);
    return 1;
  }
  say('app.config.ts loads.');

  heading('Checking Expo SDK dependency compatibility');
  const expoDependencyError = checkExpoDependencies();
  if (expoDependencyError) {
    say(`Error: ${expoDependencyError}`);
    return 1;
  }
  say('Expo SDK dependencies are compatible.');

  const eas = easCommand();
  heading('Checking your Expo login');
  if (!checkExpoLogin(eas)) {
    say('Error: could not log in to Expo.');
    return 1;
  }

  heading(`Checking the EAS environment "${environment}"`);
  const names = readEnvironmentNames(eas, environment);
  if (names === null) {
    say('(could not read the variables of this environment; skipping the check)');
  } else if (!names.includes('EXPO_PUBLIC_API_BASE_URL')) {
    say(`Error: the EAS environment "${environment}" has no EXPO_PUBLIC_API_BASE_URL, so the app would have no backend address.`);
    say(`  eas env:create --name EXPO_PUBLIC_API_BASE_URL --value https://your-backend-address --environment ${environment} --visibility plaintext`);
    return 1;
  } else {
    say('EXPO_PUBLIC_API_BASE_URL is set.');
    if (opts.platform === 'ios' && !fs.existsSync(path.join(ROOT, 'GoogleService-Info.plist')) && !names.includes('GOOGLE_SERVICE_INFO_PLIST')) {
      say(`Warning: no GOOGLE_SERVICE_INFO_PLIST variable in "${environment}": this iPhone build will have no push notifications.`);
    }
  }

  heading(`Starting: eas ${args.join(' ')}`);
  const startedAt = Date.now();
  const build = run(eas.cmd, [...eas.pre, ...args], { stdio: 'inherit' });
  if (build.status === 0) {
    heading('Build finished');
    return maybeSubmitIosBuild(opts, eas);
  }
  await explainFailure(eas, opts, startedAt);
  say('\nIf it still fails, send the "What went wrong" lines (or the first red error of the build page).');
  return build.status || 1;
}

module.exports = {
  parseArgs,
  easProfile,
  easEnvironment,
  preflight,
  diagnose,
  nodeVersionIsSupported,
  ensureDependenciesInstalled,
  checkEasNpmLock,
  maybeSubmitIosBuild,
  USAGE,
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(e);
    process.exit(1);
  });
}
