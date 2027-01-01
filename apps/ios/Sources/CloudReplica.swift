import Foundation

/// Server records are kept verbatim so a text edit cannot discard an unfamiliar block or field.
struct CloudReplica {
    var records: [CloudJSON] = []
    var pending: [CloudJSON] = []
    var cursor = 0
    var initialized = false

    init() {}
    init(at url: URL) throws {
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        let value = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? CloudJSON
        guard let records = value?["records"] as? [CloudJSON], let pending = value?["pending"] as? [CloudJSON],
              let cursor = value?["cursor"] as? Int, let initialized = value?["initialized"] as? Bool else { throw LibraryError.unsupported }
        self.records = records
        self.pending = pending
        self.cursor = cursor
        self.initialized = initialized
    }

    func persist(at url: URL) throws {
        let value: CloudJSON = ["records": records, "pending": pending, "cursor": cursor, "initialized": initialized]
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: value).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func key(_ r: CloudJSON) -> String { "\(r["kind"] ?? ""):\(r["id"] ?? "")" }

    var visible: [String: CloudJSON] {
        var map: [String: CloudJSON] = [:]
        for r in records where r["deleted"] as? Bool == false { map[Self.key(r)] = r }
        for group in pending {
            for var r in group["mutations"] as? [CloudJSON] ?? [] {
                r["version"] = (r["baseVersion"] as? Int ?? 0) + 1
                r["updatedAt"] = group["updatedAt"]
                map[Self.key(r)] = r["deleted"] as? Bool == true ? nil : r
            }
        }
        return map
    }

    func manuscripts() -> [Manuscript] { Self.manuscripts(in: visible) }

    func allowsPropertyImport(_ note: Manuscript) -> Bool {
        guard let id = note.remoteID, let block = note.parts.first?.id else { return false }
        let map = visible
        guard let data = map["block:" + block]?["data"] as? CloudJSON, data["type"] as? String == "markdown",
              data["collection"] == nil else { return false }
        return !Self.hasOtherReference(to: block, outside: id, in: map)
    }

    private static func hasOtherReference(to block: String, outside id: String, in map: [String: CloudJSON]) -> Bool {
        map.values.contains { row in
            guard let payload = row["data"] as? CloudJSON else { return false }
            switch row["kind"] as? String {
            case "order": return row["id"] as? String != id && (payload["blocks"] as? [String])?.contains(block) == true
            case "board": return (payload["placements"] as? [CloudJSON])?.contains { $0["content"] as? String == block } == true
            default: return false
            }
        }
    }

    static func manuscripts(in map: [String: CloudJSON]) -> [Manuscript] {
        guard let document = map.values.first(where: { $0["kind"] as? String == "document" }),
              let header = document["data"] as? CloudJSON,
              let noteOrder = header["noteOrder"] as? [String] else { return [] }
        let documentID = header["id"] as? String ?? document["id"] as? String
        // Resolve links against this snapshot only, including forward and cyclic links.
        // Never walk a target's body or add it to the parent's editable blocks.
        var targets: [String: (title: String, icon: ManuscriptIcon?, blocks: [String])] = [:]
        for id in noteOrder {
            guard let data = map["note:" + id]?["data"] as? CloudJSON,
                  let title = data["title"] as? String,
                  let order = map["order:" + id]?["data"] as? CloudJSON, let ids = order["blocks"] as? [String] else { continue }
            var resolved: ManuscriptIcon?
            if let icon = data["icon"] as? CloudJSON {
                switch icon["type"] as? String {
                case "emoji":
                    if let value = icon["value"] as? String, value.count == 1 { resolved = .emoji(value) }
                case "image":
                    if let id = icon["asset"] as? String, let asset = map["asset:" + id]?["data"] as? CloudJSON,
                       let digest = asset["sha256"] as? String { resolved = .image(asset: id, digest: digest) }
                default: break
                }
            }
            targets[id] = (title, resolved, ids)
        }
        let parser = ISO8601DateFormatter()
        parser.formatOptions.insert(.withFractionalSeconds)
        let wholeSeconds = ISO8601DateFormatter()
        return noteOrder.compactMap { id in
            guard let row = map["note:" + id], let data = row["data"] as? CloudJSON,
                  let target = targets[id] else { return nil }
            let ids = target.blocks
            var note = Manuscript(id: CloudAPI.identifier(id))
            note.remoteID = id
            note.createdAt = data["createdAt"] as? String
            note.editedAt = data["editedAt"] as? String
            note.parentID = (data["parentId"] as? String).map(CloudAPI.identifier)
            note.icon = target.icon
            note.title = target.title
            do { note.properties = try ManuscriptProperty.read(data["properties"]) }
            catch { note.propertiesSupported = false }
            do {
                note.collection = try CollectionSettings.read(data["collection"])
                note.indexView = data["indexView"] as? String
            } catch { note.collectionsSupported = false }
            note.revision = row["version"] as? Int ?? 1
            let keys = ["note:" + id, "order:" + id] + ids.map { "block:" + $0 }
            for key in keys { note.cloudVersions[key] = map[key]?["version"] as? Int }
            let times = keys.compactMap { map[$0]?["updatedAt"] as? String }
            if let stamp = times.max() { note.modified = parser.date(from: stamp) ?? wholeSeconds.date(from: stamp) ?? .distantPast }
            note.usesBlockEditor = ids.count > 1
            note.parts = ids.map { blockID in
                let block = map["block:" + blockID]?["data"] as? CloudJSON
                if block?["type"] as? String == "markdown", let source = block?["source"] as? String {
                    if let raw = block?["collection"] {
                        do {
                            let records = try block?["records"].map { try CollectionRecords($0) }
                            guard source.isEmpty || records?.matches(source) == true else {
                                return CloudPart(id: blockID, editable: true, text: source)
                            }
                            guard let settings = try CollectionSettings.read(raw) else { throw LibraryError.unsupported }
                            note.usesBlockEditor = true
                            return CloudPart(id: blockID, editable: false, text: source, collection: settings, records: records)
                        } catch {
                            note.usesBlockEditor = true
                            note.collectionsSupported = false
                            return CloudPart(id: blockID, editable: false, text: source.isEmpty ? AppLanguage.text("文稿集合") : source)
                        }
                    }
                    return CloudPart(id: blockID, editable: true, text: source)
                }
                note.usesBlockEditor = true
                if let block, block["type"] as? String == "note-reference" {
                    let sameDocument = documentID != nil && block["documentId"] as? String == documentID
                    let key = sameDocument ? block["noteId"] as? String : nil
                    let link = key.flatMap { targets[$0] }
                    let title = [link?.title, block["title"] as? String].compactMap { $0 }.first { !$0.isEmpty }
                    return CloudPart(id: blockID, editable: false, text: title ?? AppLanguage.text("无标题"),
                                     embed: .reference(target: link == nil ? nil : key, icon: link?.icon))
                }
                if let block, let type = block["type"] as? String, type == "interactive" || type == "canvas" {
                    let source: String
                    if type == "canvas" {
                        let bytes = try? JSONSerialization.data(withJSONObject: block, options: [.sortedKeys, .withoutEscapingSlashes])
                        source = bytes.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                    } else {
                        let program = block["program"] as? CloudJSON
                        source = program?.count == 1 ? program?["source"] as? String ?? "" : ""
                    }
                    let label = AppLanguage.text(type == "canvas" ? "画布" : "交互块")
                    return CloudPart(id: blockID, editable: false, text: "［\(label)］",
                                     embed: type == "canvas" ? .canvas(source) : .interactive(source))
                }
                if let block, let type = block["type"] as? String, type == "image" || type == "file",
                   let id = block["asset"] as? String, let asset = map["asset:" + id]?["data"] as? CloudJSON {
                    if let image = ManuscriptImage(id: id, asset: asset, caption: block["caption"] as? String,
                                                   file: type == "file", imageWidth: (block["imageWidth"] as? NSNumber)?.doubleValue,
                                                   imageAlign: block["imageAlign"] as? String, imageCrop: block["imageCrop"] as? CloudJSON,
                                                   listItem: block["imageListItem"] as? CloudJSON,
                                                   imageEdit: block["imageEdit"] as? CloudJSON) {
                        return CloudPart(id: blockID, editable: false, text: image.caption ?? image.name, embed: .image(image))
                    }
                    if type == "file", let file = ManuscriptAttachment(id: id, asset: asset) {
                        return CloudPart(id: blockID, editable: false, text: file.name, embed: .attachment(file))
                    }
                }
                let labels: [String: String.LocalizationValue] = ["image": "图片", "file": "附件"]
                let label = labels[block?["type"] as? String ?? ""] ?? "内容块"
                return CloudPart(id: blockID, editable: false, text: "［\(AppLanguage.text(label))］")
            }
            note.refreshBody()
            return note
        }
    }

    private func mutation(_ kind: String, _ id: String, _ data: CloudJSON?, in map: [String: CloudJSON]) -> CloudJSON {
        ["kind": kind, "id": id, "baseVersion": map[kind + ":" + id]?["version"] as? Int ?? 0,
         "deleted": data == nil, "data": data as Any? ?? NSNull()]
    }

    mutating func enqueue(_ changes: [CloudJSON]) {
        guard !changes.isEmpty else { return }
        pending.append(["protocol": "nomi-sync/v1", "requestId": "request." + UUID().uuidString,
                        "updatedAt": Date().ISO8601Format(), "mutations": changes])
    }

    /// Explicit saves become durable transactions before they are submitted.
    mutating func edit(_ draft: Manuscript, original: Manuscript?) throws -> String {
        guard initialized else { throw CloudFailure("文稿同步尚未就绪。") }
        let trimmed = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = trimmed.isEmpty ? AppLanguage.text("无标题") : trimmed
        guard title.utf16.count <= 200, draft.usesBlockEditor || draft.body.utf16.count <= 200_000,
              draft.parts.allSatisfy({ $0.text.utf16.count <= 200_000 }) else { throw LibraryError.tooLong }
        let map = visible
        var changes: [CloudJSON] = []
        func importedBlock(_ part: CloudPart) throws -> [CloudJSON] {
            guard let id = part.assetID, let file = draft.assets[id], let data = draft.pendingFiles[id],
                  let block = part.assetBlock, file.part(id: part.id, block: block) == part,
                  part.id.hasPrefix("block."), UUID(uuidString: String(part.id.dropFirst(6))) != nil,
                  map["asset:" + id] == nil, map["block:" + part.id] == nil,
                  data.count == file.bytes, ImportedFile.digest(data) == file.digest else { throw LibraryError.conflict }
            return [mutation("asset", id, file.metadata, in: map), mutation("block", part.id, block, in: map)]
        }
        if let original, let id = original.remoteID {
            guard let current = map["note:" + id],
                  var note = map["note:" + id]?["data"] as? CloudJSON,
                  var order = map["order:" + id]?["data"] as? CloudJSON,
                  let ids = order["blocks"] as? [String] else { throw LibraryError.conflict }
            let propertyEdit = original.properties != draft.properties
            let titleEdit = original.title != title && original.title != draft.title
            let configurationEdit = original.collection != draft.collection || original.indexView != draft.indexView
            if titleEdit || propertyEdit || configurationEdit {
                guard original.revision == current["version"] as? Int else { throw LibraryError.conflict }
                if titleEdit { note["title"] = title }
                if configurationEdit {
                    guard original.collectionsSupported else { throw LibraryError.unsupported }
                    try draft.collection?.validate()
                    draft.writeCollectionMetadata(to: &note)
                }
                if propertyEdit {
                    guard original.propertiesSupported else { throw LibraryError.unsupported }
                    try ManuscriptProperty.validate(draft.properties)
                    let old = (note["properties"] as? [CloudJSON] ?? []).reduce(into: [String: CloudJSON]()) {
                        if let id = $1["id"] as? String { $0[id] = $1 }
                    }
                    let rows = draft.properties.map { field in
                        var row = old[field.id] ?? [:]
                        row["options"] = nil
                        row["optionMeta"] = nil
                        return row.merging(field.json) { _, new in new }
                    }
                    note["properties"] = rows.isEmpty ? nil : rows
                }
                changes.append(mutation("note", id, note, in: map))
            }
            if draft.parts != original.parts {
                let previous = Dictionary(uniqueKeysWithValues: original.parts.map { ($0.id, $0) })
                let nextIDs = draft.parts.map(\.id)
                let previousIDs = original.parts.map(\.id)
                // Patch only changed presentation fields, keeping the original asset and its edit history.
                for part in draft.parts where part != previous[part.id] {
                    guard var old = previous[part.id], var image = old.embed?.photo else { continue }
                    let key = "block:" + part.id
                    guard let updated = part.embed?.photo else { throw LibraryError.conflict }
                    let cropChanged = image.crop != updated.crop
                    if cropChanged {
                        guard image.allowsLayout else { throw LibraryError.conflict }
                        image.crop = updated.crop
                    }
                    let captionChanged = image.caption != updated.caption
                    let layoutChanged = image.imageWidth != updated.imageWidth || image.imageAlign != updated.imageAlign || image.listItem != updated.listItem
                    if captionChanged {
                        guard image.allowsCaption, (updated.caption?.utf16.count ?? 0) <= 2000 else { throw LibraryError.conflict }
                        image.caption = updated.caption
                        old.text = image.caption ?? image.name
                    }
                    if layoutChanged {
                        guard image.allowsLayout, (10...100).contains(updated.imageWidth ?? 100),
                              ["left", "right", nil].contains(updated.imageAlign) else { throw LibraryError.conflict }
                        image.imageWidth = updated.imageWidth
                        image.imageAlign = updated.imageAlign
                        image.listItem = updated.listItem
                    }
                    old.embed = .image(image)
                    guard old == part,
                          ids == previousIDs, original.cloudVersions["order:" + id] == map["order:" + id]?["version"] as? Int,
                          original.cloudVersions[key] == map[key]?["version"] as? Int,
                          var block = map[key]?["data"] as? CloudJSON,
                          block["asset"] as? String == image.id else { throw LibraryError.conflict }
                    if layoutChanged {
                        block["imageWidth"] = image.imageWidth
                        block["imageAlign"] = image.imageAlign
                        block["imageListItem"] = image.listItem?.value
                    }
                    if cropChanged { block["imageCrop"] = image.crop?.value }
                    if captionChanged { block["caption"] = image.caption }
                    changes.append(mutation("block", part.id, block, in: map))
                }
                if nextIDs != previousIDs {
                    // New paragraphs get fresh IDs. Existing text and unknown blocks must keep their relative order.
                    let inserted = draft.parts.filter { previous[$0.id] == nil && $0.collection == nil }
                    for part in inserted {
                        if part.assetID != nil {
                            changes += try importedBlock(part)
                            continue
                        }
                        guard draft.usesBlockEditor, part.editable, part.embed == nil,
                              part.id.hasPrefix("text."), UUID(uuidString: String(part.id.dropFirst(5))) != nil,
                              map["block:" + part.id] == nil else { throw LibraryError.conflict }
                        changes.append(mutation("block", part.id, ["id": part.id, "type": "markdown", "source": part.text], in: map))
                    }
                    let newIDs = Set(inserted.map(\.id))
                    let imageIDs = Set(original.parts.compactMap { part -> String? in
                        if case .image = part.embed { return part.id }
                        return nil
                    })
                    let fixed: (CloudPart) -> Bool = { $0.collection == nil && !imageIDs.contains($0.id) }
                    let retained = Set(nextIDs)
                    guard original.cloudVersions["order:" + id] == map["order:" + id]?["version"] as? Int,
                          ids == previousIDs, retained.count == nextIDs.count,
                          original.parts.filter({ fixed($0) && !draft.removedTextIDs.contains($0.id) && !draft.removedEmbedIDs.contains($0.id) }).map(\.id) == draft.parts.filter({ fixed($0) && !newIDs.contains($0.id) }).map(\.id)
                    else { throw LibraryError.conflict }
                    order["blocks"] = nextIDs
                    changes.append(mutation("order", id, order, in: map))
                    for part in original.parts where !retained.contains(part.id) {
                        let key = "block:" + part.id
                        guard original.cloudVersions[key] == map[key]?["version"] as? Int else { throw LibraryError.conflict }
                        if let image = part.embed?.photo {
                            guard draft.removedImageIDs.contains(part.id),
                                  let block = map[key]?["data"] as? CloudJSON,
                                  block["type"] as? String == (image.allowsCaption ? "image" : "file"),
                                  block["asset"] as? String == image.id else { throw LibraryError.conflict }
                        } else if draft.removedEmbedIDs.contains(part.id) {
                            guard let block = map[key]?["data"] as? CloudJSON else { throw LibraryError.conflict }
                            switch part.embed {
                            case .attachment(let file) where block["type"] as? String == "file" && block["asset"] as? String == file.id: break
                            case .reference where block["type"] as? String == "note-reference": break
                            default: throw LibraryError.conflict
                            }
                        } else if part.collection == nil {
                            guard draft.removedTextIDs.contains(part.id), part.editable, part.embed == nil,
                                  let block = map[key]?["data"] as? CloudJSON, block["type"] as? String == "markdown",
                                  Set(block.keys).isSubset(of: ["id", "type", "source"])
                            else { throw LibraryError.conflict }
                        }
                        if !Self.hasOtherReference(to: part.id, outside: id, in: map) {
                            changes.append(mutation("block", part.id, nil, in: map))
                        }
                    }
                }
                for part in draft.parts {
                    guard let settings = part.collection, previous[part.id] != part else { continue }
                    guard !part.editable, part.records?.matches(part.text) ?? part.text.isEmpty,
                          previous[part.id] == nil || (previous[part.id]?.records == nil) == (part.records == nil)
                    else { throw LibraryError.unsupported }
                    try settings.validate()
                    let key = "block:" + part.id
                    guard original.cloudVersions[key] == map[key]?["version"] as? Int,
                          previous[part.id] == nil ? map[key] == nil : ids.contains(part.id) && previous[part.id]?.collection != nil
                    else { throw LibraryError.conflict }
                    var block = map[key]?["data"] as? CloudJSON ?? ["id": part.id, "type": "markdown", "source": ""]
                    block["collection"] = settings.json
                    block["records"] = part.records?.json
                    block["source"] = part.text
                    changes.append(mutation("block", part.id, block, in: map))
                }
            }
            if original.usesBlockEditor || draft.usesBlockEditor {
                let prior = Dictionary(uniqueKeysWithValues: original.parts.map { ($0.id, $0.text) })
                for part in draft.parts where part.editable && prior[part.id] != nil && prior[part.id] != part.text {
                    let key = "block:" + part.id
                    guard ids.contains(part.id), original.cloudVersions[key] == map[key]?["version"] as? Int,
                          var block = map[key]?["data"] as? CloudJSON, block["type"] as? String == "markdown" else {
                        throw LibraryError.conflict
                    }
                    block["source"] = part.text
                    changes.append(mutation("block", part.id, block, in: map))
                }
            } else if draft.body != original.body {
                guard original.cloudVersions["order:" + id] == map["order:" + id]?["version"] as? Int else { throw LibraryError.conflict }
                if let blockID = ids.first {
                    guard original.cloudVersions["block:" + blockID] == map["block:" + blockID]?["version"] as? Int,
                          var block = map["block:" + blockID]?["data"] as? CloudJSON else { throw LibraryError.conflict }
                    block["source"] = draft.body
                    changes.append(mutation("block", blockID, block, in: map))
                } else {
                    let blockID = "text." + UUID().uuidString
                    order["blocks"] = [blockID]
                    changes += [mutation("order", id, order, in: map),
                                mutation("block", blockID, ["id": blockID, "type": "markdown", "source": draft.body], in: map)]
                }
            }
            enqueue(changes)
            return id
        }
        let id = "note." + draft.id.uuidString.lowercased()
        guard map["note:" + id] == nil else { throw CloudFailure("这篇文稿已存在。") }
        var header: CloudJSON
        if let row = map.values.first(where: { $0["kind"] as? String == "document" }), let data = row["data"] as? CloudJSON {
            header = data
        } else {
            header = ["id": "document.home", "schema": "nomi-document-ir/draft-1", "title": AppLanguage.text("文稿"), "noteOrder": []]
            changes.append(mutation("board", "board.home", ["id": "board.home", "placements": [], "connectors": []], in: map))
        }
        guard let documentID = header["id"] as? String, var order = header["noteOrder"] as? [String] else { throw LibraryError.unsupported }
        var noteData: CloudJSON = ["id": id, "title": title]
        try draft.collection?.validate()
        draft.writeCollectionMetadata(to: &noteData)
        try ManuscriptProperty.validate(draft.properties)
        if !draft.properties.isEmpty { noteData["properties"] = draft.properties.map(\.json) }
        if let parent = draft.parentID {
            guard let remote = manuscripts().first(where: { $0.id == parent })?.remoteID,
                  let index = order.firstIndex(of: remote) else { throw LibraryError.conflict }
            noteData["parentId"] = remote
            order.insert(id, at: index + 1)
        } else {
            order.insert(id, at: 0)
        }
        header["noteOrder"] = order
        let parts = draft.packageParts
        changes += [mutation("document", documentID, header, in: map),
                    mutation("note", id, noteData, in: map),
                    mutation("order", id, ["id": id, "blocks": parts.map(\.id)], in: map)]
        for part in parts {
            if part.assetID != nil {
                changes += try importedBlock(part)
                continue
            }
            guard map["block:" + part.id] == nil, part.editable || part.collection != nil else { throw LibraryError.conflict }
            try part.collection?.validate()
            var data: CloudJSON = ["id": part.id, "type": "markdown", "source": part.text]
            data["collection"] = part.collection?.json
            data["records"] = part.records?.json
            changes.append(mutation("block", part.id, data, in: map))
        }
        enqueue(changes)
        return id
    }

    mutating func move(_ note: Manuscript, to parentID: UUID?) throws {
        let notes = manuscripts()
        let map = visible
        guard let id = note.remoteID, let current = notes.first(where: { $0.remoteID == id }),
              current.parentID == note.parentID, current.canMove(to: parentID, in: notes),
              var data = map["note:" + id]?["data"] as? CloudJSON,
              var header = map.values.first(where: { $0["kind"] as? String == "document" })?["data"] as? CloudJSON,
              let documentID = header["id"] as? String, var order = header["noteOrder"] as? [String] else {
            throw LibraryError.conflict
        }
        data["parentId"] = notes.first(where: { $0.id == parentID })?.remoteID
        order.removeAll { $0 == id }
        order.append(id)
        header["noteOrder"] = order
        enqueue([mutation("note", id, data, in: map), mutation("document", documentID, header, in: map)])
    }

    mutating func remove(_ deletion: ManuscriptDeletion) throws {
        let map = visible
        let branch = try deletion.validate(in: Self.manuscripts(in: map))
        let removed = Set(branch.compactMap(\.remoteID))
        guard removed.count == branch.count,
              var header = map.values.first(where: { $0["kind"] as? String == "document" })?["data"] as? CloudJSON,
              let documentID = header["id"] as? String, let ids = header["noteOrder"] as? [String],
              let boardRow = map.values.first(where: { $0["kind"] as? String == "board" }),
              let boardID = boardRow["id"] as? String, var board = boardRow["data"] as? CloudJSON,
              let placements = board["placements"] as? [CloudJSON] else { throw LibraryError.unsupported }

        header["noteOrder"] = ids.filter { !removed.contains($0) }
        var changes = [mutation("document", documentID, header, in: map)]
        var orphanBlocks = Set<String>()
        var retainedBlocks = Set<String>()
        for row in map.values {
            guard let id = row["id"] as? String, let data = row["data"] as? CloudJSON else { continue }
            switch row["kind"] as? String {
            case "note":
                if let parent = data["parentId"] as? String, removed.contains(parent), !removed.contains(id) {
                    throw LibraryError.incompleteTree
                }
            case "order":
                guard let blocks = data["blocks"] as? [String] else { throw LibraryError.unsupported }
                if removed.contains(id) { orphanBlocks.formUnion(blocks) }
                else { retainedBlocks.formUnion(blocks) }
            default: break
            }
        }

        // Match desktop delete_note: unlink note cards and their edges, but keep independently placed blocks.
        var detached = Set<String>()
        let remaining = try placements.filter { placement in
            guard let id = placement["id"] as? String, let content = placement["content"] as? String else {
                throw LibraryError.unsupported
            }
            if removed.contains(content) { detached.insert(id); return false }
            retainedBlocks.insert(content)
            return true
        }
        if !detached.isEmpty {
            board["placements"] = remaining
            if let connectors = board["connectors"] as? [CloudJSON] {
                board["connectors"] = connectors.filter { edge in
                    !["from", "to"].contains { side in
                        guard let id = (edge[side] as? CloudJSON)?["placement"] as? String else { return false }
                        return detached.contains(id)
                    }
                }
            }
            changes.append(mutation("board", boardID, board, in: map))
        }

        orphanBlocks.subtract(retainedBlocks)
        for id in ids where removed.contains(id) {
            changes.append(mutation("note", id, nil, in: map))
            changes.append(mutation("order", id, nil, in: map))
        }
        for id in orphanBlocks.sorted() { changes.append(mutation("block", id, nil, in: map)) }

        // Only remove asset records owned exclusively by deleted icons, files or embedded scenes.
        var candidates = Set<String>(), retained = Set<String>()
        for row in map.values {
            guard let kind = row["kind"] as? String, kind == "note" || kind == "block",
                  let id = row["id"] as? String, let data = row["data"] as? CloudJSON else { continue }
            if kind == "note" ? removed.contains(id) : orphanBlocks.contains(id) {
                Self.collectAssets(data, into: &candidates)
            } else {
                Self.collectAssets(data, into: &retained)
            }
        }
        for id in candidates.subtracting(retained).sorted() where map["asset:" + id] != nil {
            changes.append(mutation("asset", id, nil, in: map))
        }
        enqueue(changes)
    }

    private static func collectAssets(_ value: Any, into ids: inout Set<String>) {
        if let object = value as? CloudJSON {
            if let asset = object["asset"] as? String { ids.insert(asset) }
            if let scene = object["scene"] as? CloudJSON, let assets = scene["assets"] as? [CloudJSON] {
                ids.formUnion(assets.compactMap { $0["id"] as? String })
            }
            for child in object.values { collectAssets(child, into: &ids) }
        } else if let items = value as? [Any] {
            for child in items { collectAssets(child, into: &ids) }
        }
    }
}
