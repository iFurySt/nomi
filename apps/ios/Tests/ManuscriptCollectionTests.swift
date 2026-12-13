import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

final class ManuscriptCollectionTests: XCTestCase {
    private let state = ManuscriptProperty(id: "property.state", key: "状态", type: .select,
                                           options: ["草稿", "发布"], values: ["草稿"])
    private let tags = ManuscriptProperty(id: "property.tags", key: "领域", type: .multi,
                                         options: ["语言", "设计", "科学"], values: ["设计", "科学"])

    @MainActor func testIndexAndInlineSurviveReopenAndRemoval() throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let library = Library(directory: root)
        var parent = Manuscript(), child = Manuscript()
        parent.body = "Opening\n\n## Text"
        parent.properties = [state, tags]
        try parent.insertCollection(at: 0)
        try parent.insertCollection(at: 2)
        let key = parent.parts[0].id
        parent.indexView = key
        var config = CollectionSettings(active: "board")
        config.views[2] = .init(id: "board", layout: "board", name: "发布顺序", group: state.id,
                                sort: .init(field: "$title", descending: true),
                                filter: .init(field: tags.id, value: "科学"), hidden: [tags.id])
        try parent.configure(config, for: key)
        parent.collection = .init(active: "list")
        try library.save(parent)
        child.parentID = parent.id
        try library.save(child)
        let reopened = Library(directory: root)
        var updated = try XCTUnwrap(reopened.notes.first { $0.id == parent.id })
        XCTAssertEqual(updated.expandedCollection, key)
        XCTAssertEqual(updated.settings(for: key), config)
        XCTAssertEqual(updated.body, parent.body)
        try updated.removeCollection(key)
        XCTAssertNil(updated.expandedCollection)
        updated.parts[0].text = "Edited"
        try reopened.save(updated)
        let after = Library(directory: root)
        XCTAssertEqual(after.notes.count, 2)
        let saved = try XCTUnwrap(after.notes.first { $0.id == parent.id })
        XCTAssertEqual(saved.body, "Edited")
        XCTAssertEqual(saved.collection, parent.collection)
        XCTAssertEqual(saved.parts.last?.collection?.active, "table")
        var plain = saved
        try plain.removeCollection(try XCTUnwrap(saved.parts.last?.id))
        try after.save(plain)
        let final = Library(directory: root)
        var content = try XCTUnwrap(final.notes.first { $0.id == parent.id })
        let children = final.notes.filter { $0.parentID == content.id }
        XCTAssertEqual(children.map(\.id), [child.id])
        XCTAssertEqual(content.body, "Edited")
        XCTAssertTrue(content.collectionSource(children: children, locked: []).isEmpty)
        content.indexView = "children"
        XCTAssertEqual(content.collection, parent.collection)
        XCTAssertFalse(content.collectionSource(children: children, locked: []).isEmpty)
        XCTAssertThrowsError(try CollectionSettings.read(["active":"x", "views":[["id":"x","layout":"calendar"]]]))
    }

    func testCloudRoundTripAndStaleRemoval() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var note = Manuscript()
        note.body = "Before"
        note.properties = [state]
        _ = try replica.edit(note, original: nil)
        let original = try XCTUnwrap(replica.manuscripts().first)
        var draft = original
        try draft.insertCollection(at: 1)
        draft.indexView = draft.parts[1].id
        draft.collection = .init(active: "board")
        _ = try replica.edit(draft, original: original)
        let loaded = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(loaded.expandedCollection, draft.indexView)
        XCTAssertEqual(loaded.parts, draft.parts)
        XCTAssertEqual(loaded.collection, draft.collection)
        var changed = loaded
        let key = try XCTUnwrap(loaded.expandedCollection)
        try changed.configure(.init(active: "list"), for: key)
        _ = try replica.edit(changed, original: loaded)
        var stale = loaded
        try stale.removeCollection(key)
        XCTAssertThrowsError(try replica.edit(stale, original: loaded))
        let latest = try XCTUnwrap(replica.manuscripts().first)
        var clean = latest
        try clean.removeCollection(key)
        _ = try replica.edit(clean, original: latest)
        let after = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(after.body, "Before")
        XCTAssertNil(after.expandedCollection)
        XCTAssertEqual(after.properties, note.properties)
        XCTAssertEqual(after.parts.map(\.id), original.parts.map(\.id))
    }

    func testRemovalPreservesSharedBlockAndTextTakesPrecedence() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var note = Manuscript()
        try note.insertCollection(at: 0)
        let block = note.parts[0].id
        note.indexView = block
        _ = try replica.edit(note, original: nil)
        replica.records = Array(replica.visible.values)
        replica.pending = []
        replica.records.append(["kind": "order", "id": "other", "deleted": false, "data": ["blocks": [block]]])
        let original = try XCTUnwrap(replica.manuscripts().first)
        var changed = original
        try changed.removeCollection(block)
        _ = try replica.edit(changed, original: original)
        XCTAssertNotNil(replica.visible["block:" + block])

        replica.pending = []
        let index = try XCTUnwrap(replica.records.firstIndex { CloudReplica.key($0) == "block:" + block })
        var data = try XCTUnwrap(replica.records[index]["data"] as? CloudJSON)
        data["source"] = "Added by an older editor"
        replica.records[index]["data"] = data
        let recovered = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertNil(recovered.expandedCollection)
        XCTAssertEqual(recovered.parts.first?.text, "Added by an older editor")
        XCTAssertTrue(recovered.parts.first?.editable == true)
    }

    func testGroupChangesAndPrefill() throws {
        var parent = Manuscript(), child = Manuscript()
        parent.properties = [state, tags]
        child.parentID = parent.id
        child.properties = [tags]
        let schema = ManuscriptProperties(child, in: [parent, child])
        let moved = try schema.moving(child, by: tags, from: "设计", to: "语言")
        XCTAssertEqual(moved.properties.first?.values, ["科学", "语言"])
        XCTAssertThrowsError(try schema.moving(child, by: state, from: "草稿", to: "发布"))
        XCTAssertThrowsError(try schema.moving(child, by: state, from: "", to: "invalid"))
        let view = CollectionSettings.View(layout: "board", group: state.id, filter: .init(field: tags.id, value: "语言"))
        let values = try schema.initialValues(for: view, group: state.id, column: "发布")
        XCTAssertEqual(values.map(\.values), [["语言"], ["发布"]])
    }

    func testSavedIndexDoesNotAppendCollectionToBody() throws {
        var note = Manuscript()
        note.collection = .init(active: "board")
        XCTAssertTrue(note.collectionSource(children: [Manuscript()], locked: []).isEmpty)
        note.indexView = "children"
        XCTAssertFalse(note.collectionSource(children: [], locked: []).isEmpty)
        note.indexView = nil
        try note.insertCollection(at: 0)
        let payload = try JSONSerialization.jsonObject(with: Data(note.collectionSource(children: [], locked: []).utf8)) as? CloudJSON
        let settings = try XCTUnwrap(payload?["settings"] as? CloudJSON)
        XCTAssertEqual(Set(settings.keys), [note.parts[0].id])
        XCTAssertEqual(note.settings(for: "children")?.active, "board")
    }

    @MainActor func testDuoCollectionViews() async throws {
        var note = Manuscript(), child = Manuscript()
        note.title = "文章"
        note.body = "Original text"
        note.properties = [state, tags]
        note.indexView = "children"
        note.collection = .init(active: "board")
        child.title = "First article"
        child.parentID = note.id
        child.properties = [state, tags]
        var actions: [CloudJSON] = []
        let editor = ManuscriptEditor(draft: .constant(note), textRail: EdgeInsets(), nativeToolbar: true,
                                      editing: false, keyboardSession: nil, readOnly: false, caret: nil,
                                      children: [child], beginEditing: { _ in XCTFail("Unexpected body focus") },
                                      finishEditing: {}, toggleTask: { _, _ in }, editingChanged: { _, _ in },
                                      richUndo: { _, _, _ in }, richLayout: false, properties: note.properties,
                                      collectionAction: { actions.append($0) })
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: editor)
        window.isHidden = false
        defer { window.isHidden = true }
        func reader(in view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap { reader(in: $0) }.first
        }
        for _ in 0..<100 {
            try await Task.sleep(for: .milliseconds(100))
            guard let web = reader(in: window), web.bounds.width > 0,
                  (try? await web.evaluateJavaScript("document.querySelectorAll('.collection-lane').length") as? Int) == 2,
                  let width = try? await web.evaluateJavaScript("innerWidth") as? Double,
                  abs(width - web.bounds.width) <= 1
            else { continue }
            print("Duo collection viewport", window.bounds.size, scene.effectiveGeometry.interfaceOrientation.rawValue)
            let result = try await web.callAsyncJavaScript(#"""
                const q = s => document.querySelector(s);
                const fits = () => {
                  const box = q(".note-collection").getBoundingClientRect();
                  return box.width > 0 && box.left >= 0 && box.right <= innerWidth + 1 &&
                    document.documentElement.scrollWidth <= innerWidth + 1;
                };
                const checks = [fits(), !q("article"), !!q(".collection-card"), q(".note-fields").dataset.expanded === "false",
                  q(".collection-card").textContent.includes("科学"), !q('[data-lane="发布"] .collection-card')];
                q(".collection-card button").click();
                q(".collection-grip").click();
                await new Promise(resolve => setTimeout(resolve, 100));
                Array.from(document.querySelectorAll(".property-choices button")).find(b => b.textContent === "发布").click();
                q('[data-lane="发布"] .collection-create').click();
                const data = JSON.parse(source);
                delete data.expanded;
                data.settings.inline = data.settings.children;

                const blocks = [{key:"",source:"Original text",editable:true},{key:"inline",source:"",editable:false}];
                const render = (layout,locked=false) => {
                  data.settings.inline.active=layout;
                  window.showManuscript("Title", blocks, locked, fields, JSON.stringify(data));
                };
                window.showManuscript("Title", blocks.slice(0,1), false, fields, JSON.stringify(data));
                checks.push(!q(".note-collection"));
                render("table");
                checks.push(document.querySelectorAll(".note-collection").length === 1);
                checks.push(fits(), q("article").textContent.includes("Original text"), !!q(".note-collection tbody"));
                q(".note-collection tbody td:nth-child(2) button").click();
                render("list",true);
                checks.push(fits(), !!q(".collection-row"), !q(".collection-tools"), !q(".collection-create"));
                return checks;
                """#, arguments: ["fields": note.properties.map(\.json), "source": note.collectionSource(children: [child], locked: [])],
                in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 15))
            try await Task.sleep(for: .milliseconds(150))
            XCTAssertEqual(actions.compactMap { $0["action"] as? String }, ["open", "move", "create", "property"])
            XCTAssertEqual(actions.last?["field"] as? String, state.id)
            return
        }
        XCTFail("Collection did not render")
    }
}
