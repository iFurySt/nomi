import XCTest
@testable import NomiMobile

final class ManuscriptImportTests: XCTestCase {
    @MainActor func testLocalPackagesKeepOriginalsAndFollowingParagraphs() throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let library = Library(directory: root)
        var note = Manuscript()
        note.body = "前😀后"
        let photo = try ImportedFile(name: "photo.png", data: Data([1, 2]))
        let doc = try ImportedFile(name: "正文.txt", data: Data("Hello".utf8))
        let caret = try note.insert(.file(photo), at: .init(range: NSRange(location: 3, length: 0)))
        let tail = try note.insert(.file(doc), at: caret)
        _ = try note.insert(.text("OCR"), at: tail)
        try note.insertCollection(at: 4)
        try library.save(note)
        let reopened = Library(directory: root)
        var saved = try XCTUnwrap(reopened.notes.first)
        XCTAssertEqual(saved.parts.map(\.text), ["前😀", "photo.png", "正文.txt", "OCR后", ""])
        XCTAssertEqual(saved.parts, note.parts)
        XCTAssertTrue(saved.pendingFiles.isEmpty)
        XCTAssertTrue(saved.editImage(saved.parts[1].id, action: .caption("Caption")))
        try reopened.save(saved)
        let again = Library(directory: root)
        XCTAssertEqual(again.notes.first?.parts, saved.parts)
        for item in [photo, doc] {
            XCTAssertEqual(try again.attachmentData(item.file, in: note.id), item.data)
        }
        let path = root.appending(path: note.fileName + "/assets/" + doc.file.packageName)
        try Data("HELLO".utf8).write(to: path)
        XCTAssertThrowsError(try again.attachmentData(doc.file, in: note.id))
    }

    func testImageOccupiesOnlyTheChosenLine() throws {
        let photo = try ImportedFile(name: "p.png", data: Data([1]))
        for (source, expected) in [
            ("|", ["p.png"]),
            ("|\n后", ["p.png", "后"]),
            ("前\n|", ["前", "p.png"]),
            ("前😀\n|\n后", ["前😀", "p.png", "后"]),
            ("前\r\n \t| \r\n后", ["前", "p.png", "后"]),
            ("前\n|&nbsp;\n后", ["前", "p.png", "后"]),
            ("前\n\n|\n\n后", ["前\n", "p.png", "\n后"]),
            ("\n|\n", ["", "p.png", ""]),
            ("A | B", ["A ", "p.png", " B"])
        ] {
            var note = Manuscript()
            note.body = source.replacingOccurrences(of: "|", with: "")
            let offset = source.prefix { $0 != "|" }.utf16.count
            _ = try note.insert(.file(photo), at: .init(range: NSRange(location: offset, length: 0)))
            XCTAssertEqual(note.parts.map(\.text), expected, source)
        }
    }

    @MainActor func testImageOnlyPackageAndDeleteFollowingRow() throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let library = Library(directory: root)
        var note = Manuscript()
        note.title = "Photo"
        try library.save(note)
        note = try XCTUnwrap(library.notes.first)
        let photo = try ImportedFile(name: "p.png", data: Data([1]))
        let key = try note.insert(.file(photo), at: .init()).key
        try library.save(note)
        let reopened = Library(directory: root)
        var draft = try XCTUnwrap(reopened.notes.first)
        XCTAssertEqual(draft.parts.map(\.id), [key])
        let paragraph = "text." + UUID().uuidString.lowercased()
        XCTAssertTrue(draft.editImage(key, action: .insertParagraph(paragraph)))
        try reopened.save(draft)
        draft = try XCTUnwrap(reopened.notes.first)
        draft.parts[1].text = "正文"
        XCTAssertFalse(draft.editImage(key, action: .removeParagraph(paragraph)))
        draft.parts[1].text = "&nbsp;"
        XCTAssertFalse(draft.editImage(key, action: .removeParagraph("stale")))
        XCTAssertTrue(draft.editImage(key, action: .removeParagraph(paragraph)))
        try reopened.save(draft)
        let final = Library(directory: root)
        XCTAssertEqual(final.notes.first?.parts, note.parts)
        XCTAssertEqual(try final.attachmentData(photo.file, in: note.id), photo.data)
        let folder = root.appending(path: note.fileName + "/text")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), [])
    }

    func testSyncedImageReplacesBlankAndBackspaceRemovesOnlyFollowingRow() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var note = Manuscript()
        note.title = "Photo"
        _ = try replica.edit(note, original: nil)
        let original = try XCTUnwrap(replica.manuscripts().first)
        var draft = original
        let photo = try ImportedFile(name: "p.png", data: Data([1]))
        let key = try draft.insert(.file(photo), at: .init()).key
        let id = "text." + UUID().uuidString.lowercased()
        XCTAssertTrue(draft.editImage(key, action: .insertParagraph(id)))
        _ = try replica.edit(draft, original: original)
        let saved = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(saved.parts.map(\.id), [key, id])
        draft = saved
        draft.parts.removeLast()
        XCTAssertThrowsError(try replica.edit(draft, original: saved))
        draft = saved
        XCTAssertTrue(draft.editImage(key, action: .removeParagraph(id)))
        _ = try replica.edit(draft, original: saved)
        XCTAssertEqual(replica.manuscripts().first?.parts.map(\.id), [key])
        XCTAssertThrowsError(try replica.edit(draft, original: saved))
    }

    @MainActor func testDeleteResizedPhotoAndReopenLocalBody() throws {
        for followingText in [nil, "after"] {
            let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
            defer { try? FileManager.default.removeItem(at: root) }
            let library = Library(directory: root)
            var draft = Manuscript()
            let photo = try ImportedFile(name: "sample.png", data: Data([1,2,3]))
            let key = try draft.insert(.file(photo), at: .init()).key
            if let followingText {
                XCTAssertTrue(draft.editImage(key, action: .insertParagraph("text." + UUID().uuidString.lowercased())))
                draft.parts[1].text = followingText
            }
            XCTAssertFalse(draft.editImage(key, action: .resize(width: 9, neighbor: nil)))
            XCTAssertFalse(draft.editImage(key, action: .resize(width: .nan, neighbor: nil)))
            XCTAssertTrue(draft.editImage(key, action: .resize(width: 65, neighbor: nil)))
            let crop = try XCTUnwrap(ManuscriptImage.Crop(["left": 0.2, "top": 0, "right": 0.1, "bottom": 0.3]))
            XCTAssertTrue(draft.editImage(key, action: .crop(crop)))
            try library.save(draft)
            let reopened = Library(directory: root)
            var resized = try XCTUnwrap(reopened.notes.first)
            XCTAssertEqual(resized.parts.first?.embed?.photo?.imageWidth, 65)
            XCTAssertEqual(try reopened.attachmentData(photo.file, in: resized.id), photo.data)
            XCTAssertEqual(resized.parts.first?.embed?.photo?.crop, crop)
            XCTAssertTrue(resized.editImage(key, action: .crop(nil)))
            try reopened.save(resized)
            resized = try XCTUnwrap(Library(directory: root).notes.first)
            XCTAssertNil(resized.parts.first?.embed?.photo?.crop)
            XCTAssertEqual(try reopened.attachmentData(photo.file, in: resized.id), photo.data)
            XCTAssertTrue(resized.editImage(key, action: .delete))
            XCTAssertFalse(resized.editImage(key, action: .delete))
            try reopened.save(resized)
            let after = Library(directory: root)
            var note = try XCTUnwrap(after.notes.first)
            XCTAssertEqual(note.body, followingText ?? "")
            XCTAssertTrue(note.assets.isEmpty)
            note.body += "!"
            try after.save(note)
            XCTAssertEqual(Library(directory: root).notes.first?.body, (followingText ?? "") + "!")
        }
    }

    func testDeleteOnlyCloudPhotoRequiresExplicitAction() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var draft = Manuscript()
        let photo = try ImportedFile(name: "sample.png", data: Data([1,2,3]))
        let key = try draft.insert(.file(photo), at: .init()).key
        _ = try replica.edit(draft, original: nil)
        let saved = try XCTUnwrap(replica.manuscripts().first)
        var changed = saved
        changed.parts.removeAll()
        XCTAssertThrowsError(try replica.edit(changed, original: saved))
        changed = saved
        XCTAssertTrue(changed.editImage(key, action: .delete))
        _ = try replica.edit(changed, original: saved)
        let after = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(after.body, "")
        XCTAssertTrue(after.parts.first?.editable == true)
        XCTAssertNil(replica.visible["block:" + key])
        XCTAssertThrowsError(try replica.edit(changed, original: saved))
    }

    func testOfflineSplitRetainsIDsAndRejectsStaleEdits() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var note = Manuscript()
        note.body = "AB"
        _ = try replica.edit(note, original: nil)
        let original = try XCTUnwrap(replica.manuscripts().first)
        var draft = original
        draft.body = "ABC"
        let file = try ImportedFile(name: "meeting.m4a", data: Data([1, 2, 3]))
        _ = try draft.insert(.file(file), at: .init(range: NSRange(location: 1, length: 0)))
        _ = try replica.edit(draft, original: original)
        let loaded = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(loaded.parts.first?.id, original.parts.first?.id)
        XCTAssertEqual(loaded.parts.map(\.text), ["A", "meeting.m4a", "BC"])
        XCTAssertEqual(loaded.parts, draft.parts)
        XCTAssertThrowsError(try replica.edit(draft, original: original))
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let cache = root.appending(path: "library.json")
        try replica.persist(at: cache)
        XCTAssertEqual(try CloudReplica(at: cache).manuscripts().first?.parts, draft.parts)
    }

    func testInvalidSelectionAndOversizeDoNotModifyDraft() throws {
        var note = Manuscript()
        note.body = "😀"
        XCTAssertThrowsError(try note.insert(.text("scan"), at: .init(range: NSRange(location: 1, length: 0))))
        XCTAssertEqual(note.body, "😀")
        XCTAssertThrowsError(try ImportedFile(name: "big.mov", data: Data(count: ImportedFile.limit + 1)))
    }
}
