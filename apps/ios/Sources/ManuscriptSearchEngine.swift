import Foundation
import JavaScriptCore
import NaturalLanguage

struct SearchDocument: Equatable, Sendable {
    let id: UUID
    let title: String
    let sources: [String]

    init(_ note: Manuscript) {
        id = note.id
        title = note.title
        sources = note.usesBlockEditor ? note.parts.map(\.text) : [note.body]
    }
}

struct ManuscriptMatch: Identifiable, Sendable {
    let id: UUID
    let terms: [String]
    let snippet: String
    let body: Bool
    let block: Int
    let line: String

    init?(_ row: [String: Any]) {
        guard let value = row["id"] as? String, let uuid = UUID(uuidString: value) else { return nil }
        id = uuid
        terms = row["terms"] as? [String] ?? []
        snippet = row["snippet"] as? String ?? ""
        body = row["body"] as? Bool ?? false
        block = row["block"] as? Int ?? -1
        line = row["line"] as? String ?? ""
    }
}

// Keep the JS runtime, document snapshot and preferences on one serial executor.
// Untrusted note content is passed as values, never evaluated as JavaScript.
actor ManuscriptSearchEngine {
    enum Action: String { case visit, choose, read }
    private var snapshot: [SearchDocument]?
    private var space: String?
    private var api: JSValue?
    private let defaults = UserDefaults.standard

    private func runtime(for key: String) -> JSValue? {
        if space == key { return api }
        snapshot = nil
        space = key
        api = nil
        guard let url = Bundle.main.url(forResource: "manuscript-search", withExtension: "js"),
              let script = try? String(contentsOf: url, encoding: .utf8),
              let context = JSContext() else { return nil }
        context.evaluateScript(script)
        guard let module = context.objectForKeyedSubscript("manuscriptSearch"), !module.isUndefined else { return nil }
        module.invokeMethod("restore", withArguments: [defaults.string(forKey: key) ?? "[]"])
        api = module
        return module
    }

    func record(_ action: Action, in key: String, id: UUID, query: String = "", position: Int = 0) {
        guard let value = runtime(for: key)?.invokeMethod("record", withArguments: [
            action.rawValue, id.uuidString, query, position
        ]), value.isString else { return }
        defaults.set(value.toString(), forKey: key)
    }

    func matches(_ documents: [SearchDocument], in key: String, query: String, scope: String) -> [ManuscriptMatch] {
        guard !Task.isCancelled, let module = runtime(for: key) else { return [] }
        if snapshot != documents {
            let rows: [[String: Any]] = documents.map {
                ["id": $0.id.uuidString, "title": $0.title, "sources": $0.sources]
            }
            module.invokeMethod("update", withArguments: [rows])
            snapshot = documents
        }
        guard !Task.isCancelled,
              let rows = module.invokeMethod("search", withArguments: [query, scope])?.toArray() as? [[String: Any]]
        else { return [] }
        return rows.compactMap(ManuscriptMatch.init)
    }

    // This second pass must never replace the active library or its snapshot.
    func related(_ documents: [SearchDocument], in key: String, query: String, scope: String,
                 excluding literal: [ManuscriptMatch]) -> [ManuscriptMatch] {
        guard !Task.isCancelled, space == key, let api,
              let needle = api.invokeMethod("segmentationQuery", withArguments: [query])?.toString(),
              !needle.isEmpty, snapshot == documents else { return [] }
        let tokenizer = NLTokenizer(unit: .word)
        tokenizer.string = needle
        let words = tokenizer.tokens(for: needle.startIndex..<needle.endIndex).map { String(needle[$0]) }
        guard !Task.isCancelled, words.count >= 2,
              let rows = api.invokeMethod("related", withArguments: [
                needle, scope, words, literal.map { $0.id.uuidString }
              ])?.toArray() as? [[String: Any]] else { return [] }
        return rows.compactMap(ManuscriptMatch.init)
    }
}
