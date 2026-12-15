import Capacitor

/// Hands the app the bank messages a Shortcut left while the app was closed. The app says who is signed in
/// (`setOwner`), and calls `drain` when it starts and each time it comes back to the front.
@objc(MadarCapturePlugin)
public class MadarCapturePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MadarCapturePlugin"
    public let jsName = "MadarCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setOwner", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise)
    ]

    /// The app tells the phone who is signed in, so a message the action keeps is kept for that person.
    @objc func setOwner(_ call: CAPPluginCall) {
        PendingCaptureStore.setOwner(call.getString("userId") ?? "")
        call.resolve()
    }

    @objc func drain(_ call: CAPPluginCall) {
        call.resolve(["items": PendingCaptureStore.drain(for: call.getString("userId") ?? "")])
    }
}
