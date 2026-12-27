import Foundation

/// The on-disk and sync shapes match packages/core/src/canvas/note-properties.ts.
/// Only a multi-select serializes its value as an array.
struct ManuscriptProperty: Identifiable, Equatable {
    enum Kind: String, CaseIterable { case text, select, multi }
    var id = "property." + UUID().uuidString.lowercased()
    var key = ""
    var type: Kind = .text
    var options: [String] = []
    var values: [String] = []
    struct OptionMeta: Equatable, Codable {
        var id: String
        var tone: Int

        // Matches propertyTone in packages/core/src/canvas/note-properties.ts.
        static func tone(_ value: String, _ index: Int) -> Int {
            switch value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "draft", "草稿", "待办": 0
            case "in progress", "进行中": 1
            case "done", "完成", "已完成": 2
            case "cancelled", "canceled", "已取消": 3
            case "published", "已发布", "发布": 4
            default: max(0, index) % 5
            }
        }
    }
    var optionMeta: [OptionMeta]?
    var details: [OptionMeta] {
        optionMeta ?? options.enumerated().map { index, name in
            OptionMeta(id: "legacy:" + name, tone: OptionMeta.tone(name, index))
        }
    }
    mutating func addOption(_ name: String) {
        guard !name.isEmpty, !options.contains(name) else { return }
        optionMeta = details + [OptionMeta(id: "option." + UUID().uuidString.lowercased(), tone: OptionMeta.tone(name, options.count))]
        options.append(name)
    }
    mutating func updateOption(at index: Int, name: String, tone: Int) {
        guard options.indices.contains(index), !name.isEmpty, !options.indices.contains(where: { $0 != index && options[$0] == name }) else { return }
        var metadata = details
        metadata[index].tone = tone
        optionMeta = metadata
        values = values.map { $0 == options[index] ? name : $0 }
        options[index] = name
    }
    mutating func moveOption(from: Int, to: Int) {
        guard options.indices.contains(from), options.indices.contains(to), from != to else { return }
        var metadata = details
        let option = options.remove(at: from)
        let meta = metadata.remove(at: from)
        options.insert(option, at: to)
        metadata.insert(meta, at: to)
        optionMeta = metadata
    }
    mutating func deleteOption(at index: Int) {
        guard options.count > 1, options.indices.contains(index) else { return }
        optionMeta = details
        optionMeta?.remove(at: index)
        let removed = options.remove(at: index)
        values.removeAll { $0 == removed }
    }

    static func name(_ key: String) -> String {
        key.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping.lowercased()
    }
    var name: String { Self.name(key) }

    var json: CloudJSON {
        var data: CloudJSON = ["id": id, "key": key, "type": type.rawValue]
        if type == .multi { data["value"] = values }
        else { data["value"] = values.first ?? "" }
        if type != .text { data["options"] = options }
        if let optionMeta { data["optionMeta"] = optionMeta.map { ["id": $0.id, "tone": $0.tone] as CloudJSON } }
        return data
    }

    var snapshot: Self {
        var copy = self
        if type != .text {
            for name in values where !options.contains(name) {
                copy.options.append(name)
                copy.optionMeta?.append(OptionMeta(id: "retired:" + name, tone: OptionMeta.tone(name, -1)))
            }
        }
        return copy
    }

    static func read(_ raw: Any?) throws -> [Self] {
        guard let raw else { return [] }
        guard let rows = raw as? [CloudJSON] else { throw LibraryError.unsupported }
        let fields = try rows.map { row -> Self in
            guard let id = row["id"] as? String, let key = row["key"] as? String,
                  let kind = row["type"] as? String, let type = Kind(rawValue: kind) else {
                throw LibraryError.unsupported
            }
            let values: [String]
            if type == .multi, let list = row["value"] as? [String] { values = list }
            else if type != .multi, let value = row["value"] as? String { values = value.isEmpty ? [] : [value] }
            else { throw LibraryError.unsupported }
            let meta = try row["optionMeta"].map {
                try JSONDecoder().decode([OptionMeta].self, from: JSONSerialization.data(withJSONObject: $0, options: .fragmentsAllowed))
            }
            return Self(id: id, key: key, type: type, options: row["options"] as? [String] ?? [], values: values, optionMeta: meta)
        }
        try validate(fields)
        return fields
    }

    static func validate(_ fields: [Self]) throws {
        var ids = Set<String>(), names = Set<String>()
        guard fields.count <= 65_536 else { throw LibraryError.unsupported }
        for field in fields {
            if let meta = field.optionMeta {
                guard field.type != .text, meta.count == field.options.count,
                      Set(meta.map(\.id)).count == meta.count,
                      meta.allSatisfy({ !$0.id.isEmpty && $0.id.utf16.count <= 10008 && (0...9).contains($0.tone) })
                else { throw LibraryError.unsupported }
            }
            let choices = Set(field.options)
            guard !field.id.isEmpty, ids.insert(field.id).inserted,
                  !field.name.isEmpty, names.insert(field.name).inserted, field.key.utf16.count <= 200,
                  !field.key.contains(where: \.isNewline),
                  field.values.allSatisfy({ !$0.isEmpty && $0.utf16.count <= 10_000 }),
                  field.type == .multi || field.values.count <= 1,
                  Set(field.values).count == field.values.count,
                  field.type == .text ? field.options.isEmpty :
                    (!choices.isEmpty && choices.count == field.options.count && choices.count <= 65_536 &&
                     choices.isSuperset(of: field.values) && choices.allSatisfy {
                         !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
                         $0.utf16.count <= 10_000 && !$0.contains(where: \.isNewline)
                     })
            else { throw LibraryError.unsupported }
        }
    }
}

/// Resolve the current branch only. Never copy a parent's value into a child.
struct ManuscriptProperties: Equatable {
    private(set) var fields: [ManuscriptProperty] = []
    private(set) var inherited = Set<String>()
    private(set) var supported = true

    init(_ note: Manuscript, in notes: [Manuscript]) {
        var branch = [note], seen: Set<UUID> = [note.id]
        while let parent = branch.last?.parentID, seen.insert(parent).inserted,
              let ancestor = notes.first(where: { $0.id == parent }) {
            branch.append(ancestor)
        }
        var order: [String] = []
        var definitions: [String: ManuscriptProperty] = [:]
        var names: [String: String] = [:]
        for owner in branch.reversed() {
            if !owner.propertiesSupported { supported = false }
            let localNames = Set(owner.properties.map(\.name))
            for local in owner.properties {
                var field = definitions[local.id] ?? local
                if field.name != local.name && localNames.contains(field.name) {
                    names[field.name] = nil
                    inherited.remove(local.id)
                    field = local
                }
                if let shadowed = names[field.name], shadowed != field.id {
                    definitions[shadowed] = nil
                    inherited.remove(shadowed)
                    order.removeAll { $0 == shadowed }
                }
                names[field.name] = field.id
                if owner.id != note.id { inherited.insert(field.id) }
                var values = owner.id == note.id ? local.values : []
                if !values.isEmpty, let meta = field.optionMeta, local.type != .text {
                    let names = Dictionary(uniqueKeysWithValues: zip(meta.map(\.id), field.options))
                    let ids = Dictionary(uniqueKeysWithValues: zip(local.options, local.details.map(\.id)))
                    var seen = Set<String>()
                    values = values.map { value in ids[value].flatMap { names[$0] } ?? value }
                        .filter { seen.insert($0).inserted }
                }
                if values.count > 1 && field.type != .multi { field = local }
                field.values = values
                if definitions[field.id] == nil { order.append(field.id) }
                definitions[field.id] = field
            }
        }
        fields = order.compactMap { definitions[$0] }
    }

    func writing(_ changes: [ManuscriptProperty], to note: Manuscript, removing: String? = nil) throws -> Manuscript {
        guard supported else { throw LibraryError.unsupported }
        let resolved = Dictionary(uniqueKeysWithValues: fields.map { ($0.id, $0) })
        var result = note
        result.properties = note.properties.map { (resolved[$0.id] ?? $0).snapshot }
        for field in changes {
            if inherited.contains(field.id) && field.values.isEmpty {
                result.properties.removeAll { $0.id == field.id }
            } else if let i = result.properties.firstIndex(where: { $0.id == field.id }) {
                result.properties[i] = field.snapshot
            } else { result.properties.append(field.snapshot) }
        }
        if let removing { result.properties.removeAll { $0.id == removing } }
        try ManuscriptProperty.validate(result.properties)
        return result
    }
}

/// Only offer conversion on request, for an unshared leading Markdown block.
/// Keep the block ID and its other metadata, even if the entire text is moved.
struct PropertyImport {
    let fields: [ManuscriptProperty]
    let remainder: String

    init?(_ note: Manuscript, schema: ManuscriptProperties) {
        guard !note.usesBlockEditor || note.parts.first?.editable == true else { return nil }
        let source = note.usesBlockEditor ? note.parts[0].text : note.body
        var items: [ManuscriptProperty] = []
        var seen = Set<String>()
        let known = Dictionary(uniqueKeysWithValues: schema.fields.map { ($0.name, $0) })
        var cursor = source.startIndex
        while cursor < source.endIndex {
            let end = source[cursor...].firstIndex(where: \.isNewline) ?? source.endIndex
            let line = source[cursor..<end].trimmingCharacters(in: .whitespaces)
            if !line.isEmpty {
                guard let match = line.wholeMatch(of: #/^([^:：]{1,200})(?:：\s*|:\s+|:$)(.*)$/#) else { break }
                var key = String(match.1)
                if key.firstMatch(of: #/^(?:[-#>*+] |```|https?$)/#.ignoresCase()) != nil { break }
                if key.hasPrefix("**"), key.hasSuffix("**"), key.count > 4 { key = String(key.dropFirst(2).dropLast(2)) }
                key = key.trimmingCharacters(in: .whitespaces)
                let value = match.2.trimmingCharacters(in: .whitespaces)
                let name = ManuscriptProperty.name(key)
                var field = known[name] ?? ManuscriptProperty(key: key)
                guard !name.isEmpty, key.utf16.count <= 200, seen.insert(name).inserted,
                      field.values.isEmpty, value.utf16.count <= 10_000,
                      value.isEmpty || field.type == .text || field.options.contains(value) else { return nil }
                field.values = value.isEmpty ? [] : [value]
                items.append(field)
            }
            cursor = end == source.endIndex ? end : source.index(after: end)
        }
        guard !items.isEmpty else { return nil }
        fields = items
        remainder = String(source[cursor...])
    }

    func applying(to note: Manuscript, schema: ManuscriptProperties) throws -> Manuscript {
        var draft = try schema.writing(fields, to: note)
        if draft.usesBlockEditor { draft.parts[0].text = remainder }
        else { draft.body = remainder }
        return draft
    }
}
