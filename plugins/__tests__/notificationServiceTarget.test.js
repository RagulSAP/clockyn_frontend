const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const target = (file) => path.join(root, 'targets', 'notification-service', file);

describe('iPhone notification service extension (picture preview on long-press)', () => {
  it('is an iOS notification-service target with its own app id under the main bundle id', () => {
    const cfg = require(target('expo-target.config.js'));
    expect(cfg.type).toBe('notification-service');
    expect(cfg.name).toBe('NotificationService'); // the Swift class below is the Info.plist principal class
    expect(cfg.bundleIdentifier).toBe('.notification-service'); // appended to the app's bundle id
    expect(cfg.frameworks).toContain('UserNotifications');
    expect(Number(cfg.deploymentTarget)).toBeLessThanOrEqual(15.1); // never above the app's own minimum
  });

  it('is registered through the @bacons/apple-targets plugin', () => {
    const appConfig = fs.readFileSync(path.join(root, 'app.config.ts'), 'utf8');
    expect(appConfig).toContain("'@bacons/apple-targets'");
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@bacons/apple-targets']).toBeTruthy();
  });

  it('the Swift code reads fcm_options.image (https only), attaches it, and always answers the handler once', () => {
    const swift = fs.readFileSync(target('NotificationService.swift'), 'utf8');
    expect(swift).toContain('class NotificationService: UNNotificationServiceExtension');
    expect(swift).toContain('"fcm_options"');
    expect(swift).toContain('scheme?.lowercased() == "https"');
    expect(swift).toContain('UNNotificationAttachment');
    expect(swift).toContain('serviceExtensionTimeWillExpire');
    expect(swift).toContain('if finished { return }'); // the content handler is called exactly once
  });
});
