import Capacitor

/// The app's one screen: Capacitor's bridge, with the plugin that is written inside this app registered.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(MadarCapturePlugin())
    }
}
