import Foundation

// Same wire format as packages/core/src/canvas/collection.ts. Ordinary rows are siblings of these settings on the block.
struct CollectionSettings: Codable, Equatable {
    struct View: Codable, Equatable, Identifiable {
        struct Sort: Codable, Equatable { var field: String; var descending: Bool }
        struct Filter: Codable, Equatable { var field: String; var value: String }
        var id = "view." + UUID().uuidString.lowercased()
        var layout: String
        var name: String?
        var group: String?
        var sort: Sort?
        var filter: Filter?
        var hidden: [String]?
    }
    var name: String?
    var active = "list"
    var views = ["list", "table", "board"].map { View(id: $0, layout: $0) }

    static func read(_ raw: Any?) throws -> Self? {
        guard let raw else { return nil }
        let value = try JSONDecoder().decode(Self.self, from: JSONSerialization.data(withJSONObject: raw, options: .fragmentsAllowed))
        try value.validate()
        // Do not silently strip extension fields when replacing a configuration.
        guard let dictionary = raw as? NSDictionary, dictionary.isEqual(to: value.json) else { throw LibraryError.unsupported }
        return value
    }

    func validate() throws {
        guard (name?.utf16.count ?? 0) <= 100, views.count <= 100, Set(views.map(\.id)).count == views.count,
              views.contains(where: { $0.id == active }) else { throw LibraryError.unsupported }
        for view in views {
            guard ["list", "table", "board"].contains(view.layout),
                  (view.name?.utf16.count ?? 0) <= 100, (view.filter?.value.utf16.count ?? 0) <= 10_000,
                  ([view.id, view.group, view.sort?.field == "$title" ? nil : view.sort?.field, view.filter?.field]
                    .compactMap { $0 } + (view.hidden ?? [])).allSatisfy(CollectionRecords.validID) else { throw LibraryError.unsupported }
        }
    }

    var json: CloudJSON {
        // Codable contains only strings, arrays and booleans.
        let data = try! JSONEncoder().encode(self)
        return try! JSONSerialization.jsonObject(with: data) as! CloudJSON
    }
}

extension Manuscript {
    var hasVisibleCollection: Bool { indexView == "children" || parts.contains { !$0.editable && $0.collection != nil } }
    var expandedCollection: String? {
        guard let indexView, indexView == "children" || parts.contains(where: { $0.id == indexView && !$0.editable && $0.collection != nil }) else { return nil }
        return indexView
    }
    func settings(for key: String) -> CollectionSettings? {
        if key == "children" { return collection ?? CollectionSettings() }
        return parts.first { $0.id == key && !$0.editable }?.collection
    }

    mutating func configure(_ settings: CollectionSettings, for key: String) throws {
        try settings.validate()
        if key == "children" { collection = settings }
        else if let i = parts.firstIndex(where: { $0.id == key && !$0.editable && $0.collection != nil }) {
            parts[i].collection = settings
        } else { throw LibraryError.conflict }
    }

    mutating func insertCollection(at index: Int, ordinary: Bool = false) throws {
        if !usesBlockEditor {
            if parts.isEmpty && remoteID == nil { parts = [CloudPart(id: blockID, editable: true, text: body)] }
            if !parts.isEmpty { parts[0].text = body }
        }
        guard (0...parts.count).contains(index) else { throw LibraryError.conflict }
        let id = "collection." + UUID().uuidString.lowercased()
        let records = ordinary ? try CollectionRecords() : nil
        let settings = ordinary ? CollectionSettings(active: "table", views: [.init(id: "table", layout: "table")])
                                : CollectionSettings(active: "table")
        parts.insert(CloudPart(id: id, editable: false, text: records?.source ?? "", collection: settings, records: records), at: index)
        usesBlockEditor = true
        refreshBody()
    }

    mutating func removeCollection(_ key: String) throws {
        guard let i = parts.firstIndex(where: { $0.id == key && !$0.editable && $0.collection != nil }) else { throw LibraryError.conflict }
        parts.remove(at: i)
        if indexView == key { indexView = nil }
        refreshBody()
        if parts.count == 1 && parts[0].editable && parts[0].collection == nil { usesBlockEditor = false }
    }

    mutating func refreshBody() {
        body = parts.filter { $0.editable || $0.collection == nil }.map(\.text).joined(separator: "\n\n")
    }

    var packageParts: [CloudPart] {
        usesBlockEditor ? parts : [CloudPart(id: blockID, editable: true, text: body)]
    }

    func writeCollectionMetadata(to entry: inout CloudJSON) {
        entry["collection"] = collection?.json
        entry["indexView"] = indexView
    }
}

extension Manuscript {
    func collectionSource(children: [Manuscript], locked: Set<UUID>, library: [Manuscript] = []) -> String {
        guard hasVisibleCollection else { return "" }
        var settings: CloudJSON = [:], records: CloudJSON = [:]
        var links = Set<String>()
        for part in parts where !part.editable {
            settings[part.id] = part.collection?.json
            if let data = part.records {
                records[part.id] = data.json
                links.formUnion(data.links)
            }
        }
        if indexView == "children" { settings["children"] = (collection ?? CollectionSettings()).json }
        let rows = children.map { child -> CloudJSON in
            var row: CloudJSON = ["id": child.id.uuidString, "parentId": "root", "title": child.title,
                                  "properties": child.properties.map(\.json), "locked": locked.contains(child.id) || !child.propertiesSupported]
            if let icon = child.icon { row.merge(icon.readerValue) { _, value in value } }
            return row
        }
        // Send only the live metadata of explicitly referenced notes in this library.
        var linked: [CloudJSON] = []
        if !links.isEmpty {
            for target in library.isEmpty ? children : library {
                guard (target.remoteID == nil) == (remoteID == nil) else { continue }
                let id = target.remoteID ?? target.noteID
                guard links.contains(id) else { continue }
                var row: CloudJSON = ["id": id, "title": target.title, "properties": target.properties.map(\.json)]
                row["createdAt"] = target.createdAt
                row["editedAt"] = target.editedAt
                if let icon = target.icon { row.merge(icon.readerValue) { _, value in value } }
                linked.append(row)
            }
        }
        var payload: CloudJSON = ["settings": settings, "children": rows, "records": records, "linked": linked]
        payload["expanded"] = expandedCollection
        guard let bytes = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]) else { return "" }
        return String(decoding: bytes, as: UTF8.self)
    }
}

extension ManuscriptProperty {
    mutating func moveValue(from: String, to: String) throws {
        guard from.isEmpty ? values.isEmpty : values.contains(from),
              to.isEmpty || type == .text || options.contains(to) else { throw LibraryError.conflict }
        let multiple = type == .multi
        values.removeAll { !multiple || $0 == from || $0 == to }
        if !to.isEmpty { values.append(to) }
    }
}

extension ManuscriptProperties {
    func moving(_ child: Manuscript, by column: ManuscriptProperty, from: String, to: String) throws -> Manuscript {
        guard var field = fields.first(where: { $0.name == column.name }) else { throw LibraryError.conflict }
        try field.moveValue(from: from, to: to)
        return try writing([field], to: child)
    }

    func initialValues(for view: CollectionSettings.View, group: String?, column: String?) throws -> [ManuscriptProperty] {
        var result: [ManuscriptProperty] = []
        if let filter = view.filter, !filter.value.isEmpty,
           var field = fields.first(where: { $0.id == filter.field }),
           field.type == .text || field.options.contains(filter.value) {
            field.values = [filter.value]
            result.append(field)
        }
        if let column {
            guard view.layout == "board", var field = fields.first(where: { $0.id == group }),
                  column.isEmpty || field.type == .text || field.options.contains(column) else { throw LibraryError.conflict }
            result.removeAll { $0.id == group }
            if !column.isEmpty {
                field.values = [column]
                result.append(field)
            }
        }
        return result
    }
}
