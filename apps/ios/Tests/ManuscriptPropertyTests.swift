import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

final class ManuscriptPropertyTests: XCTestCase {
    private let owner = ManuscriptProperty(id: "property.owner", key: "Owner", values: ["Alex"])
    private let state = ManuscriptProperty(id: "property.state", key: "状态", type: .select,
                                           options: ["待办", "完成"], values: ["待办"])
    private let tags = ManuscriptProperty(id: "property.tags", key: "领域", type: .multi,
                                          options: ["语言", "设计", "科学"], values: ["设计", "科学"])

    @MainActor func testLocalInheritanceAndMove() throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let library = Library(directory: root)
        var parent = Manuscript(), child = Manuscript(), leaf = Manuscript()
        parent.properties = [owner, state, tags]
        child.parentID = parent.id
        leaf.parentID = child.id
        try library.save(parent)
        try library.save(child)
        try library.save(leaf)
        leaf = try XCTUnwrap(library.notes.first { $0.id == leaf.id })
        let schema = ManuscriptProperties(leaf, in: library.notes)
        XCTAssertEqual(schema.fields.map(\.values), [[], [], []])
        XCTAssertEqual(schema.inherited, [owner.id, state.id, tags.id])
        try library.save(schema.writing([state, tags], to: leaf))
        let reopened = Library(directory: root)
        XCTAssertNil(reopened.problem)
        leaf = try XCTUnwrap(reopened.notes.first { $0.id == leaf.id })
        XCTAssertEqual(leaf.properties, [state, tags])
        parent = try XCTUnwrap(reopened.notes.first { $0.id == parent.id })
        parent.properties[1].key = "进度"
        parent.properties[1].options = ["完成"]
        parent.properties[1].values = []
        try reopened.save(parent)
        let updated = ManuscriptProperties(leaf, in: reopened.notes)
        XCTAssertEqual(updated.fields[1].key, "进度")
        XCTAssertEqual(updated.fields[1].values, ["待办"])
        XCTAssertEqual(updated.fields[1].options, ["完成"])
        let cleared = try updated.writing([parent.properties[1]], to: leaf)
        XCTAssertEqual(cleared.properties, [tags])
        try reopened.move(leaf, to: nil)
        let detached = try XCTUnwrap(Library(directory: root).notes.first { $0.id == leaf.id })
        XCTAssertEqual(ManuscriptProperties(detached, in: []).fields, [state, tags])
    }

    func testCloudPropertiesAreAtomicAndKeepUnknownMetadata() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var note = Manuscript()
        note.title = "Plan"
        note.body = "Owner: Alex\n\nBody"
        note.properties = [tags, state]
        let id = try replica.edit(note, original: nil)
        replica.records = Array(replica.visible.values)
        replica.pending = []
        let i = try XCTUnwrap(replica.records.firstIndex { CloudReplica.key($0) == "note:" + id })
        var data = try XCTUnwrap(replica.records[i]["data"] as? CloudJSON)
        data["icon"] = ["type":"emoji", "value":"📚"]
        var rows = try XCTUnwrap(data["properties"] as? [CloudJSON])
        rows[0]["future"] = 14
        data["properties"] = rows
        replica.records[i]["data"] = data
        let original = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(original.properties, [tags, state])
        XCTAssertTrue(replica.allowsPropertyImport(original))
        let schema = ManuscriptProperties(original, in: [original])
        let preview = try XCTUnwrap(PropertyImport(original, schema: schema))
        let draft = try preview.applying(to: original, schema: schema)
        _ = try replica.edit(draft, original: original)
        XCTAssertEqual(replica.pending.count, 1)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["kind"] as? String }, ["note","block"])
        let json = try XCTUnwrap(mutations[0]["data"] as? CloudJSON)
        let fields = try XCTUnwrap(json["properties"] as? [CloudJSON])
        XCTAssertEqual(fields[0]["future"] as? Int, 14)
        XCTAssertEqual(fields[0]["value"] as? [String], tags.values)
        XCTAssertEqual(fields[1]["value"] as? String, "待办")
        let persisted = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: persisted) }
        try replica.persist(at: persisted)
        var restored = try CloudReplica(at: persisted)
        let latest = try XCTUnwrap(restored.manuscripts().first)
        XCTAssertEqual(latest.icon, .emoji("📚"))
        XCTAssertEqual(latest.body, "Body")
        XCTAssertEqual(latest.properties.last?.values, ["Alex"])
        XCTAssertThrowsError(try restored.edit(draft, original: original))
        var empty = latest
        empty.properties = []
        _ = try restored.edit(empty, original: latest)
        let cleared = try XCTUnwrap(restored.visible["note:" + id]?["data"] as? CloudJSON)
        XCTAssertNil(cleared["properties"])
        replica.records.append(["kind":"order", "id":"other", "deleted": false,
                                "data":["blocks":[note.blockID]]])
        XCTAssertFalse(replica.allowsPropertyImport(original))
    }

    func testOptionIdentityFollowsRenameAndReorderAcrossSnapshots() throws {
        var field = tags
        field.updateOption(at: 1, name: "视觉", tone: 8)
        field.moveOption(from: 1, to: 0)
        field.addOption("阅读")
        XCTAssertEqual(field.values, ["视觉", "科学"])
        XCTAssertEqual(field.options, ["视觉", "语言", "科学", "阅读"])
        XCTAssertEqual(field.details[0].id, "legacy:设计")
        XCTAssertEqual(field.details.map(\.tone), [8, 0, 2, 3])
        XCTAssertEqual(try ManuscriptProperty.read([field.json]), [field])
        var parent = Manuscript(), child = Manuscript()
        parent.properties = [field]
        child.properties = [tags]
        child.parentID = parent.id
        let resolved = ManuscriptProperties(child, in: [parent, child])
        XCTAssertEqual(resolved.fields[0].values, ["视觉", "科学"])
        XCTAssertEqual(try resolved.writing([], to: child).properties.first, field)
        field.deleteOption(at: 0)
        XCTAssertEqual(field.values, ["科学"])
        XCTAssertEqual(field.details.count, 3)
        field.optionMeta?[0].tone = 99
        XCTAssertThrowsError(try ManuscriptProperty.read([field.json]))
    }

    func testRejectInvalidFieldsAndUnsafeImports() throws {
        XCTAssertThrowsError(try ManuscriptProperty.validate([owner, .init(key: " OWNER ")]))
        XCTAssertThrowsError(try ManuscriptProperty.validate([.init(key: "é"), .init(key: "e\u{301}")]))
        XCTAssertThrowsError(try ManuscriptProperty.validate([.init(key: "X", type: .select, options: ["x"], values: ["y"])]))
        XCTAssertThrowsError(try ManuscriptProperty.validate([.init(key: String(repeating: "📚", count: 101))]))
        var note = Manuscript()
        note.properties = [owner]
        for body in ["Owner: B", "a: 1\nA: 2", "https://example.org", "- Item: value", "```\nx: 2\n```"] {
            note.body = body
            XCTAssertNil(PropertyImport(note, schema: .init(note, in: [])), body)
        }
        note.body = "**中文**： 内容\r\n\r\n正文"
        let preview = try XCTUnwrap(PropertyImport(note, schema: .init(note, in: [])))
        XCTAssertEqual(preview.fields.first?.key, "中文")
        XCTAssertEqual(preview.remainder, "正文")
    }

    @MainActor func testTitleAndPropertyRowsInDuoViewport() async throws {
        var note = Manuscript()
        note.title = "研究计划"
        note.body = "研究问题与安排"
        note.properties = [owner, state, tags, .init(key: "备注")]
        var taps: [String] = []
        let editor = ManuscriptEditor(draft: .constant(note), textRail: EdgeInsets(), nativeToolbar: true,
                                      editing: false, keyboardSession: nil, readOnly: false, caret: nil,
                                      children: [], beginEditing: { _ in XCTFail("Unexpected body focus") },
                                      finishEditing: {}, toggleTask: { _, _ in }, editingChanged: { _, _ in },
                                      richUndo: { _, _, _ in }, richLayout: false, properties: note.properties,
                                      editProperty: { taps.append($1 ? "key:" + $0 : $0) })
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
            guard let web = reader(in: window),
                  (try? await web.evaluateJavaScript("document.querySelectorAll('.note-fields .field-row').length") as? Int) == 4
            else { continue }
            print("Duo property viewport", window.bounds.size, scene.effectiveGeometry.interfaceOrientation.rawValue)
            let result = try await web.callAsyncJavaScript(#"""
                const rows = Array.from(document.querySelectorAll('.note-fields .field-row'));
                const box = n => n.getBoundingClientRect();
                const title = document.querySelector('#title'), body = document.querySelector('article');
                const checks = [box(title).bottom <= box(rows[0]).top, box(rows.at(-1)).bottom <= box(body).top,
                  rows.every(n => box(n).height >= 44 && n.scrollWidth <= n.clientWidth + 1),
                  rows[1].textContent.includes("待办"), rows[2].querySelectorAll("[data-tone]").length === 2,
                  body.textContent.includes("研究问题")];
                const toggle = document.querySelector(".property-disclosure");
                const wait = () => new Promise(resolve => setTimeout(resolve, 80));
                checks.push(toggle.getAttribute("aria-expanded") === "false", box(toggle).width >= 44,
                  rows.every(row => Math.abs(box(row).top - box(rows[0]).top) < 1),
                  document.documentElement.scrollWidth <= innerWidth + 1);
                const add = document.querySelector(".field-add");
                const controlsLeft = box(add).left;
                const fonts = () => [...document.querySelectorAll(".field-name, .field-value, .field-empty, .property-chip")]
                  .map(el => getComputedStyle(el).fontSize).join(",");
                const compactFonts = fonts();
                const track = document.querySelector(".property-track");
                checks.push(box(add).width >= 44 && box(add).height >= 44,
                  rows.every(row => box(row.lastElementChild).left > box(row.firstElementChild).right),
                  box(track).right <= controlsLeft && box(add).right <= box(toggle).left);
                const firstLabel = rows[0].querySelector(".field-name span");
                const labelTop = box(firstLabel).top;
                track.scrollLeft = track.scrollWidth;
                checks.push(box(add).left === controlsLeft);
                const tags = rows[2].querySelector(".field-choices");
                checks.push(tags.dataset.extra === "1" && box(tags.lastElementChild).width === 0);
                toggle.click();
                await wait();
                checks.push(getComputedStyle(track).opacity === "1");
                await Promise.all(track.getAnimations().map(a => a.finished));
                checks.push(fonts() === compactFonts, box(add).left === controlsLeft, track.scrollWidth <= track.clientWidth + 1,
                  box(tags.lastElementChild).width > 0, toggle.getAttribute("aria-expanded") === "true",
                  box(rows[1]).top >= box(rows[0]).bottom, box(rows.at(-1)).bottom <= box(body).top,
                  box(rows[0]).height >= 36 && box(rows[0]).height < 44,
                  Math.abs(box(firstLabel).top - labelTop) < 1,
                  rows.every((row, i) => !i || box(row).top >= box(rows[i-1]).bottom));
                toggle.click();
                await wait();
                checks.push(getComputedStyle(track).opacity === "1");
                await Promise.all(track.getAnimations().map(a => a.finished));
                checks.push(toggle.getAttribute("aria-expanded") === "false", fonts() === compactFonts,
                  box(rows[0]).bottom <= box(track).bottom + 1);
                rows[0].querySelector(".field-name").click();
                rows[0].querySelector(".field-input").click();
                document.querySelector(".field-add").click();
                return checks;
                """#, arguments: [:], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 30))
            try await Task.sleep(for: .milliseconds(150))
            XCTAssertEqual(taps, ["key:" + owner.id, owner.id, ""])
            let locked = try await web.callAsyncJavaScript(#"""
                window.showManuscript("Title", [{key:"",source:"- [ ] todo",editable:true}], true, fields);
                const row = document.querySelector(".note-fields .field-row");
                row.querySelector(".field-name").click();
                row.querySelector(".field-input").click();
                return row.querySelectorAll("button:disabled").length === 2 && !document.querySelector(".field-add") && !!document.querySelector("article li");
                """#, arguments: ["fields": note.properties.map(\.json)], in: nil, contentWorld: .page)
            XCTAssertEqual(locked as? Bool, true)
            XCTAssertEqual(taps.count, 3)
            return
        }
        XCTFail("Property rows did not render")
    }
}
