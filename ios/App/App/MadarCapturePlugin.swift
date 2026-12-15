import Capacitor

/// Hands the app the bank messages a Shortcut left while the app was closed. The app calls `drain` when it
/// starts and each time it comes back to the front.
@objc(MadarCapturePlugin)
public class MadarCapturePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MadarCapturePlugin"
    public let jsName = "MadarCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise)
    ]

    @objc func drain(_ call: CAPPluginCall) {
        call.resolve(["items": PendingCaptureStore.drain()])
    }
}
