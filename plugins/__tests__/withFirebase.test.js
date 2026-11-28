const withFirebase = require('../withFirebase');

describe('withFirebase iOS Podfile configuration', () => {
  it('disables SPM and enables modular headers for GoogleUtilities without Firebase files', async () => {
    const config = withFirebase({
      name: 'Clockyn',
      slug: 'clockyn',
      mods: {},
      _internal: { projectRoot: process.cwd() },
    }, { android: false, ios: false });
    const podfileMod = config.mods.ios.podfile;
    const podfile = [
      'prepare_react_native_project!',
      '',
      "target 'Clockyn' do",
      '  use_expo_modules!',
      'end',
    ].join('\n');

    const result = await podfileMod({
      modRequest: { nextMod: (next) => next },
      modResults: { contents: podfile },
    });

    expect(result.modResults.contents).toContain('$RNFirebaseDisableSPM = true');
    expect(result.modResults.contents).toContain(
      "target 'Clockyn' do\n  pod 'GoogleUtilities', :modular_headers => true",
    );
  });
});
