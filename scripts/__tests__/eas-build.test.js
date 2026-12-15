const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  parseArgs,
  easProfile,
  preflight,
  diagnose,
  nodeVersionIsSupported,
  ensureDependenciesInstalled,
  checkEasNpmLock,
  maybeSubmitIosBuild,
} = require('../eas-build');

describe('parseArgs', () => {
  it('takes the platform and the type in any order and any case', () => {
    expect(parseArgs(['iOS', 'Production'])).toMatchObject({ platform: 'ios', profile: 'production', errors: [] });
    expect(parseArgs(['preview', 'android'])).toMatchObject({ platform: 'android', profile: 'preview', errors: [] });
  });
  it('accepts the short names dev and prod', () => {
    expect(parseArgs(['android', 'dev'])).toMatchObject({ profile: 'development', errors: [] });
    expect(parseArgs(['ios', 'prod'])).toMatchObject({ profile: 'production', errors: [] });
  });
  it('reads the flags', () => {
    expect(parseArgs(['ios', 'development', '--simulator', '--clear-cache', '--dry-run'])).toMatchObject({ simulator: true, clearCache: true, dryRun: true, errors: [] });
  });
  it('reports a missing platform or type and unknown words', () => {
    expect(parseArgs(['ios']).errors).toEqual(['Missing the type: development, preview or production.']);
    expect(parseArgs(['production']).errors).toEqual(['Missing the platform: android or ios.']);
    expect(parseArgs(['ios', 'production', 'banana']).errors).toEqual(['Unknown argument "banana".']);
    expect(parseArgs([]).errors).toHaveLength(2);
  });
  it('refuses two platforms or two types', () => {
    expect(parseArgs(['ios', 'android', 'preview']).errors).toContain('Give only one platform (android or ios).');
    expect(parseArgs(['ios', 'preview', 'production']).errors).toContain('Give only one type (development, preview or production).');
  });
  it('allows --simulator only for ios development', () => {
    expect(parseArgs(['ios', 'preview', '--simulator']).errors).toEqual(['--simulator only works with: ios development.']);
    expect(parseArgs(['android', 'development', '--simulator']).errors).toHaveLength(1);
  });
  it('help needs nothing else', () => {
    expect(parseArgs(['--help'])).toMatchObject({ help: true, errors: [] });
  });
});

describe('easProfile', () => {
  it('maps to the eas.json profile', () => {
    expect(easProfile({ platform: 'ios', profile: 'production', simulator: false })).toBe('production');
    expect(easProfile({ platform: 'ios', profile: 'development', simulator: true })).toBe('development-simulator');
  });
});

describe('nodeVersionIsSupported', () => {
  it('requires Node.js 20 or newer', () => {
    expect(nodeVersionIsSupported('20.0.0')).toBe(true);
    expect(nodeVersionIsSupported('22.1.0')).toBe(true);
    expect(nodeVersionIsSupported('18.20.0')).toBe(false);
    expect(nodeVersionIsSupported('unknown')).toBe(false);
  });
});

describe('ensureDependenciesInstalled', () => {
  it('runs npm ci and verifies packages when npm ls finds missing dependencies', () => {
    const results = [{ status: 0 }, { status: 1 }, { status: 0 }, { status: 0 }];
    const calls = [];
    const commandRunner = (command, args, options) => {
      calls.push({ command, args, options });
      return results.shift();
    };

    expect(ensureDependenciesInstalled(commandRunner, () => {})).toBeNull();
    expect(calls.map(({ command, args }) => [command, ...args])).toEqual([
      ['npm', '--version'],
      ['npm', 'ls', '--depth=0'],
      ['npm', 'ci'],
      ['npm', 'ls', '--depth=0'],
    ]);
  });
});

describe('checkEasNpmLock', () => {
  it('checks clean-install compatibility with the npm version used by EAS', () => {
    const commandRunner = jest.fn(() => ({ status: 0 }));

    expect(checkEasNpmLock(commandRunner)).toBeNull();
    expect(commandRunner).toHaveBeenCalledWith('npx', [
      '--yes',
      'npm@10.8.2',
      'ci',
      '--dry-run',
      '--include=dev',
      '--no-audit',
      '--no-fund',
    ]);
  });
});

describe('maybeSubmitIosBuild', () => {
  const iosProduction = { platform: 'ios', profile: 'production', simulator: false };
  const eas = { cmd: 'npx', pre: ['--yes', 'eas-cli'] };

  it('does not offer submission for Android builds', async () => {
    const prompt = jest.fn();
    const commandRunner = jest.fn();

    await expect(maybeSubmitIosBuild(
      { ...iosProduction, platform: 'android' },
      eas,
      { prompt, commandRunner, isInteractive: () => true, print: () => {} },
    )).resolves.toBe(0);
    expect(prompt).not.toHaveBeenCalled();
    expect(commandRunner).not.toHaveBeenCalled();
  });

  it('leaves submission manual when the user declines', async () => {
    const commandRunner = jest.fn();
    const messages = [];

    await expect(maybeSubmitIosBuild(iosProduction, eas, {
      prompt: async () => false,
      commandRunner,
      isInteractive: () => true,
      print: (message) => messages.push(message),
    })).resolves.toBe(0);
    expect(commandRunner).not.toHaveBeenCalled();
    expect(messages.join('\n')).toContain('npx --yes eas-cli submit --platform ios --latest --profile production');
  });

  it('submits only after the user confirms', async () => {
    const commandRunner = jest.fn(() => ({ status: 0 }));

    await expect(maybeSubmitIosBuild(iosProduction, eas, {
      prompt: async () => true,
      commandRunner,
      isInteractive: () => true,
      print: () => {},
    })).resolves.toBe(0);
    expect(commandRunner).toHaveBeenCalledWith(
      'npx',
      ['--yes', 'eas-cli', 'submit', '--platform', 'ios', '--latest', '--profile', 'production'],
      { stdio: 'inherit' },
    );
  });

  it('does not block or submit without an interactive terminal', async () => {
    const prompt = jest.fn();
    const commandRunner = jest.fn();
    const messages = [];

    await expect(maybeSubmitIosBuild(iosProduction, eas, {
      prompt,
      commandRunner,
      isInteractive: () => false,
      print: (message) => messages.push(message),
    })).resolves.toBe(0);
    expect(prompt).not.toHaveBeenCalled();
    expect(commandRunner).not.toHaveBeenCalled();
    expect(messages.join('\n')).toContain('No interactive terminal');
  });
});

describe('preflight', () => {
  const make = (files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eas-build-'));
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    return dir;
  };
  const EAS = JSON.stringify({ build: { development: {}, 'development-simulator': {}, preview: {}, production: {} } });
  const good = { 'eas.json': EAS, 'app.config.ts': '', 'package.json': '{}', 'package-lock.json': '{}', 'google-services.json': '{}' };

  it('passes a complete project', () => {
    const r = preflight({ platform: 'android', profile: 'preview', simulator: false }, make(good));
    expect(r).toEqual({ errors: [], warnings: [], notes: [] });
  });
  it('flags a missing profile, lock file and config', () => {
    const r = preflight({ platform: 'android', profile: 'preview', simulator: false }, make({ 'eas.json': JSON.stringify({ build: {} }) }));
    expect(r.errors).toEqual(expect.arrayContaining([
      'eas.json has no build profile "preview".',
      'app.config.ts is missing: run this from the Clockyn frontend project.',
      'package.json is missing: run this from the Clockyn frontend project.',
      expect.stringContaining('package-lock.json is missing'),
    ]));
  });
  it('reports invalid eas.json', () => {
    expect(preflight({ platform: 'ios', profile: 'preview', simulator: false }, make({ 'eas.json': '{' })).errors[0]).toMatch(/eas\.json is missing or not valid JSON/);
  });
  it('warns, but does not fail, when the iOS Firebase file is missing, and explains the Apple steps', () => {
    const r = preflight({ platform: 'ios', profile: 'preview', simulator: false }, make(good));
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/GoogleService-Info\.plist/);
    expect(r.notes[0]).toMatch(/eas device:create/);
  });
  it('has a different note for production and for the simulator', () => {
    expect(preflight({ platform: 'ios', profile: 'production', simulator: false }, make({ ...good, 'GoogleService-Info.plist': '' })).notes[0]).toMatch(/Apple Developer account/);
    expect(preflight({ platform: 'ios', profile: 'development', simulator: true }, make(good)).notes[0]).toMatch(/Simulator build/);
  });
  it('warns when the Android Firebase file is missing', () => {
    const { 'google-services.json': _drop, ...rest } = good;
    expect(preflight({ platform: 'android', profile: 'production', simulator: false }, make(rest)).warnings[0]).toMatch(/google-services\.json/);
  });
});

describe('diagnose', () => {
  it('names the missing backend address and the command to add it', () => {
    const h = diagnose('Error: EXPO_PUBLIC_API_BASE_URL is not set for this EAS environment.', { profile: 'preview' });
    expect(h).toHaveLength(1);
    expect(h[0]).toContain('--environment preview');
  });
  it.each([
    ['Authentication with Apple Developer Portal failed', /Apple sign-in/],
    ['Distribution Certificate is not available', /signing certificate/],
    ['You have no devices registered', /eas device:create/],
    ['Bundle identifier com.x is not available', /bundle identifier/i],
    ['Missing GoogleService-Info.plist', /GOOGLE_SERVICE_INFO_PLIST/],
    ['npm ERR! code ERESOLVE', /npm@10\.8\.2/],
    ['pod install failed', /CocoaPods/],
    ['** BUILD FAILED **', /Xcode could not compile/],
    ['Execution failed for task :app:x', /Gradle/],
  ])('recognises: %s', (log, expected) => {
    expect(diagnose(log, { profile: 'production' }).join('\n')).toMatch(expected);
  });
  it('does not infer iOS Firebase or Gradle failures from Android environment values', () => {
    const hints = diagnose(
      'GOOGLE_SERVICE_INFO_PLIST=./GoogleService-Info.plist\nEAS_GRADLE_CACHE=0\nnpm error code EUSAGE\nMissing: typescript@5.9.3 from lock file',
      { profile: 'production' },
    );
    expect(hints).toHaveLength(1);
    expect(hints[0]).toMatch(/npm@10\.8\.2/);
  });
  it('says nothing for text it does not know', () => {
    expect(diagnose('all good', {})).toEqual([]);
    expect(diagnose(undefined, {})).toEqual([]);
  });
});
