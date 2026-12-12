import XCTest
@testable import NomiMobile

final class ManuscriptMoveTests: XCTestCase {
    func testNestedSidebarDepthSurvivesClosingAndReopeningParent() {
        let root = Manuscript(), sibling = Manuscript()
        var child = Manuscript(), grandchild = Manuscript()
        child.parentID = root.id
        grandchild.parentID = child.id
        let outline = ManuscriptOutline([root, child, grandchild, sibling])
        let closed = outline.visibleRows(expanded: [child.id])
        XCTAssertEqual(closed.map(\.id), [root.id, sibling.id])
        let open = outline.visibleRows(expanded: [root.id, child.id])
        XCTAssertEqual(open.map(\.id), [root.id, child.id, grandchild.id, sibling.id])
        XCTAssertEqual(open.map(\.leadingIndent), [0, 12, 24, 0])
    }

    func testOutlineUsesPackageOrderAndRetainsOrphanedBranches() {
        var root = Manuscript(), first = Manuscript(), second = Manuscript(), orphan = Manuscript()
        first.parentID = root.id
        second.parentID = root.id
        root.childOrder = [second.noteID, first.noteID]
        orphan.parentID = UUID()
        var cyclic = Manuscript()
        cyclic.parentID = cyclic.id
        let outline = ManuscriptOutline([first, root, orphan, second, cyclic])
        XCTAssertEqual(outline.children[root.id]?.map(\.id), [second.id, first.id])
        XCTAssertEqual(outline.visibleRows(expanded: []).map(\.id), [root.id, orphan.id, cyclic.id])
        XCTAssertEqual(outline.visibleRows(expanded: [root.id]).map(\.id), [root.id, second.id, first.id, orphan.id, cyclic.id])
        XCTAssertEqual(outline.ancestors(of: first.id), [root.id])
        XCTAssertNil(outline.children[cyclic.id])
    }

    @MainActor func testMoveLocalSubtreeAndReopen() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(directory: directory)
        func make(_ title: String, parent: Manuscript? = nil) throws -> Manuscript {
            var draft = Manuscript()
            draft.title = title
            draft.body = title + " body"
            draft.parentID = parent?.id
            try library.save(draft)
            return try XCTUnwrap(library.notes.first { $0.id == draft.id })
        }
        let first = try make("First")
        let second = try make("Second")
        let child = try make("Child", parent: first)
        let grandchild = try make("Grandchild", parent: child)
        XCTAssertThrowsError(try library.move(first, to: grandchild.id))
        try library.move(child, to: second.id)
        let moved = Library(directory: directory)
        XCTAssertNil(moved.problem)
        XCTAssertEqual(moved.notes.count, 4)
        XCTAssertEqual(moved.notes.first { $0.id == first.id }?.childOrder, [])
        XCTAssertEqual(moved.notes.first { $0.id == second.id }?.childOrder, [child.noteID])
        XCTAssertEqual(moved.notes.first { $0.id == grandchild.id }?.body, "Grandchild body")
        XCTAssertThrowsError(try library.move(child, to: nil))
        let current = try XCTUnwrap(library.notes.first { $0.id == child.id })
        try library.move(current, to: nil)
        var edit = grandchild
        edit.body = "After move"
        try library.save(edit)
        let reopened = Library(directory: directory)
        XCTAssertNil(reopened.problem)
        XCTAssertNil(reopened.notes.first { $0.id == child.id }?.parentID)
        XCTAssertEqual(reopened.notes.first { $0.id == grandchild.id }?.body, edit.body)
    }

    func testMoveCloudNoteQueuesParentAndOrderTogether() throws {
        var replica = CloudReplica()
        replica.initialized = true
        func make(_ title: String, parent: Manuscript? = nil) throws -> Manuscript {
            var draft = Manuscript()
            draft.title = title
            draft.parentID = parent?.id
            let id = try replica.edit(draft, original: nil)
            return try XCTUnwrap(replica.manuscripts().first { $0.remoteID == id })
        }
        let root = try make("Root")
        let child = try make("Child", parent: root)
        let target = try make("Target")
        let count = replica.pending.count
        XCTAssertThrowsError(try replica.move(root, to: child.id))
        try replica.move(root, to: target.id)
        XCTAssertEqual(replica.pending.count, count + 1)
        let mutations = try XCTUnwrap(replica.pending.last?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["kind"] as? String }, ["note", "document"])
        let moved = try XCTUnwrap(replica.manuscripts().first { $0.id == root.id })
        XCTAssertEqual(moved.parentID, target.id)
        XCTAssertEqual(replica.manuscripts().first { $0.id == child.id }?.parentID, root.id)
        try replica.move(moved, to: nil)
        XCTAssertNil(replica.manuscripts().first { $0.id == root.id }?.parentID)
    }

    @MainActor func testDeleteLocalBranchOnlyAfterConfirmingEntireTree() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(directory: directory)
        func make(_ title: String, under parent: Manuscript? = nil) throws -> Manuscript {
            var draft = Manuscript()
            draft.title = title
            draft.parentID = parent?.id
            try library.save(draft)
            return try XCTUnwrap(library.notes.first { $0.id == draft.id })
        }
        let root = try make("Root")
        let branch = try make("Branch", under: root)
        let sibling = try make("Keep", under: root)
        let child = try make("Child", under: branch)
        let stale = ManuscriptDeletion(branch, in: library.notes)
        let leaf = try make("Leaf", under: child)
        XCTAssertThrowsError(try library.delete(stale))
        let target = ManuscriptDeletion(branch, in: library.notes)
        XCTAssertEqual(target.descendantCount, 2)
        let unseen = directory.appending(path: "\(root.fileName)/children/\(branch.fileName)/children/\(child.fileName)/children/unreadable.nomi")
        try Data().write(to: unseen)
        XCTAssertThrowsError(try library.delete(target))
        XCTAssertEqual(library.notes.count, 5)
        try FileManager.default.removeItem(at: unseen)
        try library.delete(target)
        XCTAssertFalse(library.notes.contains { $0.id == leaf.id })
        let reopened = Library(directory: directory)
        XCTAssertNil(reopened.problem)
        XCTAssertEqual(Set(reopened.notes.map(\.id)), [root.id, sibling.id])
        let latest = try XCTUnwrap(reopened.notes.first { $0.id == root.id })
        XCTAssertEqual(latest.childOrder, [sibling.noteID])
        try reopened.delete(ManuscriptDeletion(latest, in: reopened.notes))
        XCTAssertTrue(Library(directory: directory).notes.isEmpty)
    }

    func testDeleteCloudBranchPreservesSharedBlocksAssetsAndUnrelatedEdges() throws {
        var replica = CloudReplica()
        replica.initialized = true
        func record(_ kind: String, _ id: String, _ data: CloudJSON) {
            replica.records.append(["kind": kind, "id": id, "version": 4, "deleted": false,
                                    "data": data.merging(["id": id]) { _, value in value }])
        }
        record("document", "doc", ["noteOrder": ["root", "child", "leaf", "other"]])
        record("note", "root", ["title": "Root"])
        record("note", "child", ["title": "Child", "parentId": "root"])
        record("note", "leaf", ["title": "Leaf", "parentId": "child"])
        record("note", "other", ["title": "Other", "icon": ["type": "image", "asset": "kept"]])
        record("order", "root", ["blocks": ["shared", "picture"]])
        record("order", "child", ["blocks": ["shared", "placed"]])
        record("order", "leaf", ["blocks": ["picture", "scene"]])
        record("order", "other", ["blocks": ["shared"]])
        record("block", "shared", ["type": "markdown", "source": "Shared"])
        record("block", "placed", ["type": "markdown", "source": "Still on board"])
        record("block", "picture", ["type": "image", "asset": "kept"])
        record("block", "scene", ["type": "canvas", "scene": ["assets": [["id": "gone"]]]])
        record("asset", "kept", ["sha256": "a"])
        record("asset", "gone", ["sha256": "b"])
        record("board", "board", [
            "placements": [["id": "a", "content": "leaf"], ["id": "b", "content": "placed"], ["id": "c", "content": "other"]],
            "connectors": [["from": ["placement": "b"], "to": ["placement": "a"]],
                           ["from": ["placement": "b"], "to": ["placement": "c"]]]
        ])
        let notes = replica.manuscripts()
        let deletion = ManuscriptDeletion(try XCTUnwrap(notes.first), in: notes)
        var changed = replica
        let index = try XCTUnwrap(changed.records.firstIndex { CloudReplica.key($0) == "block:scene" })
        changed.records[index]["version"] = 5
        XCTAssertThrowsError(try changed.remove(deletion))
        XCTAssertTrue(changed.pending.isEmpty)
        try replica.remove(deletion)
        XCTAssertEqual(replica.pending.count, 1)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(Set(mutations.map(CloudReplica.key)).count, mutations.count)
        XCTAssertTrue(mutations.allSatisfy { $0["baseVersion"] as? Int == 4 })
        let visible = replica.visible
        XCTAssertEqual(Set(visible.keys), ["document:doc", "board:board", "note:other", "order:other",
                                           "block:shared", "block:placed", "asset:kept"])
        let board = try XCTUnwrap(visible["board:board"]?["data"] as? CloudJSON)
        XCTAssertEqual((board["placements"] as? [CloudJSON])?.compactMap { $0["id"] as? String }, ["b", "c"])
        XCTAssertEqual((board["connectors"] as? [CloudJSON])?.count, 1)
        XCTAssertEqual(replica.manuscripts().map(\.title), ["Other"])
    }
}
