import Foundation
import WebKit

/// Desktop stores some image formats (notably SVG) as file blocks. Classify
/// both representations here, without changing the synced block or its bytes.
struct ManuscriptImage: Equatable {
    struct ListItem: Equatable {
        let block: String
        let item: Int
        init?(_ raw: CloudJSON?) {
            guard let block = raw?["block"] as? String, !block.isEmpty,
                  let item = raw?["item"] as? Int, item > 0 else { return nil }
            self.block = block
            self.item = item
        }
        var value: CloudJSON { ["block": block, "item": item] }
    }
    struct Crop: Equatable {
        let left, top, right, bottom: Double

        init?(_ raw: CloudJSON?) {
            func edge(_ key: String) -> Double? {
                guard let number = raw?[key] as? NSNumber,
                      CFGetTypeID(number) != CFBooleanGetTypeID(),
                      (0...1).contains(number.doubleValue) else { return nil }
                return number.doubleValue
            }
            guard let left = edge("left"), let right = edge("right"),
                  let top = edge("top"), let bottom = edge("bottom"),
                  left + right < 1, top + bottom < 1 else { return nil }
            self.left = left
            self.top = top
            self.right = right
            self.bottom = bottom
        }

        var value: CloudJSON { ["left": left, "top": top, "right": right, "bottom": bottom] }
    }
    var crop: Crop?
    var listItem: ListItem?
    let id: String
    let digest: String
    let name: String
    var caption: String?
    let allowsCaption: Bool
    var imageAlign: String?
    let compression: Compression?

    struct Compression: Equatable {
        let originalBytes: Int
        let originalFormat: String
        let bytes: Int
        let format: String

        init?(_ edit: CloudJSON?, asset: CloudJSON) {
            guard edit?["compressed"] as? Bool == true,
                  let original = edit?["originalBytes"] as? Int, original > 0,
                  let mime = edit?["originalMime"] as? String,
                  ["image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/heif"].contains(mime),
                  let current = asset["bytes"] as? Int, current > 0,
                  let type = ManuscriptImage.mime(for: asset) else { return nil }
            originalBytes = original
            originalFormat = String(mime.dropFirst(6)).uppercased()
            bytes = current
            format = String(type.dropFirst(6)).uppercased()
        }
    }
    let width: Double?
    let height: Double?
    // The block's percentage is independent of the asset's pixel dimensions.
    let allowsLayout: Bool
    var imageWidth: Double?

    private static let formats = [
        "png": "image/png", "apng": "image/apng", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "gif": "image/gif", "webp": "image/webp", "svg": "image/svg+xml", "avif": "image/avif",
        "heif": "image/heif", "heic": "image/heic", "bmp": "image/bmp", "tif": "image/tiff", "tiff": "image/tiff"
    ]

    static func mime(for asset: CloudJSON) -> String? {
        let type = (asset["mime"] as? String ?? "").components(separatedBy: ";")[0]
            .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if formats.values.contains(type) { return type }
        switch type {
        case "image/jpg", "image/pjpeg": return "image/jpeg"
        case "image/x-png": return "image/png"
        case "image/svg": return "image/svg+xml"
        default: break
        }
        let ext = ((asset["name"] as? String ?? "") as NSString).pathExtension.lowercased()
        if ["", "application/octet-stream"].contains(type) { return formats[ext] }
        if ext == "svg", ["application/xml", "text/xml", "text/plain"].contains(type) { return formats[ext] }
        return nil
    }

    init?(id: String, asset: CloudJSON, caption: String?, file: Bool = false, imageWidth: Double? = nil,
          imageAlign: String? = nil, imageCrop: CloudJSON? = nil, listItem: CloudJSON? = nil, imageEdit: CloudJSON? = nil) {
        guard Self.mime(for: asset) != nil, let hash = asset["sha256"] as? String,
              hash.range(of: #"^[a-f0-9]{64}$"#, options: .regularExpression) != nil else { return nil }
        self.id = id
        digest = hash
        name = asset["name"] as? String ?? AppLanguage.text("图片")
        self.caption = caption
        allowsCaption = !file
        compression = Compression(imageEdit, asset: asset)
        allowsLayout = !file || Self.mime(for: asset) == "image/svg+xml"
        if allowsLayout {
            crop = Crop(imageCrop)
            self.listItem = ListItem(listItem)
        }
        if allowsLayout, let imageAlign, ["left", "right"].contains(imageAlign) { self.imageAlign = imageAlign }
        if allowsLayout, let imageWidth, (10...100).contains(imageWidth) {
            self.imageWidth = imageWidth
        }
        width = asset["width"] as? Double
        height = asset["height"] as? Double
    }

    var readerValue: CloudJSON {
        var value: CloudJSON = ["id": id, "sha256": digest, "name": name]
        value["caption"] = caption
        value["allowsLayout"] = allowsLayout
        value["imageWidth"] = imageWidth
        value["imageAlign"] = imageAlign
        value["imageCrop"] = crop?.value
        value["imageListItem"] = listItem?.value
        value["allowsCaption"] = allowsCaption
        if let width, let height, width > 0, height > 0 {
            value["width"] = width
            value["height"] = height
        }
        return value
    }
}

/// Only native code can resolve an image in the active personal library.
struct CanvasImage {
    let data: Data
    let mime: String
}
typealias CanvasImageLoader = @MainActor (_ id: String, _ digest: String) async throws -> CanvasImage

@MainActor final class CanvasImageScheme: NSObject, WKURLSchemeHandler, WKScriptMessageHandler {
    var load: CanvasImageLoader?
    private var jobs: [ObjectIdentifier: (request: WKURLSchemeTask, task: Task<Void, Never>)] = [:]
    private var waiting: [WKURLSchemeTask] = []

    func installInReader(_ configuration: WKWebViewConfiguration) {
        configuration.setURLSchemeHandler(self, forURLScheme: "nomi-image")
        configuration.userContentController.add(self, name: "cancelImages")
    }

    // Removing an img does not reliably stop WebKit scheme tasks. Finish
    // detached requests explicitly, unless WebKit already stopped them.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let urls = message.body as? [String] else { return }
        let removed = Set(urls)
        func matches(_ item: WKURLSchemeTask) -> Bool {
            guard let url = item.request.url else { return false }
            return removed.contains(url.absoluteString)
        }
        var cancelled = waiting.filter(matches)
        waiting.removeAll(where: matches)
        for (request, task) in jobs.values where !task.isCancelled && matches(request) {
            task.cancel()
            cancelled.append(request)
        }
        for request in cancelled { request.didFailWithError(URLError(.cancelled)) }
    }

    private static func isTransient(_ error: Error) -> Bool {
        if error is CloudAPI.TemporaryObjectFailure { return true }
        guard let code = (error as? URLError)?.code else { return false }
        return [.timedOut, .networkConnectionLost, .notConnectedToInternet,
                .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed].contains(code)
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        if urlSchemeTask.request.url?.query == "manual" {
            waiting.insert(urlSchemeTask, at: 0)
        } else {
            waiting.append(urlSchemeTask)
        }
        drain(webView)
    }

    private func drain(_ webView: WKWebView) {
        while jobs.count < 3, !waiting.isEmpty {
            let request = waiting.removeFirst()
            let key = ObjectIdentifier(request)
            let task = Task { [weak webView] in
                defer {
                    jobs[key] = nil
                    if let webView { drain(webView) }
                }
                guard !Task.isCancelled else { return }
                guard let load, let url = request.request.url, url.host == "asset",
                      url.pathComponents.count == 3 else {
                    request.didFailWithError(URLError(.resourceUnavailable))
                    return
                }
                // A tap or a recovery pass is a single extra attempt.
                let delays = url.query == nil ? [500, 1500] : []
                for attempt in 0...delays.count {
                    do {
                        let image = try await load(url.pathComponents[1], url.pathComponents[2])
                        guard !Task.isCancelled else { return }
                        request.didReceive(URLResponse(url: url, mimeType: image.mime, expectedContentLength: image.data.count, textEncodingName: nil))
                        request.didReceive(image.data)
                        request.didFinish()
                        return
                    } catch {
                        guard !Task.isCancelled else { return }
                        if Self.isTransient(error) {
                            if attempt < delays.count {
                                do { try await Task.sleep(for: .milliseconds(delays[attempt])) }
                                catch { return }
                                continue
                            }
                            // WebKit's img.onerror hides the failure type. Only mark
                            // matching live images, without forwarding native errors.
                            _ = try? await webView?.callAsyncJavaScript("""
                                for (const img of document.images) {
                                    if (img.src === src) img.dataset.transient = "";
                                }
                                """, arguments: ["src": url.absoluteString], in: nil, contentWorld: .page)
                        }
                        if !Task.isCancelled { request.didFailWithError(error) }
                        return
                    }
                }
            }
            jobs[key] = (request, task)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        waiting.removeAll { $0 === urlSchemeTask }
        jobs[ObjectIdentifier(urlSchemeTask)]?.task.cancel()
    }
}
