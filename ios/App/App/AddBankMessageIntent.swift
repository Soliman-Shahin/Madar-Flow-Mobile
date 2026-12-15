import AppIntents

/// The "Add a bank message" action in the Shortcuts app. It runs without opening Madar Flow (so an automation
/// on a Message from the bank does not bring the app to the front), keeps the message, and the app puts it in
/// Review the next time it opens. It never records a payment.
@available(iOS 16.0, *)
struct AddBankMessageIntent: AppIntent {
    static let title: LocalizedStringResource = "Add a bank message"
    static let description = IntentDescription("Puts a bank message in Madar Flow's Review. Nothing is recorded until you accept it there.")
    static let openAppWhenRun: Bool = false

    @Parameter(title: "Message")
    var message: String

    @Parameter(title: "Sender")
    var sender: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$message) to Madar Flow's Review")
    }

    func perform() async throws -> some IntentResult {
        PendingCaptureStore.add(text: message, sender: sender)
        return .result()
    }
}
