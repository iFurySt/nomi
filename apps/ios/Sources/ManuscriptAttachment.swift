import CryptoKit
import PDFKit
import QuickLook
import SwiftUI
import UniformTypeIdentifiers

struct ManuscriptAttachment: Equatable, Identifiable {
    let id: String
    let digest: String
    let bytes: Int
    let name: String
    let mime: String

    init?(id: String, asset: CloudJSON) {
        guard !id.isEmpty, let digest = asset["sha256"] as? String, digest.count == 64,
              digest.allSatisfy({ $0.isASCII && $0.isHexDigit && !$0.isUppercase }),
              let bytes = asset["bytes"] as? Int, (0...20 * 1024 * 1024).contains(bytes) else { return nil }
        self.id = id
        self.digest = digest
        self.bytes = bytes
        mime = (asset["mime"] as? String ?? "").components(separatedBy: ";")[0]
            .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let raw = (asset["name"] as? String ?? "").replacingOccurrences(of: "\\", with: "/")
        let leaf = (raw as NSString).lastPathComponent.components(separatedBy: .controlCharacters).joined()
            .trimmingCharacters(in: .whitespacesAndNewlines)
        name = ["", ".", "..", "/"].contains(leaf) ? AppLanguage.text("附件") : leaf
    }

    // Object storage paths can end in .bin. Quick Look needs a real extension.
    var fileName: String {
        let ext = (name as NSString).pathExtension
        let preferred = mime.isEmpty ? nil : UTType(mimeType: mime)?.preferredFilenameExtension
        let suffix = ext.isEmpty || ext.lowercased() == "bin" ? preferred ?? ext : ext
        var base = String((name as NSString).deletingPathExtension.prefix(240))
        let ending = suffix.isEmpty ? "" : "." + suffix
        guard ending.utf8.count < 64 else { return digest + ".bin" }
        while base.utf8.count + ending.utf8.count > 240 { base.removeLast() }
        return (base.isEmpty ? digest : base) + ending
    }

    var readerValue: CloudJSON {
        let ext = (fileName as NSString).pathExtension.uppercased()
        let size = ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
        return ["name": name, "bytes": bytes, "mime": mime, "digest": digest, "detail": ext.isEmpty ? size : ext + " · " + size]
    }
}

typealias AttachmentLoader = @MainActor (ManuscriptAttachment) async throws -> Data

/// An isolated, read-only preview copy. Never give WebKit a file URL or a token.
final class AttachmentFile: Sendable {
    let url: URL
    let text: String?

    init(_ attachment: ManuscriptAttachment, data: Data) throws {
        guard data.count == attachment.bytes,
              SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == attachment.digest
        else { throw LibraryError.unsupported }
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        url = folder.appending(component: attachment.fileName)
        // Quick Look can report a valid TXT preview but leave the page blank.
        if attachment.mime == "text/plain" || ["txt", "log", "md"].contains(url.pathExtension.lowercased()) {
            let utf16 = data.starts(with: [0xff, 0xfe]) || data.starts(with: [0xfe, 0xff])
            text = String(data: data, encoding: utf16 ? .utf16 : .utf8)
        } else { text = nil }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        do { try data.write(to: url, options: [.atomic, .completeFileProtection]) }
        catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    deinit { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
}

private struct ShareFile: UIViewControllerRepresentable {
    let file: AttachmentFile
    let finish: () -> Void

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let sheet = UIActivityViewController(activityItems: [file.url], applicationActivities: nil)
        // Keep the protected copy alive until the receiving extension finishes.
        sheet.completionWithItemsHandler = { [file] _, _, _, _ in
            withExtendedLifetime(file) { finish() }
        }
        return sheet
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

struct AttachmentPreview: View {
    let attachment: ManuscriptAttachment
    let load: AttachmentLoader
    var sharing = false
    @Environment(\.dismiss) private var dismiss
    @State private var file: AttachmentFile?
    @State private var pdf: PDFDocument?
    @State private var useQuickLook = false
    @State private var failed = false
    @State private var attempt = 0

    var body: some View {
        Group {
            if sharing, let file {
                ShareFile(file: file) { dismiss() }
            } else {
                preview
            }
        }
        .task(id: attempt) {
            guard file == nil else { return }
            failed = false
            do {
                let data = try await load(attachment)
                try Task.checkCancellation()
                let copy = try await Task.detached(priority: .userInitiated) {
                    try AttachmentFile(attachment, data: data)
                }.value
                try Task.checkCancellation()
                if sharing { file = copy; return }
                if attachment.mime == "application/pdf" || copy.url.pathExtension.lowercased() == "pdf",
                   let document = PDFDocument(url: copy.url), !document.isLocked, document.pageCount > 0 {
                    pdf = document
                } else if attachment.bytes > 0, copy.text == nil {
                    useQuickLook = QLPreviewController.canPreview(copy.url as NSURL)
                }
                file = copy
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
    }

    private var preview: some View {
        NavigationStack {
            Group {
                if let file {
                    if attachment.bytes == 0 {
                        ContentUnavailableView("文件为空", systemImage: "doc")
                    } else if let text = file.text {
                        AttachmentText(text: text)
                    } else if let pdf {
                        AttachmentPDF(document: pdf)
                    } else if useQuickLook {
                        QuickLookFile(file: file)
                    } else {
                        ContentUnavailableView {
                            Label("无法预览此文件", systemImage: "doc")
                        } actions: {
                            ShareLink(item: file.url) { Label("共享文件", systemImage: "square.and.arrow.up") }
                        }
                    }
                } else if failed {
                    ContentUnavailableView {
                        Label("无法打开附件", systemImage: "doc.badge.ellipsis")
                    } actions: {
                        Button("重试") { attempt += 1 }
                    }
                } else {
                    ProgressView("正在载入附件")
                }
            }
            .navigationTitle(attachment.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("完成") { dismiss() } }
                if let file, attachment.bytes == 0 || file.text != nil || pdf != nil || useQuickLook {
                    ToolbarItem(placement: .primaryAction) {
                        ShareLink(item: file.url) { Label("共享文件", systemImage: "square.and.arrow.up") }
                    }
                }
            }
        }
    }
}

private struct AttachmentPDF: UIViewRepresentable {
    let document: PDFDocument

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.document = document
        view.autoScales = true
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {}
}

private struct AttachmentText: UIViewRepresentable {
    let text: String

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isSelectable = true
        view.font = .preferredFont(forTextStyle: .body)
        view.adjustsFontForContentSizeCategory = true
        view.textContainerInset = UIEdgeInsets(top: 16, left: 15, bottom: 24, right: 15)
        view.text = text
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {}
}

private struct QuickLookFile: UIViewControllerRepresentable {
    let file: AttachmentFile

    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        let file: AttachmentFile
        init(file: AttachmentFile) { self.file = file }
        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
            file.url as NSURL
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(file: file) }
    func makeUIViewController(context: Context) -> QLPreviewController {
        let controller = QLPreviewController()
        controller.dataSource = context.coordinator
        return controller
    }
    func updateUIViewController(_ controller: QLPreviewController, context: Context) {}
}
