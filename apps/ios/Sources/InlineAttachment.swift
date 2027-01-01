import PDFKit
import SwiftUI
import WebKit

// Keep the bytes native until the reader requests a chunk or a specific PDF page.
// Bound the working set per reader. No file URLs, credentials or object paths cross the bridge.
actor AttachmentBytes {
    private let cache = NSCache<NSString, NSData>()
    private var pdf: (file: ManuscriptAttachment, document: PDFDocument)?

    init() {
        cache.countLimit = 3
        cache.totalCostLimit = 32 << 20
    }

    func read(_ file: ManuscriptAttachment, load: AttachmentLoader, offset: Int, length: Int, page: Int?) async throws -> String {
        try Task.checkCancellation()
        if let page, pdf?.file == file, let document = pdf?.document {
            return try render(document, page: page)
        }
        let key = "\(file.digest)/\(file.bytes)/\(file.id)" as NSString
        let data: Data
        if let cached = cache.object(forKey: key) {
            data = cached as Data
        } else {
            data = try await load(file)
            try Task.checkCancellation()
            guard data.count == file.bytes, ImportedFile.digest(data) == file.digest else { throw LibraryError.unsupported }
            cache.setObject(data as NSData, forKey: key, cost: data.count)
        }
        try Task.checkCancellation()
        if let page {
            guard let document = PDFDocument(data: data), !document.isLocked, document.pageCount > 0 else {
                throw LibraryError.unsupported
            }
            pdf = (file, document)
            return try render(document, page: page)
        }
        guard offset >= 0, offset < data.count, length > 0 else { throw LibraryError.unsupported }
        return data.dropFirst(offset).prefix(min(length, 512 * 1024)).base64EncodedString()
    }

    private func render(_ document: PDFDocument, page: Int) throws -> String {
        if page == -1 { return String(document.pageCount) }
        guard page >= 0, page < document.pageCount, let item = document.page(at: page),
              let jpeg = item.thumbnail(of: CGSize(width: 1200, height: 1600), for: .cropBox)
                .jpegData(compressionQuality: 0.87) else { throw LibraryError.unsupported }
        return jpeg.base64EncodedString()
    }
}

extension ManuscriptPreview.Coordinator: WKScriptMessageHandlerWithReply {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let web = message.webView, web === preview.commands.web,
              let info = message.body as? CloudJSON, let key = info["key"] as? String,
              let file = currentFile(key, item: info["item"] as? String), info["digest"] as? String == file.digest,
              let load = preview.loadAttachment, let request = info["request"] as? Int else {
            replyHandler(nil, "Unavailable")
            return
        }
        if info["cancel"] as? Bool == true {
            attachmentJobs[request]?.cancel()
            replyHandler(true, nil)
            return
        }
        guard attachmentJobs.count < 8, attachmentJobs[request] == nil else {
            replyHandler(nil, "Busy")
            return
        }
        let bytes = attachmentBytes
        let scope = preview.attachmentScope
        attachmentJobs[request] = Task { [weak self, weak web] in
            defer { if self?.attachmentBytes === bytes { self?.attachmentJobs[request] = nil } }
            do {
                let value = try await bytes.read(file, load: load, offset: info["offset"] as? Int ?? 0,
                                                 length: info["length"] as? Int ?? 0, page: info["page"] as? Int)
                try Task.checkCancellation()
                guard let self, let web, web === self.preview.commands.web, scope == self.preview.attachmentScope,
                      self.currentFile(key, item: info["item"] as? String) == file else { throw CancellationError() }
                replyHandler(value, nil)
            } catch {
                replyHandler(nil, "Unavailable")
            }
        }
    }
}

// An embedded note can contain several files. Only expose files reachable from
// a placed block or note. Ignore unreferenced assets in the scene manifest.
extension ManuscriptAttachment {
    static func placedFiles(in source: String) -> [String: ManuscriptAttachment] {
        guard let root = try? JSONSerialization.jsonObject(with: Data(source.utf8)) as? CloudJSON,
              let scene = root["scene"] as? CloudJSON, let board = scene["board"] as? CloudJSON,
              let placements = board["placements"] as? [CloudJSON], let blocks = scene["blocks"] as? [CloudJSON],
              let assets = scene["assets"] as? [CloudJSON] else { return [:] }
        let placed = Set(placements.compactMap { $0["content"] as? String })
        var visible = placed
        for note in scene["notes"] as? [CloudJSON] ?? [] {
            if let key = note["id"] as? String, placed.contains(key) {
                visible.formUnion(note["blocks"] as? [String] ?? [])
            }
        }
        var files: [String: ManuscriptAttachment] = [:]
        for asset in assets {
            guard let id = asset["id"] as? String, let file = ManuscriptAttachment(id: id, asset: asset) else { continue }
            guard files[id] == nil else { return [:] }
            files[id] = file
        }
        var result: [String: ManuscriptAttachment] = [:]
        for block in blocks where block["type"] as? String == "file" {
            guard let key = block["id"] as? String, visible.contains(key),
                  let id = block["asset"] as? String, let file = files[id] else { continue }
            guard result[key] == nil else { return [:] }
            result[key] = file
        }
        return result
    }
}

struct ExpandedFile: Identifiable {
    let file: ManuscriptAttachment
    let raw: Bool
    var id: String { file.id }
}

/// Keep the underlying draft and scroll position while the read-only reader is presented.
struct ExpandedAttachment: View {
    let item: ExpandedFile
    let load: AttachmentLoader
    @State private var commands = ManuscriptPreview.Commands()
    @State private var original = false
    @State private var sharing = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let file = item.file
        ManuscriptPreview(title: "", blocks: [.init(key: file.id, source: "", editable: false, embed: .attachment(file))],
                          scrolls: true, margins: .init(), readOnly: true, editing: false, focus: nil, commands: commands,
                          edit: {}, change: { _, _, _ in }, updateUndo: { _, _, _ in }, toggleTask: { _, _ in },
                          tableHeaders: .constant(nil), height: .constant(0), loadAttachment: load, enlargedFile: true,
                          initialRaw: item.raw, closeAttachment: { dismiss() }, shareAttachment: { _ in sharing = true },
                          openAttachment: { _ in original = true })
            .background(Color.black.opacity(0.7).ignoresSafeArea())
            .presentationBackground(.ultraThinMaterial)
            .accessibilityAction(.escape) { dismiss() }
            .sheet(isPresented: $original) { AttachmentPreview(attachment: file, load: load) }
            .sheet(isPresented: $sharing) { AttachmentPreview(attachment: file, load: load, sharing: true) }
    }
}
