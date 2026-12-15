import Foundation

/// Bank messages that a Shortcut handed over while the app was closed, waiting for the app to take them.
/// The app reads them when it opens (see MadarCapturePlugin) and puts them in Review; nothing here is
/// recorded as a payment. A message is kept only until the app takes it, and only the person it was left for
/// (the one who was signed in to the app last) can receive it: on a phone used by two accounts, a message
/// left for one is thrown away rather than handed to the other.
enum PendingCaptureStore {
    private static let key = "madarflow.pending-captures.v1"
    private static let ownerKey = "madarflow.pending-captures.owner.v1"
    private static let maxItems = 20
    private static let maxText = 2000
    private static let maxSender = 40
    private static let lock = NSLock()

    /// Tells the store who the app is signed in as. It is kept when that person signs out, so a message that
    /// arrives while the session has lapsed still belongs to them.
    static func setOwner(_ userId: String) {
        let id = userId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty else { return }
        UserDefaults.standard.set(id, forKey: ownerKey)
    }

    /// Adds a message (and who it is from, if the Shortcut knows). Empty, over-long or repeated text is ignored.
    static func add(text: String, sender: String?) {
        let clean = tidy(text)
        guard !clean.isEmpty, clean.count <= maxText else { return }
        let from = String(tidy(sender ?? "").prefix(maxSender))
        lock.lock()
        defer { lock.unlock() }
        var items = load()
        if items.contains(where: { $0["text"] == clean }) { return }
        // nobody has ever signed in on this phone: there is no one to give it to
        guard let owner = UserDefaults.standard.string(forKey: ownerKey), !owner.isEmpty else { return }
        var item = ["text": clean, "at": ISO8601DateFormatter().string(from: Date()), "owner": owner]
        if !from.isEmpty { item["sender"] = from }
        items.append(item)
        if items.count > maxItems { items.removeFirst(items.count - maxItems) }
        save(items)
    }

    /// What is waiting for this person, oldest first. Everything is gone from the store once this returns:
    /// what was left for someone else is thrown away, not kept for them.
    static func drain(for userId: String) -> [[String: String]] {
        lock.lock()
        defer { lock.unlock() }
        let items = load()
        UserDefaults.standard.removeObject(forKey: key)
        let id = userId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty else { return [] }
        return items.filter { $0["owner"] == id }.map { item in
            var mine = item
            mine.removeValue(forKey: "owner")
            return mine
        }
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
