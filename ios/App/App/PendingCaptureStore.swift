import Foundation

/// Bank messages that a Shortcut handed over while the app was closed, waiting for the app to take them.
/// The app reads them when it opens (see MadarCapturePlugin) and puts them in Review; nothing here is
/// recorded as a payment. A message is kept only until the app takes it.
enum PendingCaptureStore {
    private static let key = "madarflow.pending-captures.v1"
    private static let maxItems = 20
    private static let maxText = 2000
    private static let maxSender = 40
    private static let lock = NSLock()

    /// Adds a message (and who it is from, if the Shortcut knows). Empty, over-long or repeated text is ignored.
    static func add(text: String, sender: String?) {
        let clean = tidy(text)
        guard !clean.isEmpty, clean.count <= maxText else { return }
        let from = String(tidy(sender ?? "").prefix(maxSender))
        lock.lock()
        defer { lock.unlock() }
        var items = load()
        if items.contains(where: { $0["text"] == clean }) { return }
        var item = ["text": clean, "at": ISO8601DateFormatter().string(from: Date())]
        if !from.isEmpty { item["sender"] = from }
        items.append(item)
        if items.count > maxItems { items.removeFirst(items.count - maxItems) }
        save(items)
    }

    /// Everything waiting, oldest first. It is gone from the store once returned.
    static func drain() -> [[String: String]] {
        lock.lock()
        defer { lock.unlock() }
        let items = load()
        UserDefaults.standard.removeObject(forKey: key)
        return items
    }

    /// Control characters and runs of spaces become one space, as the app does with an address.
    private static func tidy(_ value: String) -> String {
        let spaced = value.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) ? " " : String($0) }.joined()
        return spaced.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    private static func load() -> [[String: String]] {
        guard let raw = UserDefaults.standard.array(forKey: key) as? [[String: String]] else { return [] }
        return raw
    }

    private static func save(_ items: [[String: String]]) {
        UserDefaults.standard.set(items, forKey: key)
    }
}
