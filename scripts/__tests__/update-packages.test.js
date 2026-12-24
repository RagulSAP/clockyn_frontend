const { parseArgs, nodeVersionIsSupported, lockProblem, expoFixNeeded, sdkMismatch, sdkProblem, newestExpo, withExpoRange, fixCrossesSdk, EAS_NPM } = require('../update-packages');

describe('update-packages', () => {
  it('uses the npm that EAS installs with', () => {
    expect(EAS_NPM).toBe('npm@10.8.2');
  });

  describe('parseArgs', () => {
    it('has no options by default', () => {
      expect(parseArgs([])).toEqual({ reset: false, help: false, errors: [] });
    });
    it('reads --reset in any letter case, with or without dashes', () => {
      expect(parseArgs(['--RESET']).reset).toBe(true);
      expect(parseArgs(['reset']).reset).toBe(true);
    });
    it('reads the help flags', () => {
      for (const a of ['-h', '--help', '/?', 'help']) expect(parseArgs([a]).help).toBe(true);
    });
    it('reports an unknown argument and ignores blanks', () => {
      expect(parseArgs(['--fast', ' ']).errors).toEqual(['Unknown argument "--fast".']);
    });
  });

  describe('nodeVersionIsSupported', () => {
    it('needs Node 20 or newer', () => {
      expect(nodeVersionIsSupported('20.20.2')).toBe(true);
      expect(nodeVersionIsSupported('26.15.1')).toBe(true);
      expect(nodeVersionIsSupported('18.19.0')).toBe(false);
      expect(nodeVersionIsSupported('x')).toBe(false);
    });
  });

  describe('lockProblem', () => {
    it('is null when npm ci --dry-run succeeds', () => {
      expect(lockProblem({ status: 0, stdout: 'added 1827 packages', stderr: '' })).toBeNull();
    });
    it('keeps the useful lines of the real "Missing from lock file" failure and drops the usage text', () => {
      const stderr = [
        'npm error code EUSAGE', 'npm error',
        'npm error `npm ci` can only install packages when your package.json and package-lock.json or npm-shrinkwrap.json are in sync. Please update your lock file with `npm install` before continuing.',
        'npm error', 'npm error Missing: typescript@5.9.3 from lock file', 'npm error', 'npm error Clean install a project', 'npm error',
        'npm error Usage:', 'npm error npm ci', 'npm error Options:', 'npm error [--install-strategy <hoisted|nested|shallow|linked>]',
      ].join('\n');
      const text = lockProblem({ status: 1, stdout: '', stderr });
      expect(text).toContain('Missing: typescript@5.9.3 from lock file');
      expect(text).toContain('code EUSAGE');
      expect(text).not.toContain('--install-strategy');
      expect(text).not.toMatch(/^npm error/m);
    });
    it('falls back to the first lines when nothing matches, and to a message when there is no output', () => {
      expect(lockProblem({ status: 1, stdout: 'something odd happened', stderr: '' })).toBe('something odd happened');
      expect(lockProblem({ status: 1 })).toMatch(/failed without a message/);
      expect(lockProblem(undefined)).toMatch(/failed without a message/);
    });
  });

  describe('expoFixNeeded', () => {
    it('is true only when the check failed', () => {
      expect(expoFixNeeded({ status: 1 })).toBe(true);
      expect(expoFixNeeded({ status: 0 })).toBe(false);
      expect(expoFixNeeded(undefined)).toBe(false);
    });
  });

  describe('sdkMismatch', () => {
    const sdk58 = { 'expo-audio': '~58.0.12', 'expo-blur': '~58.0.7', 'expo-camera': '~58.0.15', '@expo/metro-runtime': '~58.0.14' };
    it('is null when expo and the other Expo packages are the same SDK', () => {
      expect(sdkMismatch({ dependencies: { expo: '^58.1.4', ...sdk58 } })).toBeNull();
    });
    it('catches the real mistake: expo ^52 next to SDK 58 packages', () => {
      const text = sdkMismatch({ dependencies: { expo: '^52.0.49', ...sdk58 } });
      expect(text).toContain('SDK 52');
      expect(text).toContain('SDK 58');
      expect(text).toContain('expo-audio');
    });
    it('does not guess when it has too little to compare, or no expo', () => {
      expect(sdkMismatch({ dependencies: { expo: '^52.0.49', 'expo-audio': '~58.0.12' } })).toBeNull();
      expect(sdkMismatch({ dependencies: sdk58 })).toBeNull();
      expect(sdkMismatch(undefined)).toBeNull();
    });
    it('ignores packages that are not on the SDK numbering', () => {
      expect(sdkMismatch({ dependencies: { expo: '^58.1.4', ...sdk58, 'expo-modules-core': '^3.0.0', 'expo-foo': '^1.0.0' } })).toBeNull();
    });
  });

  describe('fixCrossesSdk', () => {
    it('is true when the check wants expo itself on another major', () => {
      expect(fixCrossesSdk('The following packages should be updated:\n  expo@58.1.3 - expected version: ~52.0.49\n')).toBe(true);
    });
    it('is false for a patch update inside the same SDK', () => {
      expect(fixCrossesSdk('  expo@58.1.3 - expected version: ~58.1.5\n  expo-blur@58.0.6 - expected version: ~58.0.7')).toBe(false);
      expect(fixCrossesSdk('')).toBe(false);
    });
  });

  describe('newestExpo', () => {
    it('picks the highest version of the wanted SDK from a list', () => {
      expect(newestExpo('["58.0.3","58.1.10","58.1.9","59.0.0"]', 58)).toBe('58.1.10');
    });
    it('accepts a single version, and ignores other SDKs and pre-releases', () => {
      expect(newestExpo('"58.1.5"', 58)).toBe('58.1.5');
      expect(newestExpo('["58.1.5-canary.1","57.0.1"]', 58)).toBeNull();
    });
    it('is null for nothing usable', () => {
      expect(newestExpo('', 58)).toBeNull();
      expect(newestExpo('not json', 58)).toBeNull();
    });
  });

  describe('withExpoRange', () => {
    const raw = '{\n  "dependencies": {\n    "expo": "^52.0.49",\n    "expo-audio": "~58.0.12"\n  }\n}\n';
    it('changes only the expo line and keeps the rest of the file', () => {
      expect(withExpoRange(raw, '^58.1.5')).toBe(raw.replace('^52.0.49', '^58.1.5'));
    });
    it('does not guess when the line is missing or appears twice', () => {
      expect(withExpoRange('{"name":"x"}', '^58.1.5')).toBeNull();
      expect(withExpoRange('{"expo":"^1.0.0","a":{"expo":"^2.0.0"}}', '^58.1.5')).toBeNull();
    });
  });

  describe('sdkProblem', () => {
    it('gives the SDK to move expo to', () => {
      const pkg = { dependencies: { expo: '^52.0.49', 'expo-audio': '~58.0.12', 'expo-blur': '~58.0.7', 'expo-camera': '~58.0.15' } };
      expect(sdkProblem(pkg)).toMatchObject({ expoMajor: 52, sdk: 58, current: '^52.0.49' });
    });
  });
});
