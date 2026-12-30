import Foundation
import JavaScriptCore

// Only packaged code is evaluated. Note content is always a JSON argument.
// Keep validation, diffing and serialization off the main actor.
actor CloudMerge {
    struct Result {
        var replica: CloudReplica
        let recovery: Data
    }

    struct Plan: Decodable, Identifiable {
        struct Piece: Decodable {
            let base: String
            let local: String?
            let remote: String?
        }
        let id: String
        let version: Int
        let baseVersion: Int
        let pieces: [Piece]
    }

    func plans(_ original: CloudReplica, onto fresh: CloudReplica) throws -> [Plan]? {
        struct Response: Decodable { let plans: [Plan] }
        guard let json = try invoke(original, fresh, ["review": true]) else { return nil }
        return try JSONDecoder().decode(Response.self, from: json).plans
    }

    private func invoke(_ original: CloudReplica, _ fresh: CloudReplica, _ options: CloudJSON) throws -> Data? {
        guard original.initialized, fresh.initialized, fresh.cursor >= original.cursor, fresh.pending.isEmpty,
              !original.pending.isEmpty,
              let url = Bundle.main.url(forResource: "manuscript-sync", withExtension: "js"),
              let context = JSContext() else { return nil }
        context.evaluateScript(try String(contentsOf: url, encoding: .utf8))
        let input: CloudJSON = ["base": original.records, "pending": original.pending, "remote": fresh.records]
        let data = try JSONSerialization.data(withJSONObject: input.merging(options) { old, _ in old })
        guard let api = context.objectForKeyedSubscript("manuscriptSync"), !api.isUndefined,
              let output = api.invokeMethod("rebase", withArguments: [String(decoding: data, as: UTF8.self)]),
              output.isString, let json = output.toString()?.data(using: .utf8),
              !json.isEmpty else { return nil }
        return json
    }

    func rebase(_ original: CloudReplica, onto fresh: CloudReplica, answers: [[String?]]? = nil) throws -> Result? {
        var options: CloudJSON = [:]
        if let answers { options["answers"] = answers }
        guard let json = try invoke(original, fresh, options),
              let value = try JSONSerialization.jsonObject(with: json) as? CloudJSON,
              let mutations = value["mutations"] as? [CloudJSON], let folded = value["folded"] as? [CloudJSON]
        else { return nil }
        var next = fresh
        next.enqueue(mutations)
        // Replaying several saves as one commit must fit the v1 wire limit.
        if let batch = next.pending.first, try JSONSerialization.data(withJSONObject: batch).count > 48 << 20 { return nil }
        var recovery: CloudJSON = ["pending": original.pending, "folded": folded]
        if answers != nil {
            let keys = Set(mutations.map(CloudReplica.key))
            recovery["remote"] = fresh.records.filter { keys.contains(CloudReplica.key($0)) }
        }
        return Result(replica: next, recovery: try JSONSerialization.data(withJSONObject: recovery))
    }
}
