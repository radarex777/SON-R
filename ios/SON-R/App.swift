import UIKit
import WebKit
import ARKit
import AVFoundation

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = SonRController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

final class SonRController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var server: LocalServer?
    private var webView: WKWebView!
    private var openingLidar = false
    private let accent = UIColor(red: 0.38, green: 0.89, blue: 0.81, alpha: 1)

    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor = UIColor(red: 0.063, green: 0.094, blue: 0.125, alpha: 1)
        let bridge = WKUserContentController()
        bridge.add(self, name: "sonrLidar")
        let lidar = LidarController.supported ? "true" : "false"
        bridge.addUserScript(WKUserScript(source: "window.sonrNative=Object.freeze({lidar:\(lidar)});", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController = bridge
        config.allowsInlineMediaPlayback = true
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
        guard let root = Bundle.main.resourceURL?.appendingPathComponent("Web"),
              FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
            showError("No se encontraron los recursos de SON-R. Vuelve a compilar el proyecto."); return
        }
        let server = LocalServer(root: root)
        self.server = server
        do {
            try server.start { [weak self] result in
                switch result {
                case .success: self?.webView.load(URLRequest(url: LocalServer.origin))
                case .failure(let error): self?.showError("No se pudo iniciar SON-R localmente: \(error.localizedDescription)")
                }
            }
        } catch { showError(error.localizedDescription) }
    }

    private func showError(_ message: String) {
        let label = UILabel()
        label.text = message
        label.numberOfLines = 0
        label.textAlignment = .center
        label.textColor = .white
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            label.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24)
        ])
    }

    private func local(_ url: URL?) -> Bool {
        url?.scheme == "http" && url?.host == "127.0.0.1" && url?.port == Int(LocalServer.port)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload && (local(navigationAction.request.url) || navigationAction.request.url?.scheme == "blob") {
            decisionHandler(.download)
        } else {
            decisionHandler(local(navigationAction.request.url) || navigationAction.request.url?.absoluteString == "about:blank" ? .allow : .cancel)
        }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        // The audio and drum tools keep their existing microphone request/permission flow.
        let allowed = frame.isMainFrame && local(frame.request.url) && type == .microphone
        decisionHandler(allowed ? .prompt : .deny)
    }

    private func status(_ message: String) {
        guard let data = try? JSONEncoder().encode(message), let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.sonrNativeLidarStatus?.(\(json))", completionHandler: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "sonrLidar", message.frameInfo.isMainFrame, local(message.frameInfo.request.url),
              webView.url?.path == "/audio.html", message.body as? String == "measure", !openingLidar else { return }
        guard LidarController.supported else { status("Este equipo no dispone de LiDAR de escena."); return }
        openingLidar = true
        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
            DispatchQueue.main.async {
                guard let self = self else { return }
                guard granted else {
                    self.openingLidar = false
                    self.status("Permite la cámara en Ajustes → SON-R para utilizar LiDAR."); return
                }
                guard self.webView.url?.path == "/audio.html", self.presentedViewController == nil else {
                    self.openingLidar = false; self.status("Medición cancelada."); return
                }
                let lidar = LidarController()
                lidar.modalPresentationStyle = .fullScreen
                lidar.onFinish = { [weak self] pair in
                    guard let self = self else { return }
                    self.dismiss(animated: true) {
                        self.openingLidar = false
                        if let pair = pair {
                            let main = pair.0, fill = pair.1
                            self.webView.evaluateJavaScript("window.sonrNativeLidarResult?.({main:\(main),fill:\(fill)})", completionHandler: nil)
                        } else { self.status("Medición cancelada. Se conservaron los valores anteriores.") }
                    }
                }
                self.present(lidar, animated: true)
            }
        }
    }

    // Preserve the existing browser dialogs used by the drum tuner.
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: "SON-R", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: "SON-R", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: prompt, message: nil, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "Guardar", style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text) })
        present(alert, animated: true)
    }

    private var downloadURLs: [ObjectIdentifier: URL] = [:]
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let url = directory.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
            downloadURLs[ObjectIdentifier(download)] = url
            completionHandler(url)
        } catch { completionHandler(nil) }
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloadURLs.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        share.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        present(share, animated: true)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let url = downloadURLs.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let alert = UIAlertController(title: "No se pudo exportar", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Aceptar", style: .default)); present(alert, animated: true)
    }
}
