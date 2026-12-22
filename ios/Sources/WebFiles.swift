import Foundation
import CryptoKit
import WebKit

/// app-files.json: every file of the web app with its SHA-256.
struct Manifest: Codable, Equatable {
    let version: Int
    let files: [String: String]
}

/// The web app's files. A copy ships inside the app; newer ones are downloaded
/// from the website in the background, checked, and used from the next launch.
/// Every page load comes from the phone, so the app works offline.
final class WebFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "ironlog"
    static let start = URL(string: "ironlog://localhost/index.html")!
    private static let site = URL(string: "https://ateeqietorch.github.io/IronLog/")!

    private let fm = FileManager.default
    private let store = UserDefaults.standard
    private let bundled = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true)
    private let base: URL
    private(set) var root: URL
    private(set) var manifest: Manifest
    private var busy = false
    private var lastCheck = Date.distantPast

    override init() {
        base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("web", isDirectory: true)
        try? fm.createDirectory(at: base, withIntermediateDirectories: true)
        root = bundled
        manifest = WebFiles.read(bundled) ?? Manifest(version: 0, files: [:])
        super.init()
        choose()
    }

    private static func read(_ dir: URL) -> Manifest? {
        guard let d = try? Data(contentsOf: dir.appendingPathComponent("app-files.json")) else { return nil }
        return try? JSONDecoder().decode(Manifest.self, from: d)
    }

    static func sha(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }

    /// Picks the downloaded copy unless the app itself ships something newer,
    /// or that copy failed to start twice in a row.
    @discardableResult
    func choose() -> Bool {
        let before = root
        let own = WebFiles.read(bundled) ?? manifest
        root = bundled; manifest = own
        if let name = store.string(forKey: "webCopy") {
            let dir = base.appendingPathComponent(name, isDirectory: true)
            let failed = store.integer(forKey: "bootsUnfinished") >= 2
            if failed { store.set(name, forKey: "webBad"); store.set(0, forKey: "bootsUnfinished") }
            if !failed, let m = WebFiles.read(dir), m.version >= own.version {
                root = dir; manifest = m
            } else {
                store.removeObject(forKey: "webCopy")
            }
        }
        for d in (try? fm.contentsOfDirectory(at: base, includingPropertiesForKeys: nil)) ?? []
        where d.lastPathComponent != root.lastPathComponent { try? fm.removeItem(at: d) }
        return root != before
    }

    /// Counted before each page load, cleared once the page says it's running.
    func bootStarted() { if root != bundled { store.set(store.integer(forKey: "bootsUnfinished") + 1, forKey: "bootsUnfinished") } }
    func bootFinished() { store.set(0, forKey: "bootsUnfinished") }

    var isDownloaded: Bool { root != bundled }
    var updateWaiting: Bool { store.string(forKey: "webCopy").map { $0 != root.lastPathComponent } ?? false }

    func checkForUpdate() async {
        let go: Bool = await MainActor.run {
            guard !busy, Date().timeIntervalSince(lastCheck) > 900 else { return false }
            busy = true; lastCheck = Date(); return true
        }
        guard go else { return }
        try? await download()
        await MainActor.run { busy = false }
    }

    private func get(_ path: String) async throws -> Data {
        var r = URLRequest(url: WebFiles.site.appendingPathComponent(path), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        r.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        let (d, res) = try await URLSession.shared.data(for: r)
        guard (res as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return d
    }

    private func download() async throws {
        let raw = try await get("app-files.json")
        let next = try JSONDecoder().decode(Manifest.self, from: raw)
        let name = String(WebFiles.sha(raw).prefix(16))
        guard next.files != manifest.files, next.version >= manifest.version, next.files["index.html"] != nil,
              name != store.string(forKey: "webCopy"), name != store.string(forKey: "webBad"),
              !next.files.keys.contains(where: { $0.contains("..") || $0.hasPrefix("/") }) else { return }
        let from = root
        let dir = base.appendingPathComponent(name, isDirectory: true)
        try? fm.removeItem(at: dir)
        do {
            for (path, hash) in next.files {
                var data = try? Data(contentsOf: from.appendingPathComponent(path))
                if data.map(WebFiles.sha) != hash { data = try await get(path) }
                // A file that's half-way through publishing: try again later.
                guard let d = data, WebFiles.sha(d) == hash else { throw URLError(.cannotDecodeContentData) }
                let to = dir.appendingPathComponent(path)
                try fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
                try d.write(to: to)
            }
            try raw.write(to: dir.appendingPathComponent("app-files.json"))
            store.set(name, forKey: "webCopy")
        } catch {
            try? fm.removeItem(at: dir)
            throw error
        }
    }

    // MARK: ironlog://localhost/…

    private static let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
                                "json": "application/json; charset=utf-8", "png": "image/png", "svg": "image/svg+xml", "woff2": "font/woff2"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        var path = String(url.path.drop(while: { $0 == "/" }))
        if path.isEmpty { path = "index.html" }
        let known = manifest.files[path] != nil
        let data = known ? try? Data(contentsOf: root.appendingPathComponent(path)) : nil
        let type = WebFiles.types[(path as NSString).pathExtension] ?? "application/octet-stream"
        let res = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1",
                                  headerFields: ["Content-Type": type, "Content-Length": String(data?.count ?? 0), "Cache-Control": "no-store"])!
        task.didReceive(res)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
