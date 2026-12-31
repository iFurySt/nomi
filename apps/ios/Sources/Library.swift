import Foundation
import Observation

enum ManuscriptEmbed: Equatable {
    case interactive(String), canvas(String), image(ManuscriptImage), attachment(ManuscriptAttachment)
    case reference(target: String?, icon: ManuscriptIcon?)

    var photo: ManuscriptImage? {
        if case .image(let image) = self { return image }
        return nil
    }

    // Match desktop writingRows. A non-image or a total over 100 starts a new line.
    static func imageLines(_ embeds: [ManuscriptEmbed?]) -> [Range<Int>] {
        var lines: [Range<Int>] = []
        var used = 0.0
        for (index, embed) in embeds.enumerated() {
            guard let image = embed?.photo else { continue }
            let width = image.imageWidth ?? 100
            if let last = lines.last, last.upperBound == index, used + width <= 100,
               image.listItem == nil, embeds[last.lowerBound]?.photo?.listItem == nil {
                lines[lines.count - 1] = last.lowerBound..<(index + 1)
                used += width
            } else {
                lines.append(index..<(index + 1))
                used = width
            }
        }
        return lines
    }
}

struct CloudPart: Identifiable, Equatable {
    let id: String
    let editable: Bool
    var text: String
    var embed: ManuscriptEmbed? = nil
    var collection: CollectionSettings?
    var records: CollectionRecords?
}

enum ManuscriptIcon: Equatable {
    case emoji(String)
    case image(asset: String, digest: String)

    var readerValue: CloudJSON {
        switch self {
        case .emoji(let value): ["emoji": value]
        case .image(let asset, let digest): ["image": "nomi-image://asset/\(asset)/\(digest)"]
        }
    }
}

struct Manuscript: Identifiable {
    let id: UUID
    var title = ""
    var icon: ManuscriptIcon?
    var properties: [ManuscriptProperty] = []
    var propertiesSupported = true
    var collection: CollectionSettings?
    var indexView: String?
    var collectionsSupported = true
    var body = ""
    var revision = 0
    var modified = Date()
    var parentID: UUID?
    var childOrder: [String] = []
    var remoteID: String?
    var createdAt: String?
    var editedAt: String?
    var usesBlockEditor = false
    var parts: [CloudPart] = []
    // Local package descriptors and unsaved imports. Cloud records stay in the replica.
    var assets: [String: ManuscriptAttachment] = [:]
    var removedTextIDs = Set<String>()
    var removedImageIDs = Set<String>()
    var removedEmbedIDs = Set<String>()
    var pendingFiles: [String: Data] = [:]
    var cloudVersions: [String: Int] = [:]

    init(id: UUID = UUID()) { self.id = id }

    enum ImageAction {
        case removeEmbed
        case align(String), caption(String), insertParagraph(String), removeParagraph(String)
        case resize(width: Double, neighbor: String?), crop(ManuscriptImage.Crop?), delete
    }

    mutating func editImage(_ key: String, action: ImageAction) -> Bool {
        guard usesBlockEditor, let index = parts.firstIndex(where: { $0.id == key }),
              parts[index].embed != nil else { return false }
        let row = ManuscriptEmbed.imageLines(parts.map(\.embed)).first(where: { $0.contains(index) }) ?? index..<(index + 1)
        switch action {
        case .delete, .removeEmbed:
            switch (action,parts[index].embed) {
            case (.delete, .image): removedImageIDs.insert(key)
            case (.removeEmbed, .attachment), (.removeEmbed, .reference): removedEmbedIDs.insert(key)
            default: return false
            }
            let removed = parts.remove(at: index)
            if let id = removed.assetID, !parts.contains(where: { $0.assetID == id }) {
                assets[id] = nil
                pendingFiles[id] = nil
            }
            // An image-only document must still have an editable body after removal.
            if parts.isEmpty {
                let id = remoteID == nil ? blockID : "text." + UUID().uuidString.lowercased()
                parts = [CloudPart(id: id, editable: true, text: "")]
            }
        case .crop(let crop):
            guard var image = parts[index].embed?.photo, image.allowsLayout, image.crop != crop else { return false }
            image.crop = crop
            parts[index].embed = .image(image)
        case .resize(let width, let neighbor):
            guard (10...100).contains(width), var image = parts[index].embed?.photo,
                  image.allowsLayout, image.imageWidth != width else { return false }
            if let neighbor {
                guard row.contains(index + 1), parts[index + 1].id == neighbor,
                      var next = parts[index + 1].embed?.photo, next.allowsLayout,
                      let first = image.imageWidth, let second = next.imageWidth else { return false }
                let remaining = first + second - width
                guard (10...100).contains(remaining) else { return false }
                next.imageWidth = remaining
                parts[index + 1].embed = .image(next)
            } else if row.count != 1 { return false }
            image.imageWidth = width
            parts[index].embed = .image(image)
        case .removeParagraph(let id):
            let next = row.upperBound
            guard parts.indices.contains(next), parts[next].id == id, parts[next].editable,
                  parts[next].collection == nil, parts[next].embed == nil, parts[next].text.isBlankManuscriptRow
            else { return false }
            removedTextIDs.insert(id)
            parts.remove(at: next)
        case .insertParagraph(let id):
            guard !parts.contains(where: { $0.id == id }) else { return false }
            parts.insert(CloudPart(id: id, editable: true, text: ""), at: row.upperBound)
        case .align(let align):
            guard ["left", "center", "right"].contains(align),
                  row.allSatisfy({ parts[$0].embed?.photo?.allowsLayout == true }) else { return false }
            let value = align == "center" ? nil : align
            guard row.contains(where: { parts[$0].embed?.photo?.imageAlign != value }) else { return false }
            for i in row {
                guard var item = parts[i].embed?.photo else { return false }
                item.imageAlign = value
                parts[i].embed = .image(item)
            }
        case .caption(let text):
            guard var image = parts[index].embed?.photo, image.allowsCaption, text.utf16.count <= 2000 else { return false }
            let value = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : text
            guard image.caption != value else { return false }
            image.caption = value
            parts[index].embed = .image(image)
            parts[index].text = value ?? image.name
        }
        refreshBody()
        return true
    }

    // Index is the final block position, even when joining without changing order.
    mutating func moveImage(_ key: String, to index: Int, beside target: String? = nil, listItem: ManuscriptImage.ListItem? = nil) -> Bool {
        guard usesBlockEditor, parts.indices.contains(index),
              let source = parts.firstIndex(where: { $0.id == key }),
              let image = parts[source].embed?.photo else { return false }
        let lines = ManuscriptEmbed.imageLines(parts.map(\.embed))
        guard let origin = lines.first(where: { $0.contains(source) }) else { return false }
        var next = parts
        func distribute(_ indices: [Int]) {
            for i in indices {
                guard var photo = next[i].embed?.photo else { continue }
                photo.imageWidth = indices.count == 1 ? nil : Double(100 / indices.count)
                next[i].embed = .image(photo)
            }
        }
        if let listItem {
            guard image.allowsLayout, target == nil,
                  let parent = parts.firstIndex(where: { $0.id == listItem.block && $0.editable }),
                  index == parent + (source < parent ? 0 : 1) else { return false }
        }
        if let target {
            guard image.allowsLayout, parts.first(where: { $0.id == target })?.embed?.photo?.listItem == nil, target != key,
                  let anchor = parts.firstIndex(where: { $0.id == target }),
                  parts[anchor].embed?.photo?.allowsLayout == true,
                  let line = lines.first(where: { $0.contains(anchor) }) else { return false }
            let slot = anchor - (source < anchor ? 1 : 0)
            guard index == slot || index == slot + 1 else { return false }
            if line != origin {
                guard line.count < 10 else { return false }
                distribute(origin.filter { $0 != source })
                distribute(Array(line) + [source])
            }
        } else if origin.count > 1 {
            distribute(origin.filter { $0 != source })
            distribute([source])
        } else if source == index && image.listItem == listItem {
            return false
        }
        guard var photo = next[source].embed?.photo else { return false }
        photo.listItem = listItem
        next[source].embed = .image(photo)
        let moved = next.remove(at: source)
        next.insert(moved, at: index)
        guard next != parts else { return false }
        parts = next
        refreshBody()
        return true
    }

    mutating func toggleTask(in field: String, at offset: Int) -> Bool {
        func toggled(_ value: String) -> String? {
            let source = value as NSString
            guard offset >= 0, offset < source.length else { return nil }
            let remaining = NSRange(location: offset, length: source.length - offset)
            let marker = source.range(of: #"^(?:[-+*]|\d+[.)])[ \t]+\[[ xX]\]"#, options: [.regularExpression, .anchored], range: remaining)
            guard marker.location != NSNotFound else { return nil }
            let check = NSRange(location: NSMaxRange(marker) - 2, length: 1)
            return source.replacingCharacters(in: check, with: source.substring(with: check) == " " ? "x" : " ")
        }
        if usesBlockEditor {
            let index = field.isEmpty ? parts.indices.first : parts.firstIndex { $0.id == field }
            guard let index, parts[index].editable, let text = toggled(parts[index].text) else { return false }
            parts[index].text = text
        } else {
            guard let text = toggled(body) else { return false }
            body = text
        }
        return true
    }

    var shareText: String { [title, body].filter { !$0.isEmpty }.joined(separator: "\n\n") }

    // Only parents in the same library outside this note's subtree are valid destinations.
    func destinationIDs(in notes: [Manuscript]) -> Set<UUID> {
        let sameLibrary = notes.filter { ($0.remoteID == nil) == (remoteID == nil) }
        let children = Dictionary(grouping: sameLibrary, by: \.parentID)
        var candidates = children[nil] ?? []
        var ids = Set<UUID>()
        while let candidate = candidates.popLast() {
            guard candidate.id != id, ids.insert(candidate.id).inserted else { continue }
            candidates.append(contentsOf: children[candidate.id] ?? [])
        }
        if let parentID { ids.remove(parentID) }
        return ids
    }

    func canMove(to destination: UUID?, in notes: [Manuscript]) -> Bool {
        if let destination { return destinationIDs(in: notes).contains(destination) }
        return parentID != nil
    }

    var fileName: String { id.uuidString.lowercased() + ".nomi" }
    var blockID: String { "text." + id.uuidString.lowercased() }
    var noteID: String { "note." + id.uuidString.lowercased() }

    var manifest: [String: Any] {
        var entry: CloudJSON = ["id": noteID, "title": title, "blocks": packageParts.map(\.id)]
        writeCollectionMetadata(to: &entry)
        let blocks = packageParts.map { part -> CloudJSON in
            if let asset = part.assetBlock { return asset }
            var block: CloudJSON = ["id": part.id, "type": "markdown", "source": "text/\(part.id).md"]
            block["collection"] = part.collection?.json
            block["records"] = part.records?.json
            return block
        }
        if !properties.isEmpty { entry["properties"] = properties.map(\.json) }
        let document: [String: Any] = [
            "schema": "nomi-document-ir/draft-1", "id": "document.mobile",
            "title": title, "revision": revision,
            "notes": [entry],
            "blocks": blocks,
            "board": ["id": "board.mobile", "placements": [], "connectors": []] as [String: Any],
            "assets": assets.values.sorted { $0.id < $1.id }.map(\.metadata)
        ]
        return [
            "format": "nomi-package", "version": 1, "kind": "note", "packageId": noteID,
            "fileName": fileName, "publishedTitle": title, "references": [:], "childOrder": childOrder,
            "noteOrder": [], "assetPaths": assets.mapValues { "assets/" + $0.packageName }, "document": document
        ]
    }

    init(package url: URL) throws {
        guard let uuid = UUID(uuidString: url.deletingPathExtension().lastPathComponent) else {
            throw LibraryError.unsupported
        }
        self.init(id: uuid)
        let data = try Data(contentsOf: url.appending(path: "document.json"))
        guard let json = try JSONSerialization.jsonObject(with: data) as? NSDictionary,
              let document = json["document"] as? [String: Any],
              let title = document["title"] as? String, let revision = document["revision"] as? Int,
              revision > 0 else { throw LibraryError.unsupported }
        guard let order = json["childOrder"] as? [String] else { throw LibraryError.unsupported }
        childOrder = order
        self.title = title
        self.revision = revision
        guard let entry = (document["notes"] as? [CloudJSON])?.first,
              let blocks = document["blocks"] as? [CloudJSON] else { throw LibraryError.unsupported }
        properties = try ManuscriptProperty.read(entry["properties"])
        collection = try CollectionSettings.read(entry["collection"])
        indexView = entry["indexView"] as? String
        for raw in document["assets"] as? [CloudJSON] ?? [] {
            guard let id = raw["id"] as? String, id.hasPrefix("asset."), UUID(uuidString: String(id.dropFirst(6))) != nil,
                  assets[id] == nil, let file = ManuscriptAttachment(id: id, asset: raw) else { throw LibraryError.unsupported }
            assets[id] = file
        }
        if blocks.count > 1 || !assets.isEmpty {
            usesBlockEditor = true
            var ids = Set<String>()
            parts = try blocks.map { block in
                guard let key = block["id"] as? String, ids.insert(key).inserted else { throw LibraryError.unsupported }
                let settings = try CollectionSettings.read(block["collection"])
                if let id = block["asset"] as? String {
                    guard key.hasPrefix("block."), UUID(uuidString: String(key.dropFirst(6))) != nil,
                          let file = assets[id] else { throw LibraryError.unsupported }
                    return file.part(id: key, block: block)
                }
                if key == blockID || (key.hasPrefix("text.") && UUID(uuidString: String(key.dropFirst(5))) != nil) {
                    guard settings == nil else { throw LibraryError.unsupported }
                } else {
                    guard settings != nil, key.hasPrefix("collection."), UUID(uuidString: String(key.dropFirst(11))) != nil
                    else { throw LibraryError.unsupported }
                }
                let records = try block["records"].map { try CollectionRecords($0) }
                guard records == nil || settings != nil else { throw LibraryError.unsupported }
                return CloudPart(id: key, editable: settings == nil, text: "", collection: settings, records: records)
            }
            guard ids.contains(blockID) || !assets.isEmpty else { throw LibraryError.unsupported }
        }
        // Only accept the exact file paths and block shapes generated by this client.
        guard Set(parts.compactMap(\.assetID)) == Set(assets.keys), json.isEqual(to: manifest) else { throw LibraryError.unsupported }
        if usesBlockEditor {
            for i in parts.indices where parts[i].assetID == nil {
                let file = url.appending(path: "text/\(parts[i].id).md")
                parts[i].text = try String(contentsOf: file, encoding: .utf8)
                if let records = parts[i].records, !records.matches(parts[i].text) {
                    // Preserve the metadata verbatim, but the external text takes precedence.
                    let part = parts[i]
                    parts[i] = CloudPart(id: part.id, editable: true, text: part.text, collection: part.collection, records: records)
                }
                guard parts[i].editable || parts[i].text.isEmpty || parts[i].records != nil else { throw LibraryError.unsupported }
            }
            refreshBody()
        } else {
            body = try String(contentsOf: url.appending(path: "text/\(blockID).md"), encoding: .utf8)
        }
        modified = try url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate ?? .distantPast
    }
}

/// The confirmation covers exactly this branch, including collapsed descendants.
/// Never enlarge it silently if a sync finishes while the alert is visible.
struct ManuscriptDeletion {
    private struct Version: Equatable {
        let parent: UUID?
        let revision: Int
        let cloud: [String: Int]
    }

    let root: Manuscript
    private var versions: [UUID: Version] = [:]
    var descendantCount: Int { versions.count - 1 }
    func contains(_ id: UUID) -> Bool { versions[id] != nil }

    init(_ root: Manuscript, in notes: [Manuscript]) {
        self.root = root
        let children = Dictionary(grouping: notes, by: \.parentID)
        var stack = [root]
        while let note = stack.popLast() {
            guard !contains(note.id) else { continue }
            versions[note.id] = Version(parent: note.parentID, revision: note.revision, cloud: note.cloudVersions)
            stack.append(contentsOf: children[note.id] ?? [])
        }
    }

    func validate(in notes: [Manuscript]) throws -> [Manuscript] {
        guard let current = notes.first(where: { $0.id == root.id && $0.remoteID == root.remoteID }),
              ManuscriptDeletion(current, in: notes).versions == versions else { throw LibraryError.conflict }
        return notes.filter { contains($0.id) }
    }
}

enum LibraryError: LocalizedError {
    case unsupported, tooLong, conflict, incompleteTree

    var errorDescription: String? {
        switch self {
        case .unsupported: AppLanguage.text("这篇文稿需要用支持其内容的客户端打开。")
        case .tooLong: AppLanguage.text("标题或正文过长，请缩短后再保存。")
        case .conflict: AppLanguage.text("文稿已更改，请重新打开。")
        case .incompleteTree: AppLanguage.text("有子文稿无法读取，未删除任何文稿。")
        }
    }
}

@MainActor @Observable
final class Library {
    private let directory: URL
    private var locations: [UUID: URL] = [:]
    private(set) var notes: [Manuscript] = []
    var problem: String?

    convenience init() {
        let directory: URL
        let support = URL.applicationSupportDirectory
        #if DEBUG
        // UI tests get their own library without clearing any existing documents.
        if let suite = ProcessInfo.processInfo.environment["NOMI_UI_LIBRARY"], let uuid = UUID(uuidString: suite) {
            directory = support.appending(path: "UITests/\(uuid.uuidString)")
        } else {
            directory = support.appending(path: "Manuscripts")
        }
        #else
        directory = support.appending(path: "Manuscripts")
        #endif
        self.init(directory: directory)
    }

    init(directory: URL) {
        self.directory = directory
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            try load(directory, parent: nil)
            notes.sort { $0.modified > $1.modified }
        } catch { problem = error.localizedDescription }
    }

    private func load(_ directory: URL, parent: UUID?) throws {
        let entries = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.isSymbolicLinkKey],
                                                                   options: .skipsHiddenFiles)
        for url in entries where url.pathExtension == "nomi" {
            do {
                guard try url.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true else { continue }
                var note = try Manuscript(package: url)
                guard locations[note.id] == nil else { throw LibraryError.unsupported }
                note.parentID = parent
                locations[note.id] = url
                notes.append(note)
                let children = url.appending(path: "children")
                if FileManager.default.fileExists(atPath: children.path),
                   try children.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true {
                    try load(children, parent: note.id)
                }
            } catch { problem = AppLanguage.text("部分文稿无法读取，原文件已保留。") }
        }
    }

    private func writeManifest(_ note: Manuscript, into package: FileWrapper) throws {
        let json = try JSONSerialization.data(withJSONObject: note.manifest, options: [.sortedKeys])
        if let old = package.fileWrappers?["document.json"] { package.removeFileWrapper(old) }
        package.addRegularFile(withContents: json, preferredFilename: "document.json")
    }

    // Commit the child and its parent's ordering together. Preserve sibling packages and attachments.
    private func updateChild(_ note: Manuscript, of parentID: UUID, package: FileWrapper?) throws {
        guard let index = notes.firstIndex(where: { $0.id == parentID }), let url = locations[parentID] else {
            throw LibraryError.conflict
        }
        var parent = notes[index]
        let wrapper = try FileWrapper(url: url)
        let children = wrapper.fileWrappers?["children"] ?? FileWrapper(directoryWithFileWrappers: [:])
        guard children.isDirectory else { throw LibraryError.unsupported }
        if wrapper.fileWrappers?["children"] == nil {
            children.preferredFilename = "children"
            wrapper.addFileWrapper(children)
        }
        if let package {
            guard children.fileWrappers?[note.fileName] == nil else { throw LibraryError.conflict }
            package.preferredFilename = note.fileName
            children.addFileWrapper(package)
            parent.childOrder.insert(note.noteID, at: 0)
        } else {
            guard let child = children.fileWrappers?[note.fileName] else { throw LibraryError.conflict }
            children.removeFileWrapper(child)
            parent.childOrder.removeAll { $0 == note.noteID }
        }
        try writeManifest(parent, into: wrapper)
        try wrapper.write(to: url, options: .atomic, originalContentsURL: url)
        notes[index] = parent
    }

    func attachmentData(_ file: ManuscriptAttachment, in id: UUID) throws -> Data {
        guard let root = locations[id], notes.first(where: { $0.id == id })?.assets[file.id] == file else {
            throw LibraryError.unsupported
        }
        let folder = root.appending(path: "assets")
        guard try folder.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true else { throw LibraryError.unsupported }
        return try file.read(folder.appending(component: file.packageName))
    }

    func save(_ draft: Manuscript) throws {
        var note = draft
        // A text-only package always has a canonical body file. Its original
        // block may have been replaced by a photo before more text was added.
        if note.usesBlockEditor, note.assets.isEmpty, !note.parts.contains(where: { $0.id == note.blockID }) {
            if let i = note.parts.firstIndex(where: { $0.editable && $0.collection == nil }) {
                note.parts[i] = CloudPart(id: note.blockID, editable: true, text: note.parts[i].text)
            } else {
                note.parts.insert(CloudPart(id: note.blockID, editable: true, text: ""), at: 0)
            }
        }
        if note.usesBlockEditor { note.refreshBody() }
        try note.collection?.validate()
        for part in note.parts { try part.collection?.validate() }
        note.title = note.title.trimmingCharacters(in: .whitespacesAndNewlines)
        if note.title.isEmpty { note.title = AppLanguage.text("无标题") }
        guard note.title.utf16.count <= 200, note.body.utf16.count <= 200_000 else { throw LibraryError.tooLong }
        let existing = notes.first { $0.id == draft.id }
        guard (existing?.revision ?? 0) == draft.revision else { throw LibraryError.conflict }
        try ManuscriptProperty.validate(note.properties)
        if let existing, existing.title == note.title && existing.body == note.body &&
            existing.properties == note.properties && existing.collection == note.collection &&
            existing.indexView == note.indexView && existing.packageParts == note.packageParts { return }
        note.revision += 1
        note.modified = Date()
        note.childOrder = existing?.childOrder ?? []
        let package: FileWrapper
        if let url = locations[note.id] { package = try FileWrapper(url: url) }
        else { package = FileWrapper(directoryWithFileWrappers: [:]) }
        try writeManifest(note, into: package)
        let text = package.fileWrappers?["text"] ?? FileWrapper(directoryWithFileWrappers: [:])
        guard text.isDirectory else { throw LibraryError.unsupported }
        if package.fileWrappers?["text"] == nil {
            text.preferredFilename = "text"
            package.addFileWrapper(text)
        }
        let live = Set(note.packageParts.map(\.id))
        for part in existing?.packageParts ?? [] where part.assetID == nil && !live.contains(part.id) {
            if let old = text.fileWrappers?[part.id + ".md"] { text.removeFileWrapper(old) }
        }
        for part in note.packageParts where part.assetID == nil {
            let file = part.id + ".md"
            if let old = text.fileWrappers?[file] { text.removeFileWrapper(old) }
            text.addRegularFile(withContents: Data(part.text.utf8), preferredFilename: file)
        }
        if let folder = package.fileWrappers?["assets"], let existing {
            // Different asset IDs can have the same content-addressed filename.
            let retained = Set(note.assets.values.map(\.packageName))
            for old in existing.assets.values where !retained.contains(old.packageName) {
                if let file = folder.fileWrappers?[old.packageName] { folder.removeFileWrapper(file) }
            }
        }
        if !note.pendingFiles.isEmpty {
            let folder = package.fileWrappers?["assets"] ?? FileWrapper(directoryWithFileWrappers: [:])
            guard folder.isDirectory else { throw LibraryError.unsupported }
            if package.fileWrappers?["assets"] == nil {
                folder.preferredFilename = "assets"
                package.addFileWrapper(folder)
            }
            for (id, data) in note.pendingFiles {
                guard let file = note.assets[id], data.count == file.bytes, ImportedFile.digest(data) == file.digest
                else { throw LibraryError.unsupported }
                if let old = folder.fileWrappers?[file.packageName] { folder.removeFileWrapper(old) }
                folder.addRegularFile(withContents: data, preferredFilename: file.packageName)
            }
            note.pendingFiles.removeAll()
        }
        if existing == nil, let parent = note.parentID {
            try updateChild(note, of: parent, package: package)
            locations[note.id] = locations[parent]?.appending(path: "children").appending(path: note.fileName)
        } else {
            let url = locations[note.id] ?? directory.appending(path: note.fileName)
            try package.write(to: url, options: .atomic, originalContentsURL: locations[note.id])
            locations[note.id] = url
        }
        notes.removeAll { $0.id == note.id }
        note.removedTextIDs.removeAll()
        note.removedImageIDs.removeAll()
        note.removedEmbedIDs.removeAll()
        notes.insert(note, at: 0)
    }

    func move(_ note: Manuscript, to parentID: UUID?) throws {
        guard let index = notes.firstIndex(where: { $0.id == note.id }),
              notes[index].parentID == note.parentID, notes[index].canMove(to: parentID, in: notes),
              let source = locations[note.id] else { throw LibraryError.conflict }
        let fm = FileManager.default
        let staging = directory.deletingLastPathComponent().appending(path: ".move-" + UUID().uuidString)
        defer { try? fm.removeItem(at: staging) }
        // Publish both parent manifests and the subtree in one directory replacement.
        try fm.copyItem(at: directory, to: staging)
        func staged(_ url: URL) -> URL {
            url.pathComponents.dropFirst(directory.pathComponents.count).reduce(staging) { $0.appending(path: $1) }
        }
        var updated = notes
        var destination = directory
        for id in [note.parentID, parentID].compactMap({ $0 }) {
            guard let i = updated.firstIndex(where: { $0.id == id }), let folder = locations[id] else {
                throw LibraryError.conflict
            }
            updated[i].childOrder.removeAll { $0 == note.noteID }
            if id == parentID {
                updated[i].childOrder.append(note.noteID)
                destination = folder.appending(path: "children")
                let children = staged(destination)
                if fm.fileExists(atPath: children.path) {
                    let attributes = try children.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
                    guard attributes.isDirectory == true, attributes.isSymbolicLink != true else { throw LibraryError.unsupported }
                } else {
                    try fm.createDirectory(at: children, withIntermediateDirectories: false)
                }
            }
            let manifest = try JSONSerialization.data(withJSONObject: updated[i].manifest, options: [.sortedKeys])
            try manifest.write(to: staged(folder).appending(path: "document.json"), options: .atomic)
        }
        destination.append(path: note.fileName)
        try fm.moveItem(at: staged(source), to: staged(destination))
        _ = try fm.replaceItemAt(directory, withItemAt: staging)
        for (id, url) in locations where url.pathComponents.starts(with: source.pathComponents) {
            locations[id] = url.pathComponents.dropFirst(source.pathComponents.count).reduce(destination) { $0.appending(path: $1) }
        }
        updated[index].parentID = parentID
        notes = updated
    }

    func delete(_ deletion: ManuscriptDeletion) throws {
        let branch = try deletion.validate(in: notes)
        let note = deletion.root
        guard let url = locations[note.id] else { throw LibraryError.conflict }
        // Loading may have skipped an unreadable child. Don't recursively erase unseen packages.
        let children = Dictionary(grouping: branch, by: \.parentID)
        let fm = FileManager.default
        for item in branch {
            guard let package = locations[item.id] else { throw LibraryError.conflict }
            let folder = package.appending(path: "children")
            let expected = Set((children[item.id] ?? []).map(\.fileName))
            if fm.fileExists(atPath: folder.path) {
                guard try folder.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true,
                      try Set(fm.contentsOfDirectory(atPath: folder.path)) == expected else {
                    throw LibraryError.incompleteTree
                }
            } else if !expected.isEmpty { throw LibraryError.conflict }
        }

        if let parent = note.parentID {
            try updateChild(note, of: parent, package: nil)
        } else {
            // Detach the entire package before cleanup so a partial removal can't leave a broken tree.
            let detached = directory.appending(path: ".deleted-" + UUID().uuidString)
            try fm.moveItem(at: url, to: detached)
            try? fm.removeItem(at: detached)
        }
        for item in branch { locations[item.id] = nil }
        notes.removeAll { deletion.contains($0.id) }
    }
}
