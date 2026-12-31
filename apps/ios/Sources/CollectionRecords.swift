import Foundation

/// Only ordinary collections own rows. Keep the original dictionaries so editing
/// one cell never re-encodes unrelated properties, column formats or extensions.
struct CollectionRecords: Equatable {
    let json: CloudJSON
    let fields: [ManuscriptProperty]
    let rows: [CloudJSON]
    let links: Set<String>
    let source: String
    var titleKey: String? { json["titleKey"] as? String }
    private var columns: [CloudJSON] { json["fields"] as? [CloudJSON] ?? [] }

    var groupableFields: [ManuscriptProperty] {
        zip(fields, columns).compactMap { field, column in
            let format = column["format"] as? String
            return format == "created" || format == "edited" ? nil : field
        }
    }

    static func == (lhs: Self, rhs: Self) -> Bool {
        (lhs.json as NSDictionary).isEqual(to: rhs.json)
    }

    static func validID(_ id: String) -> Bool {
        id.wholeMatch(of: /[a-zA-Z][a-zA-Z0-9_.-]{0,95}/) != nil &&
            !["constructor", "prototype", "__proto__"].contains(id)
    }

    private static let timestamp = Date.ISO8601FormatStyle(includingFractionalSeconds: true)

    init(_ raw: Any = ["fields": [], "rows": []] as [String: [CloudJSON]]) throws {
        guard let data = raw as? CloudJSON, let columns = data["fields"] as? [CloudJSON],
              let rows = data["rows"] as? [CloudJSON], rows.count <= 65_536,
              data["titleKey"] == nil || (data["titleKey"] as? String)?.utf16.count ?? 201 <= 200
        else { throw LibraryError.unsupported }
        let fields = try Self.properties(columns)
        let key = data["titleKey"] as? String ?? ""
        let headers = [key.isEmpty ? "Name" : key] + fields.map(\.key)
        var table = Self.line(headers) + "\n" + Self.line(headers.map { _ in "---" })
        var length = table.utf16.count
        var ids = Set<String>(), links = Set<String>()
        for row in rows {
            guard let id = row["id"] as? String, Self.validID(id), ids.insert(id).inserted else { throw LibraryError.unsupported }
            let text: String
            if let target = row["noteId"] as? String {
                guard Self.validID(target), links.insert(target).inserted, row["properties"] == nil,
                      row["title"] == nil else { throw LibraryError.unsupported }
                text = "[[" + target + "]]"
            } else {
                guard row["noteId"] == nil, let title = row["title"] as? String, title.utf16.count <= 200_000
                else { throw LibraryError.unsupported }
                for key in ["createdAt", "editedAt"] where row[key] != nil {
                    guard let stamp = row[key] as? String, stamp.utf8.count == 24, stamp.hasSuffix("Z"),
                          (try? Self.timestamp.parse(stamp)) != nil else { throw LibraryError.unsupported }
                }
                text = title
            }
            let values = try Self.properties(row["properties"])
            if length <= 200_000 {
                let cells = Dictionary(uniqueKeysWithValues: values.map { ($0.id, $0.values.joined(separator: ", ")) })
                let line = "\n" + Self.line([text] + fields.map { cells[$0.id] ?? "" })
                length += line.utf16.count
                if length <= 200_000 { table += line }
            }
        }
        self.json = data
        self.fields = fields
        self.rows = rows
        self.links = links
        source = length <= 200_000 ? table : ""
    }

    private static func properties(_ raw: Any?) throws -> [ManuscriptProperty] {
        let fields = try ManuscriptProperty.read(raw)
        guard fields.allSatisfy({ validID($0.id) }) else { throw LibraryError.unsupported }
        for column in raw as? [CloudJSON] ?? [] where column["format"] != nil {
            guard column["type"] as? String == "text", let format = column["format"] as? String,
                  ["number", "date", "time", "datetime", "created", "edited"].contains(format)
            else { throw LibraryError.unsupported }
        }
        return fields
    }

    // Mirrors recordSource in collection-records.ts, including the UTF-16 limit.
    private static func line(_ values: [String]) -> String {
        "| " + values.map {
            $0.replacingOccurrences(of: "\\", with: "\\\\", options: .literal)
                .replacingOccurrences(of: "|", with: "\\|", options: .literal)
                .replacingOccurrences(of: "\r\n", with: "\n", options: .literal)
                .replacingOccurrences(of: "\n", with: "<br>", options: .literal)
        }.joined(separator: " | ") + " |"
    }

    func matches(_ text: String) -> Bool { text.isEmpty || text.utf8.elementsEqual(source.utf8) }

    func row(_ id: String) -> CloudJSON? { rows.first { $0["id"] as? String == id } }

    var schema: ManuscriptProperties {
        var owner = Manuscript()
        owner.properties = fields
        return ManuscriptProperties(owner, in: [])
    }

    func changingColumn(_ field: ManuscriptProperty, remove: Bool = false) throws -> Self {
        var data = json, next = columns
        var column = field
        column.values = []
        if let i = fields.firstIndex(where: { $0.id == field.id }) {
            guard next[i]["format"] == nil else { throw LibraryError.unsupported }
            if remove {
                next.remove(at: i)
                data["rows"] = rows.map { row -> CloudJSON in
                    guard let cells = row["properties"] as? [CloudJSON] else { return row }
                    var updated = row
                    updated["properties"] = cells.filter { $0["id"] as? String != field.id }
                    return updated
                }
            } else {
                guard fields[i].type == field.type else { throw LibraryError.unsupported }
                next[i].merge(column.json) { _, new in new }
            }
        } else {
            guard !remove else { throw LibraryError.conflict }
            next.append(column.json)
        }
        data["fields"] = next
        return try Self(data)
    }

    func draft(id: String?, defaults: [ManuscriptProperty] = []) throws -> RecordDraft {
        var item = Manuscript(), owner = Manuscript()
        owner.properties = fields
        item.parentID = owner.id
        var raw: CloudJSON = [:]
        if let id {
            guard let row = row(id), let title = row["title"] as? String else { throw LibraryError.conflict }
            raw = row
            item.title = title
            item.properties = try Self.properties(row["properties"])
        } else {
            // A filter may refer to a system or formatted field that Duo cannot write.
            let editable = Set(zip(fields, columns).compactMap { $1["format"] == nil ? $0.id : nil })
            item.properties = defaults.filter { editable.contains($0.id) }
        }
        let resolved = ManuscriptProperties(item, in: [owner]).fields
        let byName = Dictionary(uniqueKeysWithValues: resolved.map { ($0.name, $0) })
        let cells = zip(fields, columns).compactMap { field, column -> ManuscriptProperty? in
            guard var cell = byName[field.name] else { return nil }
            let created = raw["createdAt"] as? String
            switch column["format"] as? String {
            case "created": cell.values = [cell.values.first ?? created].compactMap { $0 }
            case "edited": cell.values = [(raw["editedAt"] as? String) ?? cell.values.first ?? created].compactMap { $0 }
            default: break
            }
            return cell
        }
        let formatted = Set((columns + (raw["properties"] as? [CloudJSON] ?? []))
            .filter { $0["format"] != nil }.compactMap { $0["id"] as? String })
        let readOnly = Set(fields.compactMap { field -> String? in
            guard let cell = byName[field.name], formatted.contains(field.id) || formatted.contains(cell.id) else { return nil }
            return cell.id
        })
        return RecordDraft(id: id, title: item.title, cells: cells, readOnly: readOnly)
    }

    func applying(_ draft: RecordDraft, remove: Bool = false) throws -> Self {
        var data = json, next = rows
        let index = draft.id.flatMap { id in rows.firstIndex { $0["id"] as? String == id } }
        guard let original = try? self.draft(id: draft.id) else { throw LibraryError.conflict }
        if remove {
            guard let index else { throw LibraryError.conflict }
            next.remove(at: index)
        } else {
            if index != nil, original.title == draft.title, original.cells == draft.cells { return self }
            let now = Self.timestamp.format(Date())
            var row = index.map { rows[$0] } ?? ["id": "row." + UUID().uuidString.lowercased(), "createdAt": now]
            var cells = row["properties"] as? [CloudJSON] ?? []
            guard original.cells.map(\.id) == draft.cells.map(\.id) else { throw LibraryError.conflict }
            for (before, field) in zip(original.cells, draft.cells) where before.values != field.values {
                guard !original.readOnly.contains(field.id) else { throw LibraryError.unsupported }
                let snapshot = field.snapshot.json
                if let i = cells.firstIndex(where: { $0["id"] as? String == field.id }) {
                    for key in ["options", "optionMeta"] { cells[i][key] = nil }
                    cells[i].merge(snapshot) { _, new in new }
                } else { cells.append(snapshot) }
            }
            if !cells.isEmpty { row["properties"] = cells }
            row["title"] = draft.title
            row["editedAt"] = now
            if let index { next[index] = row } else { next.append(row) }
        }
        data["rows"] = next
        return try Self(data)
    }
}

struct RecordDraft {
    let id: String?
    var title: String
    var cells: [ManuscriptProperty]
    let readOnly: Set<String>
}

extension Manuscript {
    func records(for key: String) -> CollectionRecords? {
        parts.first { $0.id == key && !$0.editable }?.records
    }

    mutating func setRecords(_ records: CollectionRecords, for key: String) throws {
        guard let i = parts.firstIndex(where: { $0.id == key && !$0.editable && $0.records != nil && $0.collection != nil })
        else { throw LibraryError.conflict }
        parts[i].records = records
        parts[i].text = records.source
    }
}
