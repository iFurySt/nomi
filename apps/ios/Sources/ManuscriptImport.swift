import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum ImportFailure: LocalizedError {
    case tooLarge, unreadable, permission, noText

    var errorDescription: String? {
        switch self {
        case .tooLarge: AppLanguage.text("单个附件不能超过 20 MB。")
        case .unreadable: AppLanguage.text("无法读取附件，请重新选择。")
        case .permission: AppLanguage.text("请在系统设置中允许 Nomi 使用相机或麦克风。")
        case .noText: AppLanguage.text("未识别到文字，请重新扫描。")
        }
    }
}

struct ImportedFile {
    static let limit = 20 * 1024 * 1024
    let file: ManuscriptAttachment
    let data: Data

    init(url: URL) throws {
        let info = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .isSymbolicLinkKey])
        guard info.isRegularFile == true, info.isSymbolicLink != true else { throw ImportFailure.unreadable }
        guard let bytes = info.fileSize, bytes <= Self.limit else { throw ImportFailure.tooLarge }
        // Picker URLs (including provider copies) can disappear as soon as the callback returns.
        try self.init(name: url.lastPathComponent, data: Data(contentsOf: url))
    }

    init(name: String, data: Data) throws {
        guard data.count <= Self.limit else { throw ImportFailure.tooLarge }
        var mime = UTType(filenameExtension: (name as NSString).pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        // Photo providers can return a temporary filename with no useful extension.
        if mime == "application/octet-stream" || mime.hasPrefix("image/"),
           let source = CGImageSourceCreateWithData(data as CFData, nil),
           let type = CGImageSourceGetType(source) as String? {
            if type == UTType.heic.identifier { mime = "image/heic" }
            if type == UTType.heif.identifier { mime = "image/heif" }
        }
        let id = "asset." + UUID().uuidString.lowercased()
        guard name.utf16.count <= 255, let file = ManuscriptAttachment(id: id, asset: [
            "name": name, "mime": mime, "bytes": data.count, "sha256": Self.digest(data)
        ]) else { throw ImportFailure.unreadable }
        self.file = file
        self.data = data
    }

    static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}

extension ManuscriptAttachment {
    var metadata: CloudJSON { ["name": name, "mime": mime, "bytes": bytes, "sha256": digest, "id": id] }

    var packageName: String {
        let ext = ["image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
                   "image/gif": "gif", "application/pdf": "pdf"][mime] ?? "bin"
        return digest + "." + ext
    }

    func read(_ url: URL) throws -> Data {
        let info = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey, .isSymbolicLinkKey])
        guard info.isRegularFile == true, info.isSymbolicLink != true, info.fileSize == bytes else { throw LibraryError.unsupported }
        let data = try Data(contentsOf: url)
        guard ImportedFile.digest(data) == digest else { throw LibraryError.unsupported }
        return data
    }

    func part(id: String, block: CloudJSON = [:]) -> CloudPart {
        // Preserve HEIC file blocks and their existing local package paths.
        // The reader can display these directly, including older generic MIME types.
        let asFile = !["image/png", "image/jpeg", "image/webp", "image/gif"].contains(mime)
        if let image = ManuscriptImage(id: self.id, asset: metadata, caption: block["caption"] as? String,
                                        file: asFile, imageWidth: block["imageWidth"] as? Double,
                                        imageAlign: block["imageAlign"] as? String, imageCrop: block["imageCrop"] as? CloudJSON,
                                        listItem: block["imageListItem"] as? CloudJSON) {
            return CloudPart(id: id, editable: false, text: image.caption ?? name, embed: .image(image))
        }
        return CloudPart(id: id, editable: false, text: name, embed: .attachment(self))
    }
}

extension CloudPart {
    var assetID: String? {
        switch embed {
        case .attachment(let file): file.id
        case .image(let image): image.id
        default: nil
        }
    }

    var assetBlock: CloudJSON? {
        guard let assetID else { return nil }
        var block: CloudJSON = ["id": id, "type": "file", "asset": assetID]
        if let image = embed?.photo, image.allowsLayout {
            if image.allowsCaption {
                block["type"] = "image"
                block["caption"] = image.caption
            }
            block["imageWidth"] = image.imageWidth
            block["imageAlign"] = image.imageAlign
            block["imageCrop"] = image.crop?.value
            block["imageListItem"] = image.listItem?.value
        }
        return block
    }
}

enum ManuscriptImport {
    case file(ImportedFile), text(String)
}

extension StringProtocol {
    // Desktop Markdown can use a nonbreaking space as an editable empty row.
    var isBlankManuscriptRow: Bool {
        replacingOccurrences(of: "&nbsp;", with: "", options: .caseInsensitive)
            .allSatisfy { $0 == " " || $0 == "\t" || $0 == "\u{a0}" }
    }
}

extension Manuscript {
    mutating func insert(_ item: ManuscriptImport, at selection: ManuscriptFormatSelection) throws -> ManuscriptFormatSelection {
        var blocks = parts
        if !usesBlockEditor {
            blocks = [CloudPart(id: parts.first?.id ?? blockID, editable: true, text: body)]
        }
        guard let index = selection.key.isEmpty ? blocks.indices.first : blocks.firstIndex(where: { $0.id == selection.key }),
              blocks[index].editable, let range = Range(selection.range, in: blocks[index].text),
              NSRange(range, in: blocks[index].text) == selection.range,
              range.lowerBound.samePosition(in: blocks[index].text) != nil,
              range.upperBound.samePosition(in: blocks[index].text) != nil
        else { throw LibraryError.conflict }
        let source = blocks[index].text
        switch item {
        case .text(let text):
            let result = source.replacingCharacters(in: range, with: text)
            guard result.utf16.count <= 200_000 else { throw LibraryError.tooLong }
            if usesBlockEditor {
                parts[index].text = result
                refreshBody()
            } else { body = result }
            return .init(key: selection.key, range: NSRange(location: selection.range.location + text.utf16.count, length: 0))
        case .file(let imported):
            // An external edit can expose a collection projection as text.
            // Splitting it into fresh blocks would discard the attached records.
            guard blocks[index].collection == nil else { throw LibraryError.unsupported }
            let part = imported.file.part(id: "block." + UUID().uuidString.lowercased())
            var before = source[..<range.lowerBound]
            var after = source[range.upperBound...]
            let lineStart = before.lastIndex(where: \.isNewline).map { source.index(after: $0) } ?? source.startIndex
            let lineEnd = after.firstIndex(where: \.isNewline) ?? source.endIndex
            if before[lineStart...].isBlankManuscriptRow && after[..<lineEnd].isBlankManuscriptRow {
                before = source[..<lineStart]
                after = source[lineEnd...]
            }
            // A block boundary already separates two lines. Consume only its own newline.
            // nil means no row on that side; "" is an existing empty row we must keep.
            let left = before.last?.isNewline == true ? String(before.dropLast()) : before.isEmpty ? nil : String(before)
            let right = after.first?.isNewline == true ? String(after.dropFirst()) : after.isEmpty ? nil : String(after)
            let original = blocks[index].id
            var replacement = [CloudPart]()
            if let left { replacement.append(CloudPart(id: original, editable: true, text: left)) }
            replacement.append(part)
            if let right {
                let id = left == nil ? original : "text." + UUID().uuidString.lowercased()
                replacement.append(CloudPart(id: id, editable: true, text: right))
            }
            if left == nil && right == nil { removedTextIDs.insert(original) }
            blocks.replaceSubrange(index...index, with: replacement)
            parts = blocks
            usesBlockEditor = true
            assets[imported.file.id] = imported.file
            pendingFiles[imported.file.id] = imported.data
            refreshBody()
            return .init(key: replacement.last?.id ?? part.id)
        }
    }
}
