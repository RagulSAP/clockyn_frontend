/**
 * iPhone Notification Service Extension (generated into the Xcode project by `@bacons/apple-targets`).
 *
 * Why: iOS never downloads a notification's picture by itself. A push that carries `mutable-content` and
 * `fcm_options.image` (see clockyn_backend `services/push_service.py`) is handed to this extension, which downloads the
 * picture and attaches it, so a long-press shows the preview (a support-chat photo, a chat photo). Android needs nothing.
 *
 * The extension is its own app id, `<main bundle id>.notification-service`: EAS registers it in the Apple account and
 * creates its provisioning profile on the first iOS build (interactive, it asks for the Apple login).
 *
 * @type {import('@bacons/apple-targets/app.plugin').Config}
 */
module.exports = {
  type: 'notification-service',
  name: 'NotificationService',
  displayName: 'Clockyn Notification Service',
  bundleIdentifier: '.notification-service',
  deploymentTarget: '15.1',
  frameworks: ['UserNotifications'],
};
