import Foundation
import Observation

@MainActor @Observable
final class MobileCloud {
    private(set) var session: CloudSession?
    private(set) var replica = CloudReplica()
    private(set) var notes: [Manuscript] = []
    private(set) var spaces: [(id: String, name: String)] = []
    private(set) var busy = false
    private(set) var conflict = false
    var message: String?
    @ObservationIgnored private var visibleRecords: [String: CloudJSON] = [:]
    private var cache: URL?
    var attachmentScope: String { cache?.lastPathComponent ?? "offline" }
    private let objectCache = URLCache(memoryCapacity: 8 << 20, diskCapacity: 128 << 20,
                                      directory: URL.cachesDirectory.appending(path: "CanvasImages"))
    private var wake: Task<Void, Never>?

    init() {
        do {
            session = try CredentialVault.load()
            if let session, let space = session.spaceID { try load(session, space: space) }
        } catch { message = error.localizedDescription }
    }

    private func load(_ session: CloudSession, space: String) throws {
        let scope = CloudAPI.identifier("\(session.site.absoluteString)|\(session.userID)|\(space)")
        let file = URL.applicationSupportDirectory.appending(path: "Cloud/\(scope.uuidString).json")
        let saved = try CloudReplica(at: file)
        cache = file
        display(saved)
    }

    private func update(_ value: CloudReplica) throws {
        guard let cache else { throw CloudFailure("文稿同步尚未就绪。") }
        try value.persist(at: cache)
        display(value)
    }

    private func display(_ value: CloudReplica) {
        replica = value
        visibleRecords = value.visible
        notes = CloudReplica.manuscripts(in: visibleRecords)
    }

    func canvasImage(id: String, digest: String) async throws -> CanvasImage {
        try await canvasImage(id: id, digest: digest, preview: nil)
    }

    func canvasImage(id: String, digest: String, preview: [String: CloudJSON]?) async throws -> CanvasImage {
        guard let asset = (preview ?? visibleRecords)["asset:" + id]?["data"] as? CloudJSON,
              let mime = ManuscriptImage.mime(for: asset) else { throw LibraryError.unsupported }
        let data = try await objectData(id: id, digest: digest, preview: preview)
        return CanvasImage(data: data, mime: mime)
    }

    func attachmentData(_ file: ManuscriptAttachment) async throws -> Data {
        guard let asset = visibleRecords["asset:" + file.id]?["data"] as? CloudJSON,
              ManuscriptAttachment(id: file.id, asset: asset) == file else { throw LibraryError.unsupported }
        return try await objectData(id: file.id, digest: file.digest)
    }

    private func objectData(id: String, digest: String, preview: [String: CloudJSON]? = nil) async throws -> Data {
        guard let identity = session, let space = identity.spaceID, let cache,
              digest.count == 64, digest.range(of: #"^[0-9a-f]{64}$"#, options: .regularExpression) != nil,
              let asset = (preview ?? visibleRecords)["asset:" + id]?["data"] as? CloudJSON,
              asset["sha256"] as? String == digest, let bytes = asset["bytes"] as? Int,
              (0...20*1024*1024).contains(bytes) else { throw LibraryError.unsupported }
        let pending = Self.pendingURL(cache, id: id)
        if FileManager.default.fileExists(atPath: pending.path), let file = ManuscriptAttachment(id: id, asset: asset) {
            return try file.read(pending)
        }
        // Preserve existing image cache keys. No credentials are stored in the cache.
        let key = URLRequest(url: identity.site.appending(components: "canvas-image-cache", cache.lastPathComponent, digest))
        if let cached = objectCache.cachedResponse(for: key), cached.data.count == bytes { return cached.data }
        let data = try await CloudAPI.objectData(session: identity, space: space, digest: digest, bytes: bytes)
        try Task.checkCancellation()
        guard session?.sessionID == identity.sessionID, self.cache == cache,
              ((preview ?? visibleRecords)["asset:" + id]?["data"] as? CloudJSON)?["sha256"] as? String == digest
        else { throw CancellationError() }
        let response = URLResponse(url: key.url!, mimeType: nil, expectedContentLength: bytes, textEncodingName: nil)
        objectCache.storeCachedResponse(CachedURLResponse(response: response, data: data), for: key)
        return data
    }

    func signIn(site: URL, email: String, password: String) async throws {
        guard !busy, session == nil else { throw CloudFailure("登录正在进行。") }
        busy = true
        defer { busy = false }
        let result = try await CloudAPI.request(site, "auth/login", method: "POST", body: [
            "email": email.trimmingCharacters(in: .whitespacesAndNewlines), "password": password,
            "deviceId": CloudAPI.deviceID, "deviceName": "Nomi · iPhone"
        ]) as? CloudJSON
        try await accept(CloudAPI.identity(site: site, result: result))
    }

    func useProvider(_ provider: String, authorize: (String, String) async throws -> String) async throws {
        guard !busy else { throw CloudFailure("请稍后再试。") }
        busy = true
        defer { busy = false }
        let site = session?.site ?? CloudAPI.mobileSite
        let token = session?.token
        var body: CloudJSON = ["provider": provider, "deviceId": CloudAPI.deviceID]
        let start = try await CloudAPI.request(site, "auth/native/challenge", token: token, method: "POST", body: body) as? CloudJSON
        guard let nonce = start?["nonce"] as? String, let client = start?["clientId"] as? String else { throw LibraryError.unsupported }
        body["nonce"] = nonce
        body["idToken"] = try await authorize(nonce, client)
        let result = try await CloudAPI.request(site, "auth/native/exchange", token: token, method: "POST", body: body) as? CloudJSON
        if token == nil { try await accept(CloudAPI.identity(site: site, result: result)) }
        else if result?["linked"] as? Bool != true { throw LibraryError.unsupported }
    }

    private func accept(_ identity: CloudSession) async throws {
        try CredentialVault.save(identity)
        session = identity
        try await listSpaces()
    }

    func listSpaces() async throws {
        guard let session else { return }
        let result = try await CloudAPI.request(session.site, "v1/spaces", token: session.token)
        guard var list = result as? [CloudJSON] else { throw LibraryError.unsupported }
        if list.isEmpty {
            do {
                let created = try await CloudAPI.request(session.site, "v1/spaces?ifEmpty=1", token: session.token, method: "POST",
                                                         body: ["name": AppLanguage.text("我的文稿")])
                guard let space = created as? CloudJSON else { throw LibraryError.unsupported }
                list = [space]
            } catch LibraryError.conflict {
                let latest = try await CloudAPI.request(session.site, "v1/spaces", token: session.token)
                guard let spaces = latest as? [CloudJSON], !spaces.isEmpty else { throw LibraryError.unsupported }
                list = spaces
            }
        }
        spaces = try list.map {
            guard let id = $0["id"] as? String, let name = $0["name"] as? String else { throw LibraryError.unsupported }
            return (id, name)
        }
        if spaces.count == 1 { try bind(spaces[0].id) }
    }

    func bind(_ id: String) throws {
        guard var identity = session, identity.spaceID == nil, spaces.contains(where: { $0.id == id }) else { return }
        identity.spaceID = id
        try load(identity, space: id)
        try CredentialVault.save(identity)
        session = identity
        message = nil
    }

    func deleteAccount() async throws {
        guard !busy, let identity = session else { throw CloudFailure("请稍后再试。") }
        busy = true
        defer { busy = false }
        let remote = try await CloudAPI.request(identity.site, "v1/spaces", token: identity.token)
        guard let libraries = remote as? [CloudJSON] else { throw LibraryError.unsupported }
        let result = try await CloudAPI.request(identity.site, "v1/me", token: identity.token, method: "DELETE", body: ["confirm": "DELETE"])
        guard (result as? CloudJSON)?["deleted"] as? Bool == true else { throw LibraryError.unsupported }
        for library in libraries {
            if let space = library["id"] as? String {
                let scope = CloudAPI.identifier("\(identity.site.absoluteString)|\(identity.userID)|\(space)")
                let file = URL.applicationSupportDirectory.appending(path: "Cloud/\(scope.uuidString).json")
                for item in [file, file.deletingPathExtension()] where FileManager.default.fileExists(atPath: item.path) {
                    try FileManager.default.removeItem(at: item)
                }
            }
        }
        try clearSession()
    }

    func signOut() async throws {
        guard !busy, let identity = session else { return }
        try clearSession()
        _ = try? await CloudAPI.request(identity.site, "v1/sessions/" + identity.sessionID, token: identity.token, method: "DELETE")
    }

    private func clearSession() throws {
        try CredentialVault.save(nil)
        wake?.cancel()
        session = nil
        objectCache.removeAllCachedResponses()
        cache = nil
        display(CloudReplica())
        spaces = []
        conflict = false
        message = nil
    }

    // Scope by library and asset ID, so identical bytes in two pending transactions have independent lifetimes.
    static func pendingURL(_ cache: URL, id: String) -> URL {
        cache.deletingPathExtension().appending(component: CloudAPI.identifier(id).uuidString)
    }

    @discardableResult func save(_ draft: Manuscript, original: Manuscript?) throws -> UUID {
        var next = replica
        let id = try next.edit(draft, original: original)
        guard let cache else { throw LibraryError.unsupported }
        var staged: [URL] = []
        do {
            for (key, data) in draft.pendingFiles {
                let url = Self.pendingURL(cache, id: key)
                try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                staged.append(url)
            }
            try update(next)
        } catch {
            for url in staged { try? FileManager.default.removeItem(at: url) }
            throw error
        }
        schedule()
        return CloudAPI.identifier(id)
    }

    func move(_ note: Manuscript, to parentID: UUID?) throws {
        var next = replica
        try next.move(note, to: parentID)
        try update(next)
        schedule()
    }

    func remove(_ deletion: ManuscriptDeletion) throws {
        var next = replica
        try next.remove(deletion)
        try update(next)
        schedule()
    }

    func pause() { wake?.cancel() }

    private func schedule() {
        // Start after a quiet explicit save; the foreground sweep also bounds continuous work.
        wake?.cancel()
        wake = Task {
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            await sync()
        }
    }

    private func snapshot(_ identity: CloudSession, _ space: String) async throws -> CloudReplica {
        for attempt in 0..<3 {
            var result = CloudReplica()
            var seen = Set<String>()
            var query = URLComponents()
            query.queryItems = [URLQueryItem(name: "page", value: "1")]
            do {
                while true {
                    let path = "v1/spaces/\(space)/snapshot?" + (query.percentEncodedQuery ?? "")
                    let raw = try await CloudAPI.request(identity.site, path, token: identity.token) as? CloudJSON
                    guard raw?["protocol"] as? String == "nomi-sync/v1", let cursor = raw?["cursor"] as? Int,
                          cursor >= 0, !result.initialized || result.cursor == cursor,
                          let records = raw?["records"] as? [CloudJSON],
                          raw?["hasMore"] == nil || raw?["hasMore"] is Bool else { throw LibraryError.unsupported }
                    for record in records {
                        guard record["id"] is String, record["kind"] is String,
                              seen.insert(CloudReplica.key(record)).inserted else { throw LibraryError.unsupported }
                    }
                    result.initialized = true
                    result.cursor = cursor
                    result.records.append(contentsOf: records)
                    guard raw?["hasMore"] as? Bool == true else { return result }
                    guard let kind = records.last?["kind"] as? String, let id = records.last?["id"] as? String else {
                        throw LibraryError.unsupported
                    }
                    query.queryItems = [URLQueryItem(name: "page", value: "1"), URLQueryItem(name: "cursor", value: String(cursor)),
                                        URLQueryItem(name: "kind", value: kind), URLQueryItem(name: "id", value: id)]
                }
            } catch CloudHTTP.staleCursor where attempt < 2 { continue }
        }
        throw CloudHTTP.staleCursor
    }

    func sync() async {
        guard !busy, !conflict, let identity = session, let space = identity.spaceID, let cache else { return }
        busy = true
        defer { busy = false }
        do {
            var retries = 0
            while let batch = replica.pending.first {
                guard let mutations = batch["mutations"] as? [CloudJSON] else { throw LibraryError.unsupported }
                var uploaded: [URL] = []
                for mutation in mutations where mutation["kind"] as? String == "asset" && mutation["deleted"] as? Bool == false {
                    guard let id = mutation["id"] as? String, let asset = mutation["data"] as? CloudJSON,
                          let file = ManuscriptAttachment(id: id, asset: asset) else { throw LibraryError.unsupported }
                    let url = Self.pendingURL(cache, id: id)
                    let data = try file.read(url)
                    try await CloudAPI.upload(data, digest: file.digest, session: identity, space: space)
                    uploaded.append(url)
                }
                var wire = batch
                wire.removeValue(forKey: "updatedAt")
                let receipt: CloudJSON?
                do {
                    receipt = try await CloudAPI.request(identity.site, "v1/spaces/\(space)/commit",
                                                         token: identity.token, method: "POST", body: wire) as? CloudJSON
                } catch CloudHTTP.versionConflict {
                    guard retries < 2 else { throw LibraryError.conflict }
                    let fresh = try await snapshot(identity, space)
                    let original = replica
                    guard let result = try await CloudMerge().rebase(original, onto: fresh) else { throw LibraryError.conflict }
                    // Saves can append while JS is working. Never drop a newer transaction.
                    guard replica.pending.count == original.pending.count, self.cache == cache else { return }
                    try installMerge(result, cache: cache)
                    retries += 1
                    continue
                }
                guard let versions = receipt?["versions"] as? [CloudJSON],
                      versions.count == mutations.count, let sequence = receipt?["sequence"] as? Int, sequence > 0 else {
                    throw LibraryError.unsupported
                }
                // Receipt and dequeue are a single disk write. Only a pull advances the read cursor.
                var next = replica
                var base = Dictionary(next.records.map { (CloudReplica.key($0), $0) }, uniquingKeysWith: { _, last in last })
                let acknowledged = Dictionary(versions.map { (CloudReplica.key($0), $0) }, uniquingKeysWith: { _, last in last })
                for var mutation in mutations {
                    let key = CloudReplica.key(mutation)
                    guard let version = acknowledged[key]?["version"] as? Int,
                          let previous = mutation.removeValue(forKey: "baseVersion") as? Int,
                          version == previous + 1 || (version == previous && version > 0) else { throw LibraryError.unsupported }
                    if version >= (base[key]?["version"] as? Int ?? 0) {
                        mutation["version"] = version
                        mutation["updatedAt"] = batch["updatedAt"]
                        base[key] = mutation
                    }
                }
                next.records = Array(base.values)
                next.pending.removeFirst()
                try update(next)
                for url in uploaded { try? FileManager.default.removeItem(at: url) }
            }
            if !replica.initialized {
                let next = try await snapshot(identity, space)
                guard replica.pending.isEmpty else { return }
                try update(next)
            } else {
                try await pull(identity, space)
            }
            message = nil
        } catch LibraryError.conflict {
            conflict = true
            message = AppLanguage.text("另一台设备也修改了文稿，你的修改已保留。")
        } catch { message = error.localizedDescription }
    }

    private func pull(_ identity: CloudSession, _ space: String) async throws {
        var more = true
        while more {
            let page: CloudJSON?
            do {
                page = try await CloudAPI.request(identity.site, "v1/spaces/\(space)/changes?after=\(replica.cursor)&limit=50",
                                                  token: identity.token) as? CloudJSON
            } catch CloudHTTP.staleCursor {
                let next = try await snapshot(identity, space)
                guard replica.pending.isEmpty else { return }
                try update(next)
                return
            }
            guard page?["protocol"] as? String == "nomi-sync/v1", let cursor = page?["cursor"] as? Int,
                  let batches = page?["changes"] as? [CloudJSON], let hasMore = page?["hasMore"] as? Bool,
                  cursor == replica.cursor + batches.count, !hasMore || !batches.isEmpty else { throw LibraryError.unsupported }
            if batches.isEmpty || !replica.pending.isEmpty { return }
            var next = replica
            var records = Dictionary(next.records.map { (CloudReplica.key($0), $0) }, uniquingKeysWith: { _, last in last })
            for batch in batches {
                guard batch["sequence"] as? Int == next.cursor + 1, let updates = batch["records"] as? [CloudJSON] else { throw LibraryError.unsupported }
                for row in updates {
                    let key = CloudReplica.key(row)
                    guard let version = row["version"] as? Int else { throw LibraryError.unsupported }
                    if version >= (records[key]?["version"] as? Int ?? 0) { records[key] = row }
                }
                next.cursor += 1
            }
            next.records = Array(records.values)
            try update(next)
            more = hasMore
        }
    }

    private func installMerge(_ result: CloudMerge.Result, cache: URL) throws {
        let recovery = cache.deletingPathExtension().appending(path: "merge-\(UUID().uuidString).json")
        try FileManager.default.createDirectory(at: recovery.deletingLastPathComponent(), withIntermediateDirectories: true)
        try result.recovery.write(to: recovery, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        try update(result.replica)
    }

    struct Review: Identifiable {
        let id = UUID()
        let original: CloudReplica
        let fresh: CloudReplica
        let sessionID: String
        let plans: [CloudMerge.Plan]
        let notes: [Manuscript]

        func preview(_ answers: [[String?]]) async throws -> CloudMerge.Result {
            guard let result = try await CloudMerge().rebase(original, onto: fresh, answers: answers)
            else { throw LibraryError.conflict }
            return result
        }
    }

    private func matches(_ review: Review) -> Bool {
        conflict && session?.sessionID == review.sessionID && replica.cursor == review.original.cursor &&
            replica.pending.count == review.original.pending.count &&
            zip(replica.pending, review.original.pending).allSatisfy { a, b in
                guard let id = a["requestId"] as? String else { return false }
                return id == b["requestId"] as? String
            }
    }

    func loadReview() async throws -> Review {
        guard !busy, conflict, let identity = session, let space = identity.spaceID else { throw LibraryError.conflict }
        busy = true
        defer { busy = false }
        let original = replica
        let fresh = try await snapshot(identity, space)
        guard let plans = try await CloudMerge().plans(original, onto: fresh), !plans.isEmpty,
              plans.allSatisfy({ plan in notes.contains { $0.parts.contains { $0.id == plan.id } } })
        else { throw CloudFailure("无法逐段合并，请保留修改副本。") }
        let review = Review(original: original, fresh: fresh, sessionID: identity.sessionID, plans: plans, notes: notes)
        guard matches(review) else { throw LibraryError.conflict }
        return review
    }

    func applyReview(_ review: Review, result: CloudMerge.Result) async throws {
        guard !busy, matches(review), let identity = session, let space = identity.spaceID, let cache,
              result.replica.cursor == review.fresh.cursor else { throw LibraryError.conflict }
        busy = true
        do {
            let latest = try await snapshot(identity, space)
            guard matches(review), latest.cursor == review.fresh.cursor, self.cache == cache else { throw LibraryError.conflict }
            try installMerge(result, cache: cache)
            conflict = false
        } catch {
            busy = false
            throw error
        }
        busy = false
        await sync()
    }

    func resolveKeepingCopies(in library: Library) async throws {
        guard !busy, conflict, let identity = session, let space = identity.spaceID else { return }
        busy = true
        defer { busy = false }
        let fresh = try await snapshot(identity, space)
        guard let cache else { throw LibraryError.unsupported }
        try replica.persist(at: cache.deletingPathExtension().appendingPathExtension("conflict.json"))
        let keys = Set(replica.pending.flatMap { ($0["mutations"] as? [CloudJSON] ?? []).map(CloudReplica.key) })
        for note in notes where !keys.isDisjoint(with: note.cloudVersions.keys) {
            var copy = Manuscript()
            copy.title = note.title
            // A conflict copy must include originals that only exist on this device.
            var current = CloudPart(id: copy.blockID, editable: true, text: "")
            var text: [String] = []
            for part in note.parts {
                if let records = part.records {
                    current.text = text.joined(separator: "\n\n")
                    let key = "collection." + UUID().uuidString.lowercased()
                    copy.parts += [current, CloudPart(id: key, editable: false, text: part.text,
                                                     collection: part.collection, records: records)]
                    if note.indexView == part.id { copy.indexView = key }
                    current = CloudPart(id: "text." + UUID().uuidString.lowercased(), editable: true, text: "")
                    text.removeAll()
                    continue
                }
                guard part.collection == nil else { continue }
                guard let id = part.assetID, keys.contains("asset:" + id),
                      let raw = visibleRecords["asset:" + id]?["data"] as? CloudJSON,
                      let file = ManuscriptAttachment(id: id, asset: raw) else {
                    text.append(part.text)
                    continue
                }
                current.text = text.joined(separator: "\n\n")
                copy.parts += [current, part]
                copy.assets[id] = file
                copy.pendingFiles[id] = try file.read(Self.pendingURL(cache, id: id))
                current = CloudPart(id: "text." + UUID().uuidString.lowercased(), editable: true, text: "")
                text.removeAll()
            }
            if copy.parts.isEmpty { copy.body = note.body }
            else {
                current.text = text.joined(separator: "\n\n")
                copy.parts.append(current)
                copy.usesBlockEditor = true
            }
            copy.properties = ManuscriptProperties(note, in: notes).fields.map(\.snapshot)
            try library.save(copy)
        }
        try update(fresh)
        conflict = false
        message = nil
    }
}
