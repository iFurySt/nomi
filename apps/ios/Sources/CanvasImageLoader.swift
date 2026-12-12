import Foundation
import WebKit

/// Desktop stores some image formats (notably SVG) as file blocks. Classify
/// both representations here, without changing the synced block or its bytes.
struct ManuscriptImage: Equatable {
    let id: String
    let digest: String
    let name: String
    let caption: String?
    let width: Double?
    let height: Double?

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

    init?(id: String, asset: CloudJSON, caption: String?) {
        guard Self.mime(for: asset) != nil, let hash = asset["sha256"] as? String,
              hash.range(of: #"^[a-f0-9]{64}$"#, options: .regularExpression) != nil else { return nil }
        self.id = id
        digest = hash
        name = asset["name"] as? String ?? AppLanguage.text("图片")
        self.caption = caption
        width = asset["width"] as? Double
        height = asset["height"] as? Double
    }

    var readerValue: CloudJSON {
        var value: CloudJSON = ["id": id, "sha256": digest, "name": name]
        value["caption"] = caption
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

@MainActor final class CanvasImageScheme: NSObject, WKURLSchemeHandler {
    var load: CanvasImageLoader?
    private var jobs: [ObjectIdentifier: Task<Void, Never>] = [:]

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let key = ObjectIdentifier(urlSchemeTask)
        jobs[key] = Task {
            defer { jobs[key] = nil }
            do {
                guard let load, let url = urlSchemeTask.request.url, url.host == "asset",
                      url.pathComponents.count == 3 else { throw URLError(.resourceUnavailable) }
                let image = try await load(url.pathComponents[1], url.pathComponents[2])
                guard !Task.isCancelled else { return }
                urlSchemeTask.didReceive(URLResponse(url: url, mimeType: image.mime, expectedContentLength: image.data.count, textEncodingName: nil))
                urlSchemeTask.didReceive(image.data)
                urlSchemeTask.didFinish()
            } catch {
                if !Task.isCancelled { urlSchemeTask.didFailWithError(error) }
            }
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        jobs.removeValue(forKey: ObjectIdentifier(urlSchemeTask))?.cancel()
    }
}
