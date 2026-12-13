import Foundation
import UserNotifications

/// Downloads the picture a push carries and attaches it to the notification (the long-press / expanded preview).
///
/// The backend sends `aps.mutable-content = 1` and `fcm_options.image = <https url>` for a photo. Anything that goes
/// wrong (no link, not https, download fails or is too slow, the file is not a picture iOS can show) falls back to the
/// plain text notification: the user always gets the notification.
class NotificationService: UNNotificationServiceExtension {
  private let lock = NSLock()
  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var bestAttemptContent: UNMutableNotificationContent?
  private var downloadTask: URLSessionDownloadTask?
  private var finished = false

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    self.contentHandler = contentHandler
    let content = request.content.mutableCopy() as? UNMutableNotificationContent
    self.bestAttemptContent = content

    guard let content = content, let url = NotificationService.imageURL(from: request.content.userInfo) else {
      finish(request.content)
      return
    }

    var urlRequest = URLRequest(url: url)
    urlRequest.timeoutInterval = 20
    downloadTask = URLSession.shared.downloadTask(with: urlRequest) { [weak self] location, response, _ in
      guard let self = self else { return }
      if let attachment = NotificationService.attachment(from: location, response: response) {
        content.attachments = [attachment]
      }
      self.finish(content)
    }
    downloadTask?.resume()
  }

  /// iOS is about to stop the extension: deliver what we have (the text, with or without the picture).
  override func serviceExtensionTimeWillExpire() {
    downloadTask?.cancel()
    finish(bestAttemptContent)
  }

  /// Calls the content handler exactly once (the download callback and the time-out can both arrive).
  private func finish(_ content: UNNotificationContent?) {
    lock.lock()
    defer { lock.unlock() }
    if finished { return }
    finished = true
    if let content = content { contentHandler?(content) }
  }

  /// `fcm_options.image` (set by the backend), or a plain `image` key; https links only.
  private static func imageURL(from userInfo: [AnyHashable: Any]) -> URL? {
    var link: String?
    if let options = userInfo["fcm_options"] as? [String: Any] {
      link = options["image"] as? String
    }
    if link == nil {
      link = userInfo["image"] as? String
    }
    guard let text = link, let url = URL(string: text), url.scheme?.lowercased() == "https" else { return nil }
    return url
  }

  /// Moves the downloaded file next to a proper extension (iOS decides the type from it) and wraps it.
  private static func attachment(from location: URL?, response: URLResponse?) -> UNNotificationAttachment? {
    guard let location = location else { return nil }
    if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) { return nil }

    var ext = "jpg"
    switch response?.mimeType?.lowercased() {
    case "image/png": ext = "png"
    case "image/gif": ext = "gif"
    case "image/jpeg", "image/jpg": ext = "jpg"
    default:
      let fromLink = response?.url?.pathExtension.lowercased() ?? ""
      if ["png", "gif", "jpg", "jpeg"].contains(fromLink) { ext = fromLink }
    }

    let destination = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).\(ext)")
    do {
      try FileManager.default.moveItem(at: location, to: destination)
      return try UNNotificationAttachment(identifier: "image", url: destination, options: nil)
    } catch {
      return nil
    }
  }
}
