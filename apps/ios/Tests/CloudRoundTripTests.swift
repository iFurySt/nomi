import XCTest
@testable import NomiMobile

final class CloudRoundTripTests: XCTestCase {
    // Run with scripts/check-sync-package.mjs --mobile against its disposable server.
    @MainActor func testDesktopRoundTrip() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let raw = env["NOMI_SYNC_TEST_URL"], let password = env["NOMI_SYNC_TEST_PASSWORD"],
              let site = URL(string: raw), site.host == "127.0.0.1",
              UUID(uuidString: env["NOMI_UI_LIBRARY"] ?? "") != nil else { throw XCTSkip("需要隔离的同步服务") }
        let cloud = MobileCloud()
        XCTAssertNil(cloud.session)
        try await cloud.signIn(site: site, email: "test@example.invalid", password: password)
        await cloud.sync()
        let existing = try XCTUnwrap(cloud.notes.first { $0.title == "From Mac" }, cloud.message ?? "")
        let attachment = try XCTUnwrap(existing.parts.compactMap { part -> ManuscriptAttachment? in
            guard case .attachment(let file) = part.embed else { return nil }
            return file
        }.first)
        XCTAssertEqual(attachment.name, "reference.pdf")
        let original = try await cloud.attachmentData(attachment)
        let preview = try AttachmentFile(attachment, data: original)
        XCTAssertEqual(try Data(contentsOf: preview.url), original)
        let cached = try await cloud.attachmentData(attachment)
        XCTAssertEqual(cached, original)
        let pictures = existing.parts.compactMap { part -> ManuscriptImage? in
            guard case .image(let image) = part.embed else { return nil }
            return image
        }
        XCTAssertEqual(pictures.map(\.name), ["diagram.png", "diagram.svg"])
        for image in pictures {
            let original = try await cloud.canvasImage(id: image.id, digest: image.digest)
            XCTAssertEqual(original.mime, image.id == "asset.png" ? "image/png" : "image/svg+xml")
            let cached = try await cloud.canvasImage(id: image.id, digest: image.digest)
            XCTAssertEqual(cached.data, original.data)
        }
        var edit = existing
        XCTAssertTrue(edit.usesBlockEditor)
        XCTAssertEqual(existing.properties.map(\.values), [["Mac"], ["起草"], ["A"]])
        let stage = try XCTUnwrap(edit.properties.firstIndex { $0.id == "property.stage" })
        edit.properties[stage].values = ["完成"]
        XCTAssertEqual(existing.expandedCollection, "children")
        XCTAssertEqual(existing.collection?.views.first?.group, "property.stage")
        XCTAssertTrue(edit.moveImage("picture.svg", to: 2))
        XCTAssertTrue(edit.moveImage("picture.png", to: 2, beside: "picture.svg"))
        XCTAssertTrue(edit.editImage("picture.svg", action: .align("right")))
        XCTAssertTrue(edit.editImage("picture.png", action: .caption("Diagram on Duo")))
        let paragraph = "text." + UUID().uuidString.lowercased()
        XCTAssertTrue(edit.editImage("picture.png", action: .insertParagraph(paragraph)))
        let line = try XCTUnwrap(edit.parts.firstIndex { $0.id == paragraph })
        edit.parts[line].text = "After the images"
        try edit.insertCollection(at: 1)
        edit.indexView = edit.parts[1].id
        let trip = try XCTUnwrap(edit.records(for: "trip"))
        XCTAssertEqual(edit.settings(for: "trip")?.name, "行前准备")
        var ferry = try trip.draft(id: "ferry")
        XCTAssertEqual(ferry.title, "北堤 | 早班船\n07:10")
        ferry.title = "北堤 | 早班船\n08:40"
        var back = try trip.draft(id: nil)
        back.title = "返程"
        back.cells[0].values = ["东港"]
        try edit.setRecords(trip.applying(ferry).applying(back), for: "trip")
        edit.parts[0].text = "Edited on Duo"
        try cloud.save(edit, original: existing)
        var new = Manuscript()
        new.parentID = existing.id
        new.title = "From Duo"
        new.body = "Created on Duo"
        let schema = ManuscriptProperties(new, in: cloud.notes)
        XCTAssertEqual(schema.fields.map(\.values), [[], [], []])
        var tags = try XCTUnwrap(schema.fields.first { $0.type == .multi })
        tags.values = ["B", "A"]
        new = try schema.writing([tags], to: new)
        try cloud.save(new, original: nil)
        XCTAssertEqual(cloud.replica.pending.count, 2)
        // A second instance must be able to recover both queued operations and the session from disk.
        cloud.pause()
        let restarted = MobileCloud()
        XCTAssertEqual(restarted.replica.pending.count, 2)
        await restarted.sync()
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        for _ in 0..<(env["NOMI_SYNC_LARGE"] == "1" ? 225 : 30) {
            await restarted.sync()
            if restarted.notes.contains(where: { $0.body == "Edited on Mac" }) { break }
            try await Task.sleep(for: .milliseconds(400))
        }
        let received = try XCTUnwrap(restarted.notes.first { $0.body == "Edited on Mac" }, restarted.message ?? "")
        XCTAssertEqual(received.properties, [tags])
        var ack = received
        ack.title = "Duo received Mac edit"
        try restarted.save(ack, original: received)
        // The normal save debounce must publish this edit without a manual sync.
        for _ in 0..<40 {
            if restarted.replica.pending.isEmpty { break }
            try await Task.sleep(for: .milliseconds(250))
        }
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        // Peer updates this same block after observing the new title. Keep the old draft offline.
        let identity = try XCTUnwrap(restarted.session)
        let space = try XCTUnwrap(identity.spaceID)
        var peerCommitted = false
        for _ in 0..<(env["NOMI_SYNC_LARGE"] == "1" ? 225 : 60) {
            let snapshot = try await CloudAPI.request(site, "v1/spaces/\(space)/snapshot", token: identity.token) as? CloudJSON
            if (snapshot?["records"] as? [CloudJSON])?.contains(where: {
                ($0["data"] as? CloudJSON)?["source"] as? String == "Concurrent Mac edit"
            }) == true { peerCommitted = true; break }
            try await Task.sleep(for: .milliseconds(400))
        }
        XCTAssertTrue(peerCommitted)
        var concurrent = received
        concurrent.body = "Offline Duo edit"
        do {
            try restarted.save(concurrent, original: received)
            await restarted.sync()
            XCTAssertTrue(restarted.conflict, restarted.message ?? "")
            let local = Library()
            try await restarted.resolveKeepingCopies(in: local)
            XCTAssertTrue(local.notes.contains { $0.body == "Offline Duo edit" })
        } catch LibraryError.conflict {
            // A pull that wins the race rejects the stale editor before accepting its draft.
            XCTAssertEqual(concurrent.body, "Offline Duo edit")
        }
        await restarted.sync()
        XCTAssertTrue(restarted.notes.contains { $0.body == "Concurrent Mac edit" })
        let fresh = try XCTUnwrap(restarted.notes.first { $0.title == ack.title })
        var child = Manuscript()
        child.title = "Disposable subnote"
        child.parentID = fresh.id
        let childID = try restarted.save(child, original: nil)
        await restarted.sync()
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        let savedChild = try XCTUnwrap(restarted.notes.first { $0.id == childID })
        var withFile = savedChild
        let upload = try ImportedFile(name: "draft.txt", data: Data("From the editor".utf8))
        let importedBlockID = try withFile.insert(.file(upload), at: .init()).key
        XCTAssertEqual(withFile.parts.map(\.id), [importedBlockID])
        try restarted.save(withFile, original: savedChild)
        restarted.pause()
        let offline = try await restarted.attachmentData(upload.file)
        XCTAssertEqual(offline, upload.data)
        await restarted.sync()
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        let downloaded = try await CloudAPI.objectData(session: identity, space: space, digest: upload.file.digest, bytes: upload.data.count)
        XCTAssertEqual(downloaded, upload.data)
        XCTAssertEqual(restarted.notes.first { $0.id == childID }?.parts.map(\.id), [importedBlockID])
        let deletion = ManuscriptDeletion(fresh, in: restarted.notes)
        XCTAssertEqual(deletion.descendantCount, 1)
        try restarted.remove(deletion)
        XCTAssertFalse(restarted.notes.contains { $0.id == childID })
        await restarted.sync()
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        XCTAssertFalse(restarted.notes.contains { $0.remoteID == fresh.remoteID })
        // A peer edits the final line while the first line is still offline.
        var sample = Manuscript()
        sample.title = "Rebase"
        sample.body = "First\nMiddle\nLast"
        let sampleID = try restarted.save(sample, original: nil)
        await restarted.sync()
        let base = try XCTUnwrap(restarted.notes.first { $0.id == sampleID })
        let blockID = try XCTUnwrap(base.parts.first?.id)
        let row = try XCTUnwrap(restarted.replica.visible["block:" + blockID])
        var peer = try XCTUnwrap(row["data"] as? CloudJSON)
        peer["source"] = "First\nMiddle\nCloud"
        var draft = base
        draft.body = "Local\nMiddle\nLast"
        try restarted.save(draft, original: base)
        restarted.pause()
        let mutation: CloudJSON = ["kind": "block", "id": blockID, "data": peer, "deleted": false,
                                   "baseVersion": try XCTUnwrap(row["version"] as? Int)]
        _ = try await CloudAPI.request(site, "v1/spaces/\(space)/commit", token: identity.token, method: "POST",
                                       body: ["protocol": "nomi-sync/v1", "requestId": "request." + UUID().uuidString,
                                              "mutations": [mutation]])
        await restarted.sync()
        XCTAssertFalse(restarted.conflict)
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        let merged = try XCTUnwrap(restarted.notes.first { $0.id == sampleID })
        XCTAssertEqual(merged.body, "Local\nMiddle\nCloud")
        var left = merged
        left.body = "L1\nMiddle\nL2"
        let ancestor = try XCTUnwrap(restarted.replica.visible["block:" + blockID])
        try restarted.save(left, original: merged)
        restarted.pause()
        var right = try XCTUnwrap(ancestor["data"] as? CloudJSON)
        right["source"] = "R1\nMiddle\nR2"
        let overlap: CloudJSON = ["kind": "block", "id": blockID, "data": right, "deleted": false,
                                  "baseVersion": try XCTUnwrap(ancestor["version"] as? Int)]
        _ = try await CloudAPI.request(site, "v1/spaces/\(space)/commit", token: identity.token, method: "POST",
                                       body: ["protocol": "nomi-sync/v1", "requestId": "request." + UUID().uuidString,
                                              "mutations": [overlap]])
        await restarted.sync()
        XCTAssertTrue(restarted.conflict)
        let stale = try await restarted.loadReview()
        let stalePreview = try await stale.preview([["L1", "R2"]])
        XCTAssertEqual(stalePreview.replica.manuscripts().first { $0.id == sampleID }?.body, "L1\nMiddle\nR2")
        let before = try XCTUnwrap(restarted.notes.first { $0.id == sampleID })
        var later = before
        later.body = "L3\nMiddle\nL2"
        try restarted.save(later, original: before)
        restarted.pause()
        do {
            try await restarted.applyReview(stale, result: stalePreview)
            XCTFail("A newer offline save must invalidate this preview")
        } catch LibraryError.conflict {}
        XCTAssertEqual(restarted.notes.first { $0.id == sampleID }?.body, later.body)
        let current = try await restarted.loadReview()
        let checked = try await current.preview([["L3", "R2"]])
        try await restarted.applyReview(current, result: checked)
        XCTAssertFalse(restarted.conflict)
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        let final = try XCTUnwrap(restarted.notes.first { $0.id == sampleID })
        XCTAssertEqual(final.body, "L3\nMiddle\nR2")
        try restarted.remove(ManuscriptDeletion(final, in: restarted.notes))
        await restarted.sync()
        XCTAssertTrue(restarted.replica.pending.isEmpty, restarted.message ?? "")
        try await restarted.signOut()
        XCTAssertNil(try CredentialVault.load())
    }
}
