import UIKit
import WebKit
import UserNotifications

final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    private let files = WebFiles()
    private var web: WKWebView!
    private var leftAt: Date?
    private let restID = "ironlog-rest"
    private let smoke = ProcessInfo.processInfo.arguments.contains("-smoke")

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    private var backupURL: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("storage-backup.json")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let dark = UIColor(red: 0x12 / 255, green: 0x13 / 255, blue: 0x15 / 255, alpha: 1)
        view.backgroundColor = dark

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(files, forURLScheme: WebFiles.scheme)
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "ironlog")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        addScripts(to: config.userContentController)

        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = dark
        web.scrollView.backgroundColor = dark
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.showsHorizontalScrollIndicator = false
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        view.addSubview(web)

        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(leave), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(comeBack), name: UIApplication.willEnterForegroundNotification, object: nil)

        if smoke { blockNetworkThenLoad() } else { load(); Task { await files.checkForUpdate() } }
    }

    private func load() {
        files.bootStarted()
        web.load(URLRequest(url: WebFiles.start))
    }

    private func addScripts(to c: WKUserContentController) {
        let app = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"
        var js = "window.__IRONLOG_NATIVE__={version:\"\(app) (\(build)), workout logic \(files.manifest.version)\",downloaded:\(files.isDownloaded)};"
        if smoke { js += "window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message||'load failed: '+(e.target&&(e.target.src||e.target.href)))),true);addEventListener('unhandledrejection',e=>__errs.push(String(e.reason)));" }
        // If iOS ever cleared the page's storage, put the last copy back
        // before the app starts.
        if let d = try? Data(contentsOf: backupURL), (try? JSONSerialization.jsonObject(with: d)) is [String: Any], let s = String(data: d, encoding: .utf8) {
            js += "try{if(!localStorage.length){const b=\(s);for(const k in b)localStorage.setItem(k,b[k]);}}catch(e){}"
        }
        c.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    // MARK: Leaving and coming back

    @objc private func leave() {
        leftAt = Date()
        var task = UIBackgroundTaskIdentifier.invalid
        let end = { if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid } }
        task = UIApplication.shared.beginBackgroundTask(expirationHandler: end)
        web.evaluateJavaScript("JSON.stringify(Object.assign({},localStorage))") { [backupURL] out, _ in
            if let s = out as? String, s.count > 2 { try? s.data(using: .utf8)?.write(to: backupURL, options: .atomic) }
            end()
        }
    }

    @objc private func comeBack() {
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        let away = leftAt.map { Date().timeIntervalSince($0) } ?? 0
        // iOS can keep an app open for days: pick up a waiting update after a
        // long break. An unfinished workout is stored, so it carries on.
        if away > 3600, files.updateWaiting { restart() }
        Task { await files.checkForUpdate() }
    }

    private func restart() {
        files.choose()
        web.configuration.userContentController.removeAllUserScripts()
        addScripts(to: web.configuration.userContentController)
        load()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { restart() }

    // MARK: Messages from the page (ui/native.js)

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == WebFiles.scheme,
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return reply(nil, "bad message") }
        switch type {
        case "ready":
            files.bootFinished(); reply("ok", nil)
        case "haptic":
            haptic(body["kind"] as? String ?? "tap"); reply("ok", nil)
        case "awake":
            UIApplication.shared.isIdleTimerDisabled = body["on"] as? Bool ?? false; reply("ok", nil)
        case "rest":
            guard let end = body["endAt"] as? Double else { return reply(nil, "no time") }
            scheduleRest(at: Date(timeIntervalSince1970: end / 1000), next: body["next"] as? String ?? "") { reply($0, nil) }
        case "restCancel":
            let n = UNUserNotificationCenter.current()
            restSerial += 1
            n.removePendingNotificationRequests(withIdentifiers: [restID])
            n.removeDeliveredNotifications(withIdentifiers: [restID])
            reply("ok", nil)
        case "notifyStatus":
            UNUserNotificationCenter.current().getNotificationSettings { s in
                let v = s.authorizationStatus == .denied ? "denied" : s.authorizationStatus == .notDetermined ? "ask" : "granted"
                DispatchQueue.main.async { reply(v, nil) }
            }
        default:
            reply(nil, "unknown message")
        }
    }

    private var restSerial = 0

    private func scheduleRest(at end: Date, next: String, done: @escaping (String) -> Void) {
        restSerial += 1
        let mine = restSerial
        let center = UNUserNotificationCenter.current()
        // Asks once, the first time a rest starts.
        center.requestAuthorization(options: [.alert, .sound]) { ok, _ in
            DispatchQueue.main.async {
                // Skipped or replaced while the question was on screen.
                guard ok, mine == self.restSerial else { return done(ok ? "replaced" : "denied") }
                let left = end.timeIntervalSinceNow
                guard left > 0.5 else { return done("past") }
                let c = UNMutableNotificationContent()
                c.title = "Rest is over"
                c.body = next.isEmpty ? "Time for your next set." : "Next: \(next)"
                c.sound = .default
                let t = UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)
                center.add(UNNotificationRequest(identifier: self.restID, content: c, trigger: t)) { e in
                    DispatchQueue.main.async { done(e == nil ? "scheduled" : "failed") }
                }
            }
        }
    }

    private func haptic(_ kind: String) {
        switch kind {
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "alert":
            for i in 0..<3 {
                DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * 0.4) { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
            }
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }

    // MARK: Links and dialogs

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != WebFiles.scheme, url.scheme != "about", action.targetFrame?.isMainFrame != false else { return decisionHandler(.allow) }
        if action.navigationType == .linkActivated, url.scheme == "https" { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
        return nil
    }

    private func ask(_ text: String, cancel: Bool, done: @escaping (Bool) -> Void) {
        guard presentedViewController == nil, view.window != nil else { return done(false) }
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        if cancel { a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in done(false) }) }
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in done(true) })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        ask(message, cancel: false) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        ask(message, cancel: true, done: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard presentedViewController == nil, view.window != nil else { return completionHandler(nil) }
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text ?? "") })
        present(a, animated: true)
    }

    // MARK: Build check (-smoke): runs in the simulator with all network
    // blocked, so it never touches the real sheet, and writes what it saw.

    private func blockNetworkThenLoad() {
        let rules = #"[{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}}]"#
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "smoke", encodedContentRuleList: rules) { list, _ in
            guard let list = list else { return self.report("no rules") }
            self.web.configuration.userContentController.add(list)
            if ProcessInfo.processInfo.arguments.contains("-update") {
                // Only fetches the public web files, then starts from them.
                Task { @MainActor in
                    await self.files.checkForUpdate()
                    self.restart()
                    self.probe()
                }
            } else {
                self.load()
                self.probe()
            }
        }
    }

    private func probe() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) {
            let js = """
            for (let i = 0; i < 80 && document.querySelector(".splash"); i++) await new Promise(r => setTimeout(r, 500));
            const n = window.webkit.messageHandlers.ironlog;
            const old = localStorage.getItem('smoke'); localStorage.setItem('smoke', '1');
            const tabs = {};
            for (const t of ['history','progress','macros','coach','train']) { document.querySelector(`[data-tab=${t}]`).click(); await new Promise(r => setTimeout(r, 400)); tabs[t] = document.getElementById('view').innerText.length; }
            let net; try { await fetch('https://example.com/'); net = 'open'; } catch { net = 'blocked'; }
            return JSON.stringify({ started: !document.querySelector('.splash'), tabs, net, kept: old, status: await n.postMessage({type:'notifyStatus'}), haptic: await n.postMessage({type:'haptic',kind:'tap'}), font: document.fonts.check('16px Barlow'), top: getComputedStyle(document.documentElement).getPropertyValue('--x') || String(innerHeight), errors: window.__errs, info: window.__IRONLOG_NATIVE__, unfinished: await n.postMessage({type:'ready'}), text: document.getElementById('view').innerText.slice(0, 300) });
            """
            self.web.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
                switch r {
                case .success(let v): self.report(v as? String ?? "no result")
                case .failure(let e): self.report("failed: \(e)")
                }
            }
        }
    }

    private func report(_ s: String) {
        let u = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("smoke.json")
        try? s.data(using: .utf8)?.write(to: u)
    }
}
