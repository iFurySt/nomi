import CryptoKit
import PDFKit
import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

final class InteractiveManuscriptTests: XCTestCase {
    private func record(_ kind: String, _ id: String, _ data: CloudJSON) -> CloudJSON {
        ["kind": kind, "id": id, "data": data, "version": 1, "deleted": false]
    }

    private func library() throws -> CloudReplica {
        let names = ["wave", "temperature", "bpe-guided"]
        let ids = ["intro"] + names + ["invalid", "missing", "end"]
        var replica = CloudReplica()
        replica.initialized = true
        replica.records = [record("document", "library", ["noteOrder": ["lesson"]]),
                           record("note", "lesson", ["title": "Lesson"]),
                           record("order", "lesson", ["blocks": ids]),
                           record("block", "intro", ["type": "markdown", "source": "Introduction"]),
                           record("block", "end", ["type": "markdown", "source": "Conclusion"]),
                           record("block", "invalid", ["type": "interactive", "program": ["schema": "unknown"]]),
                           record("block", "missing", ["type": "interactive"])]
        for name in names {
            let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "json"))
            let definition = try JSONSerialization.jsonObject(with: Data(contentsOf: url))
            replica.records.append(record("block", name, ["type": "interactive", "program": definition]))
        }
        return replica
    }

    func testEditingAdjacentTextPreservesAllDefinitions() throws {
        var replica = try library()
        let original = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertTrue(ManuscriptPreview.needed(for: original))
        var note = original
        note.parts[0].text += "!"
        _ = try replica.edit(note, original: original)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["id"] as? String }, ["intro"])
        let updated = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(updated.parts.compactMap(\.embed), original.parts.compactMap(\.embed))
        XCTAssertEqual(updated.parts.compactMap(\.embed).count, 5)
    }

    private func referenceLibrary() -> CloudReplica {
        let titles = ["城市散步", "Reading list", "拍摄计划", "Research", "旅行手记", "食谱", "音乐", "Gallery", "设计", "随想", "工作记录", "存档"]
        let icons = ["🌇", "📚", "🎥", "🧑‍🔬", "🚆", "🍎", "🎵", "📷", "🎨"]
        let ids = titles.indices.map { "note-\($0)" }
        let links = ids.map { "link-\($0)" }
        var replica = CloudReplica()
        replica.initialized = true
        replica.records = [
            record("document", "library", ["id": "library", "noteOrder": ["root"] + ids]),
            record("note", "root", ["title": "工作台"]),
            record("order", "root", ["blocks": ["intro"] + links + ["missing", "foreign", "end"]]),
            record("block", "intro", ["type": "markdown", "source": "常用文稿"]),
            record("block", "end", ["type": "markdown", "source": "End"]),
            record("block", "missing", ["type": "note-reference", "documentId": "library", "noteId": "gone", "title": "已移除"]),
            record("block", "foreign", ["type": "note-reference", "documentId": "elsewhere", "noteId": ids[0], "title": "外部文稿"])
        ]
        for (index, id) in ids.enumerated() {
            var data: CloudJSON = ["title": titles[index], "parentId": "root"]
            if index < icons.count { data["icon"] = ["type": "emoji", "value": icons[index]] }
            replica.records += [
                record("note", id, data),
                record("order", id, ["blocks": [] as [String]]),
                record("block", links[index], ["type": "note-reference", "documentId": "library", "noteId": id, "title": "Old"])
            ]
        }
        return replica
    }

    func testRemoveOnlySelectedReference() throws {
        var replica = referenceLibrary()
        let original = try XCTUnwrap(replica.manuscripts().first)
        var draft = original
        XCTAssertFalse(draft.editImage("intro", action: .removeEmbed))
        let key = original.parts[1].id
        XCTAssertTrue(draft.editImage(key, action: .removeEmbed))
        _ = try replica.edit(draft, original: original)
        let updated = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertFalse(updated.parts.contains(where: { $0.id == key }))
        XCTAssertEqual(updated.parts.count, original.parts.count - 1)
        XCTAssertTrue(replica.manuscripts().contains(where: { $0.remoteID == "note-0" }))
    }

    func testNoteReferencesSurviveAdjacentEdits() throws {
        var replica = referenceLibrary()
        let original = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertTrue(ManuscriptPreview.needed(for: original))
        XCTAssertEqual(original.parts[1].embed, .reference(target: "note-0", icon: .emoji("🌇")))
        XCTAssertEqual(original.parts[1].text, "城市散步")
        XCTAssertEqual(original.parts[13].embed, .reference(target: nil, icon: nil))
        XCTAssertEqual(original.parts[14].embed, .reference(target: nil, icon: nil))
        var note = original
        note.parts[0].text += "!"
        _ = try replica.edit(note, original: original)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["id"] as? String }, ["intro"])
        XCTAssertEqual(replica.manuscripts().first?.parts.dropFirst(), original.parts.dropFirst())
    }

    func testNoteReferenceTracksRenamesAndDeletionWithoutChangingSource() throws {
        var replica = referenceLibrary()
        let index = try XCTUnwrap(replica.records.firstIndex { $0["kind"] as? String == "note" && $0["id"] as? String == "note-0" })
        let digest = String(repeating: "b", count: 64)
        replica.records.append(record("asset", "cover", ["sha256": digest]))
        replica.records[index]["data"] = ["title": "New", "icon": ["type": "image", "asset": "cover"]] as CloudJSON
        let renamed = try XCTUnwrap(replica.manuscripts().first?.parts[1])
        XCTAssertEqual(renamed.text, "New")
        XCTAssertEqual(renamed.embed, .reference(target: "note-0", icon: .image(asset: "cover", digest: digest)))
        replica.records[index]["deleted"] = true
        let missing = try XCTUnwrap(replica.manuscripts().first?.parts[1])
        XCTAssertEqual(missing.text, "Old")
        XCTAssertEqual(missing.embed, .reference(target: nil, icon: nil))
        XCTAssertTrue(replica.pending.isEmpty)
    }

    @MainActor func testNoteReferencesRenderAndOpen() async throws {
        let note = try XCTUnwrap(referenceLibrary().manuscripts().first)
        for locked in [false, true] {
            var opened: [String] = []
            let (window, web) = try await renderedReader(for: note, when: "document.querySelectorAll('.manuscript-reference').length === 14",
                                                         locked: locked, openReference: { opened.append($0) },
                                                         beginEditing: { XCTFail("Opening a link must not start editing") })
            defer { window.isHidden = true }
            let result = try await web.callAsyncJavaScript("""
                const links = Array.from(document.querySelectorAll('.manuscript-reference button'));
                const title = i => links[i].querySelector('.reference-title').textContent;
                // WebKit's innerWidth can lag the layout viewport during Duo rotation.
                const root = document.documentElement;
                links[12].click();
                links[13].click();
                links[1].click();
                return [title(0) === '城市散步' && title(1) === 'Reading list' && title(11) === '存档',
                        links.filter(b => b.querySelector('.reference-icon').textContent).length === 9,
                        links.filter(b => b.querySelector('.reference-icon svg')).length === 5,
                        links.every((b,i) => b.disabled === (i >= 12)),
                        title(12) === '已移除' && title(13) === '外部文稿',
                        !document.querySelector('.note-collection') && root.clientWidth > 0 && root.scrollWidth <= root.clientWidth + 1];
                """, arguments: [:], in: nil, contentWorld: .page)
            XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 6))
            for _ in 0..<50 where opened.isEmpty { try await Task.sleep(for: .milliseconds(20)) }
            XCTAssertEqual(opened, ["note-1"])
        }
    }

    @MainActor private func renderedReader(for note: Manuscript, when condition: String, loadImage: CanvasImageLoader? = nil,
                                           loadFile: @escaping AttachmentLoader = { _ in throw LibraryError.unsupported }, locked: Bool = false,
                                           editImage: @escaping (String, Manuscript.ImageAction) -> Void = { _, _ in },
                                           moveImage: @escaping (String, Int, String?, ManuscriptImage.ListItem?) -> Void = { _, _, _, _ in },
                                           openReference: @escaping (String) -> Void = { _ in },
                                           beginEditing: @escaping () -> Void = {}) async throws -> (UIWindow, WKWebView) {
        let editor = ManuscriptEditor(draft: .constant(note), textRail: EdgeInsets(), nativeToolbar: true,
                                      editing: false, keyboardSession: nil, readOnly: locked, caret: nil,
                                      children: [], beginEditing: { _ in beginEditing() },
                                      finishEditing: {}, toggleTask: { _, _ in }, editingChanged: { _, _ in },
                                      richUndo: { _, _, _ in }, richLayout: ManuscriptPreview.needed(for: note), loadCanvasImage: loadImage,
                                      loadAttachment: loadFile, editImage: editImage, moveImage: moveImage, openReference: openReference)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: editor)
        window.makeKeyAndVisible()
        func reader(in view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap { reader(in: $0) }.first
        }
        for _ in 0..<100 {
            if let web = reader(in: window), web.bounds.width > 0,
               (try? await web.evaluateJavaScript("innerWidth > 0") as? Bool) == true,
               (try? await web.evaluateJavaScript(condition) as? Bool) == true {
                return (window, web)
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        window.isHidden = true
        throw NSError(domain: "ManuscriptTests", code: 1, userInfo: [NSLocalizedDescriptionKey: condition])
    }

    @MainActor func testSyncedBlocksRenderAndRespondInManuscript() async throws {
        let note = try XCTUnwrap(library().manuscripts().first)
        var beganEditing = false
        let (window, web) = try await renderedReader(for: note, when: "document.querySelectorAll('.interactive-surface').length === 3", beginEditing: {
            beganEditing = true
        })
        defer { window.isHidden = true }
        let result = try await web.callAsyncJavaScript("""
            const blocks = document.querySelectorAll('.manuscript-interactive');
            const [wave, old, bpe, invalid, missing] = blocks;
            const slider = wave.querySelector('input[type=range]');
            const plot = wave.querySelector('path[data-series]');
            const original = plot.getAttribute('d');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '1.5');
            slider.dispatchEvent(new Event('input', {bubbles:true}));
            await new Promise(requestAnimationFrame);
            const changed = plot.getAttribute('d') !== original;
            wave.querySelector('[data-node=reset]').click();
            await new Promise(requestAnimationFrame);
            const visible = Array.from(blocks).every(block => {
              const rect = block.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.right <= innerWidth + 1;
            });
            return [visible, changed, slider.value === '1' && plot.getAttribute('d') === original,
                    old.querySelectorAll('path[data-series]').length > 1, !!bpe.querySelector('.lesson-stepper'),
                    !!wave.querySelector('math') && getComputedStyle(wave.querySelector('.katex-html')).display === 'none',
                    !!invalid.querySelector('[role=status]') && !!missing.querySelector('[role=status]'),
                    Array.from(document.querySelectorAll('article')).map(a=>a.innerText.trim()).join('/') === 'Introduction/Conclusion',
                    !document.querySelector('.source-field'), document.documentElement.scrollWidth <= innerWidth + 1];
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 10))
        XCTAssertFalse(beganEditing)
        let continued = try await web.callAsyncJavaScript("""
            const wave = document.querySelector('.manuscript-interactive');
            const slider = wave.querySelector('input[type=range]');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '1.4');
            slider.dispatchEvent(new Event('input', {bubbles:true}));
            await new Promise(requestAnimationFrame);
            const navigation = document.querySelector('.lesson-navigation');
            const previous = navigation.querySelector('button[disabled]');
            Array.from(navigation.querySelectorAll('button')).at(-1).click();
            await new Promise(requestAnimationFrame);
            const advanced = previous != null && !previous.disabled;
            window.focusManuscriptAt('end', 10);
            document.execCommand('insertText', false, '!');
            window.endManuscriptEditing();
            return [advanced, document.querySelector('article:last-child').innerText.trim() === 'Conclusion!',
                    wave.isConnected && wave.querySelector('input[type=range]').value === '1.4'];
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(continued as? [Bool], [true, true, true])
    }

    @MainActor func testCanvasSceneThroughCloudReader() async throws {
        let shape: CloudJSON = ["id": "start", "type": "shape", "shape": "ellipse", "tone": "sage", "text": "Start"]
        let text: CloudJSON = ["id": "details", "type": "markdown", "source": "**Speed** $x^2$"]
        let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "temperature", withExtension: "json"))
        let study: CloudJSON = ["id": "study", "type": "interactive", "program": try JSONSerialization.jsonObject(with: Data(contentsOf: fixture))]
        let digest = String(repeating: "a", count: 64)
        let asset: CloudJSON = ["id": "Photo.A", "name": "Diagram.png", "bytes": 68, "mime": "image/png", "sha256": digest]
        let photo: CloudJSON = ["id": "image", "type": "image", "asset": "Photo.A", "caption": "Diagram",
                                "imageCrop": ["left": 0.25, "right": 0.25, "top": 0, "bottom": 0]]
        let cards: [CloudJSON] = [
            ["id": "left", "content": "start", "x": -120, "y": -200, "width": 180, "height": 80],
            ["id": "right", "content": "note", "x": 220, "y": -200, "width": 200],
            ["id": "bottom", "content": "study", "x": 0, "y": 100, "width": 350]
        ]
        let wire: CloudJSON = ["id": "wire", "from": ["placement": "left", "side": "e"], "to": ["placement": "right", "side": "w"],
                               "routing": "straight", "style": "solid", "startArrow": false, "endArrow": true, "label": "Feed", "color": "#d23456"]
        var scene: CloudJSON = ["schema": "nomi-document-ir/draft-1", "id": "scene", "revision": 1, "title": "Mechanism",
                                "blocks": [shape, text, study, photo], "assets": [asset],
                                "notes": [["id": "note", "title": "Measurement", "blocks": ["details", "image"]]],
                                "board": ["id": "board", "placements": cards, "connectors": [wire]] as CloudJSON]
        var replica = CloudReplica()
        replica.initialized = true
        let order = ["canvas", "empty", "bad", "end"]
        replica.records = [record("document", "library", ["noteOrder": ["lesson"]]), record("note", "lesson", ["title": "Reading"]),
                           record("order", "lesson", ["blocks": order]),
                           record("block", "canvas", ["id": "canvas", "type": "canvas", "scene": scene, "preview": ["width": 80, "height": 240]]),
                           record("block", "end", ["type": "markdown", "source": "Continue"])]
        scene["board"] = ["id": "board", "placements": []] as CloudJSON
        replica.records.append(record("block", "empty", ["id": "empty", "type": "canvas", "scene": scene]))
        replica.records.append(record("block", "bad", ["id": "bad", "type": "canvas", "scene": ["schema": "future"]]))
        let original = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(original.parts.map(\.id), order)
        XCTAssertTrue(ManuscriptPreview.needed(for: original))
        var updated = original
        updated.parts[order.count - 1].text += "!"
        _ = try replica.edit(updated, original: original)
        XCTAssertEqual((replica.pending.first?["mutations"] as? [CloudJSON])?.compactMap { $0["id"] as? String }, ["end"])
        XCTAssertEqual(replica.manuscripts().first?.parts.compactMap(\.embed), original.parts.compactMap(\.embed))

        var edited = false
        let (window, web) = try await renderedReader(for: original, when: "document.querySelector('.canvas-reader-image [data-cropped] img')?.naturalWidth > 0",
                                                     loadImage: { id, hash in
            XCTAssertEqual(id, "Photo.A")
            XCTAssertEqual(hash, digest)
            let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPZkAAAAASUVORK5CYII="))
            return CanvasImage(data: png, mime: "image/png")
        }, beginEditing: { edited = true })
        defer { window.isHidden = true }
        let result = try await web.callAsyncJavaScript("""
            const [scene, empty, invalid] = document.querySelectorAll('.manuscript-canvas');
            const shape = scene.querySelector('[data-preview-placement=left]');
            const note = scene.querySelector('[data-preview-placement=right]');
            const preview = scene.querySelector('.embedded-canvas-preview');
            const box = preview.getBoundingClientRect(), left = shape.getBoundingClientRect(), right = note.getBoundingClientRect();
            const line = scene.querySelector('[data-connector=wire] .canvas-connection-line');
            const head = document.getElementById(line.getAttribute('marker-end').slice(5,-1));
            preview.click();
            return [box.height === 240 && box.width < scene.clientWidth && left.left >= box.left && right.right <= box.right + 1,
                    right.left > left.right && shape.textContent === 'Start', note.querySelector('strong').textContent === 'Measurement',
                    !!note.querySelector('math') && !!note.querySelector('.canvas-reader-image [data-cropped] img'),
                    scene.querySelector('.canvas-connection-label').textContent === 'Feed' && !!head?.querySelector('g[stroke="#d23456"]'),
                    !!scene.querySelector('.interactive-surface'), !!empty.querySelector('.embedded-canvas-empty'),
                    !!invalid.querySelector('[role=status]'),
                    document.querySelector('article:last-child').innerText.trim() === 'Continue' && !document.querySelector('.source-field'),
                    scene.querySelector('[role=img]').getAttribute('aria-label').includes('Start')];
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 10))
        XCTAssertFalse(edited)
    }

    func testAttachmentFileValidatesBytesAndCleansUp() throws {
        let data = Data("hello".utf8)
        let asset: CloudJSON = ["mime": "text/plain; charset=utf-8", "name": "../子目录/文稿.bin",
                                "bytes": data.count, "sha256": SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()]
        let file = try XCTUnwrap(ManuscriptAttachment(id: "f", asset: asset))
        XCTAssertEqual(file.fileName, "文稿.txt")
        XCTAssertThrowsError(try AttachmentFile(file, data: Data("world".utf8)))
        XCTAssertThrowsError(try AttachmentFile(file, data: Data()))
        var preview: AttachmentFile? = try AttachmentFile(file, data: data)
        let url = try XCTUnwrap(preview?.url)
        XCTAssertEqual(url.lastPathComponent, "文稿.txt")
        XCTAssertEqual(try Data(contentsOf: url), data)
        preview = nil
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.deletingLastPathComponent().path))
        for invalid in [["sha256": "bad"], ["bytes": -1], ["bytes": 21 << 20]] as [CloudJSON] {
            XCTAssertNil(ManuscriptAttachment(id: "f", asset: asset.merging(invalid) { _, next in next }))
        }
    }

    @MainActor func testLocalFilePreviewReopenAndExpand() async throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let file = try ImportedFile(name: "时刻.csv", data: Data("船名,余票\n青屿,6".utf8))
        var draft = Manuscript()
        draft.body = "前文\n\n后文"
        _ = try draft.insert(.file(file), at: .init(range: NSRange(location: 3, length: 0)))
        try Library(directory: root).save(draft)
        let library = Library(directory: root)
        let note = try XCTUnwrap(library.notes.first)
        let load: AttachmentLoader = { try library.attachmentData($0, in: note.id) }
        let (window, web) = try await renderedReader(for: note, when: "document.querySelector('.file-content td')?.textContent==='青屿'",
                                                     loadFile: load, beginEditing: { XCTFail("Unexpected edit") })
        defer { window.isHidden = true }
        let block = try XCTUnwrap(note.parts.first(where: { $0.assetID == file.file.id }))
        let preference = "attachmentView." + CloudAPI.identifier("local/" + note.id.uuidString + "/" + block.id).uuidString
        defer { UserDefaults.standard.removeObject(forKey: preference) }
        _ = try await web.callAsyncJavaScript("""
            const el=document.querySelector(".manuscript-attachment");
            el.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
            await new Promise(done=>setTimeout(done,650));
            performBlockTool(Number(el.dataset.toolID),"card");
            """, arguments: [:], in:nil, contentWorld:.page)
        for _ in 0..<50 where UserDefaults.standard.string(forKey: preference) != "card" {
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertEqual(UserDefaults.standard.string(forKey: preference), "card")
        window.isHidden = true
        var requests = 0
        let (again, reader) = try await renderedReader(for: note, when: "!!document.querySelector('[data-view=card] .file-card')",
                                                       loadFile: { file in requests += 1; return try await load(file) })
        defer { again.isHidden = true }
        XCTAssertEqual(requests,0)
        _ = try await reader.evaluateJavaScript("document.querySelector('.file-card').click()")
        func findWeb(_ view: UIView?) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            for child in view?.subviews ?? [] {
                if let result = findWeb(child) { return result }
            }
            return nil
        }
        for _ in 0..<120 {
            if let presented = again.rootViewController?.presentedViewController,
               let large = findWeb(presented.view),
               (try? await large.evaluateJavaScript("document.querySelector('[data-full] td')?.textContent") as? String) == "青屿" {
                await withCheckedContinuation { continuation in
                    presented.dismiss(animated: false) { continuation.resume() }
                }
                let view = try await reader.evaluateJavaScript("document.querySelector('.manuscript-attachment').dataset.view")
                XCTAssertEqual(view as? String,"card")
                XCTAssertEqual(try library.attachmentData(file.file, in: note.id),file.data)
                return
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTFail("Enlarged preview was not rendered")
    }

    @MainActor func testFileCardsOpenNativePreviews() async throws {
        let txt = Data("Preview sample\n你好".utf8)
        let pdf = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 320, height: 400)).pdfData { context in
            context.beginPage()
            ("Preview sample" as NSString).draw(at: CGPoint(x: 24, y: 48), withAttributes: nil)
        }
        let files = [txt, pdf]
        let names = ["04 · 文件样例.txt", "05 · PDF 样例.pdf"]
        var replica = CloudReplica()
        replica.initialized = true
        replica.records = [
            record("document", "root", ["noteOrder": ["lesson"]]),
            record("note", "lesson", ["title": "03 · 图片与附件"]),
            record("order", "lesson", ["blocks": ["intro", "file0", "file1"]]),
            record("block", "intro", ["type": "markdown", "source": "附件"])
        ]
        for (i, data) in files.enumerated() {
            replica.records.append(record("block", "file\(i)", ["type": "file", "asset": "asset\(i)"]))
            replica.records.append(record("asset", "asset\(i)", [
                "name": names[i], "mime": i == 0 ? "text/plain" : "application/pdf", "bytes": data.count,
                "sha256": SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()]))
        }
        let note = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(note.parts.dropFirst().map(\.text), names)
        var edited = note
        edited.parts[0].text += "!"
        _ = try replica.edit(edited, original: note)
        XCTAssertEqual((replica.pending.first?["mutations"] as? [CloudJSON])?.compactMap { $0["id"] as? String }, ["intro"])
        var requests = [String]()
        let (window, web) = try await renderedReader(for: note, when: "document.querySelector('.file-content pre')?.textContent.includes('你好') && document.querySelector('.pdf-pages img')?.naturalWidth > 0",
                                                     loadFile: { file in
            requests.append(file.id)
            return file.id == "asset0" ? txt : pdf
        }, locked: true, beginEditing: { XCTFail("Opening an attachment should not edit the note") })
        defer { window.isHidden = true }
        let issues = try await web.callAsyncJavaScript("""
            // On a new window WebKit can briefly reset the viewport after the first layout.
            for (let frame = 0; frame < 60; frame++) {
              await new Promise(requestAnimationFrame);
              if (innerWidth > 0 && Math.abs(innerWidth - document.documentElement.clientWidth) <= 1) break;
            }
            return [...document.querySelectorAll('.file-content')].flatMap((button, index) => {
              const rect = button.getBoundingClientRect();
              return rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth + 1 &&
                  button.dataset.kind === (index === 0 ? 'text' : 'pdf')
                  ? [] : [JSON.stringify([button.textContent, rect.left, rect.right, rect.height, innerWidth])];
            });
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(issues as? [String], [])
        XCTAssertEqual(requests.sorted(), ["asset0","asset1"])
        requests.removeAll()
        func find<T: UIView>(_ type: T.Type, in view: UIView?) -> T? {
            if let match = view as? T { return match }
            for child in view?.subviews ?? [] {
                if let match = find(type, in: child) { return match }
            }
            return nil
        }
        for (i, data) in files.enumerated() {
            // A long press still opens the original in a locked note. PDF uses PDFKit on tap.
            _ = try await web.evaluateJavaScript(i == 0
                ? "document.querySelector('.file-content pre').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))"
                : "document.querySelector('.pdf-pages img').click()")
            for _ in 0..<60 {
                let sheet = window.rootViewController?.presentedViewController
                if i == 0 ? find(UITextView.self, in: sheet?.view) != nil : find(PDFView.self, in: sheet?.view)?.document != nil { break }
                try await Task.sleep(for: .milliseconds(100))
            }
            let presented = try XCTUnwrap(window.rootViewController?.presentedViewController)
            if i == 0 {
                let view = try XCTUnwrap(find(UITextView.self, in: presented.view))
                XCTAssertFalse(view.isEditable)
                XCTAssertTrue(view.isSelectable)
                XCTAssertEqual(view.text, String(decoding: data, as: UTF8.self))
            } else {
                let document = try XCTUnwrap(find(PDFView.self, in: presented.view)?.document)
                XCTAssertEqual(document.pageCount, 1)
                XCTAssertTrue(document.string?.contains("Preview sample") == true)
                let url = try XCTUnwrap(document.documentURL)
                XCTAssertEqual(url.lastPathComponent, names[i])
                XCTAssertEqual(try Data(contentsOf: url), data)
            }
            XCTAssertEqual(requests, (0...i).map { "asset\($0)" })
            for _ in 0..<30 where presented.isBeingPresented {
                try await Task.sleep(for: .milliseconds(50))
            }
            await withCheckedContinuation { continuation in
                presented.dismiss(animated: false) { continuation.resume() }
            }
        }
    }

    func testSideDropChangesWidthsEvenWithoutReordering() throws {
        var replica = CloudReplica()
        replica.initialized = true
        let ids = ["a", "b", "c"]
        replica.records = [
            record("document", "root", ["noteOrder": ["note"]]),
            record("note", "note", ["title": "Photos"]),
            record("order", "note", ["blocks": ids]),
            record("asset", "img", ["name": "lake.jpg", "mime": "image/jpeg", "sha256": String(repeating: "a", count: 64)])
        ] + ids.map { record("block", $0, ["type": "image", "asset": "img", "caption": $0]) }
        let note = try XCTUnwrap(replica.manuscripts().first)
        var draft = note
        XCTAssertFalse(draft.moveImage("a", to: 0, beside: "c"))
        XCTAssertTrue(draft.moveImage("a", to: 0, beside: "b"))
        XCTAssertEqual(draft.parts.map { $0.embed?.photo?.imageWidth }, [50, 50, nil])
        var stale = replica
        stale.records[4]["version"] = 2
        XCTAssertThrowsError(try stale.edit(draft, original: note))
        XCTAssertTrue(stale.pending.isEmpty)
        _ = try replica.edit(draft, original: note)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["kind"] as? String }, ["block", "block"])
        let pair = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(pair.parts, draft.parts)
        XCTAssertFalse(draft.moveImage("b", to: 1, beside: "a"))
        XCTAssertTrue(draft.moveImage("c", to: 1, beside: "a"))
        XCTAssertEqual(draft.parts.map { $0.embed?.photo?.imageWidth }, [33, 33, 33])
        XCTAssertTrue(draft.moveImage("b", to: 0, beside: "a"))
        XCTAssertEqual(draft.parts.map { $0.embed?.photo?.caption }, ["b", "a", "c"])
        XCTAssertTrue(draft.moveImage("c", to: 2))
        XCTAssertEqual(draft.parts.map { $0.embed?.photo?.imageWidth }, [50, 50, nil])
        XCTAssertTrue(draft.moveImage("b", to: 0))
        _ = try replica.edit(draft, original: pair)
        let split = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(split.parts.map(\.id), ["b", "a", "c"])
        XCTAssertEqual(split.parts, draft.parts)
        XCTAssertTrue(split.parts.allSatisfy { $0.embed?.photo?.imageWidth == nil })
    }

    func testImageOrderKeepsOriginalReferences() throws {
        var replica = CloudReplica()
        replica.initialized = true
        let ids = ["intro", "photo", "diagram", "end"]
        replica.records = [
            record("document", "root", ["noteOrder": ["note"]]),
            record("note", "note", ["title": "Photos"]),
            record("order", "note", ["blocks": ids]),
            record("block", "intro", ["type": "markdown", "source": "Before"]),
            record("block", "end", ["type": "markdown", "source": "After"]),
            record("block", "photo", ["type": "image", "asset": "a", "caption": "Sunrise"]),
            record("block", "diagram", ["type": "file", "asset": "b"]),
            record("asset", "a", ["name": "lake.jpg", "mime": "image/jpeg", "sha256": String(repeating: "a", count: 64)]),
            record("asset", "b", ["name": "chart.svg", "mime": "image/svg+xml", "sha256": String(repeating: "b", count: 64)])
        ]
        let note = try XCTUnwrap(replica.manuscripts().first)
        var draft = note
        var placed = note
        var copy = replica
        let anchor = try XCTUnwrap(ManuscriptImage.ListItem(["block":"intro", "item":1]))
        XCTAssertTrue(placed.moveImage("photo", to: 1, listItem: anchor))
        _ = try copy.edit(placed, original: note)
        var restored = try XCTUnwrap(copy.manuscripts().first)
        XCTAssertEqual(restored.parts[1].embed?.photo?.listItem, anchor)
        XCTAssertTrue(restored.moveImage("photo", to: 1))
        XCTAssertEqual(restored.parts, note.parts)
        XCTAssertFalse(draft.moveImage("intro", to: 2))
        XCTAssertFalse(draft.moveImage("photo", to: -1))
        XCTAssertFalse(draft.moveImage("photo", to: 1))
        XCTAssertTrue(draft.moveImage("photo", to: 3))
        XCTAssertTrue(draft.moveImage("diagram", to: 0))
        _ = try replica.edit(draft, original: note)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["kind"] as? String }, ["order"])
        let reopened = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(reopened.parts.map(\.id), ["diagram", "intro", "end", "photo"])
        XCTAssertEqual(reopened.parts.last, note.parts[1])
        XCTAssertThrowsError(try replica.edit(draft, original: note))
        var invalid = reopened
        invalid.parts.removeLast()
        XCTAssertThrowsError(try replica.edit(invalid, original: reopened))
        invalid = reopened
        invalid.parts.swapAt(1, 2)
        XCTAssertThrowsError(try replica.edit(invalid, original: reopened))
    }

    @MainActor func testManuscriptImages() async throws {
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 64, height: 32)).image { context in
            UIColor.systemOrange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 64, height: 32))
        }
        func encoded(_ type: String, count: Int = 1) throws -> Data {
            let output = NSMutableData()
            let destination = try XCTUnwrap(CGImageDestinationCreateWithData(output, type as CFString, count, nil))
            for _ in 0..<count { CGImageDestinationAddImage(destination, try XCTUnwrap(picture.cgImage), nil) }
            XCTAssertTrue(CGImageDestinationFinalize(destination), type)
            return output as Data
        }
        let heic = try encoded("public.heic")
        let svg = Data("""
            <svg xmlns="http://www.w3.org/2000/svg" width="1500" height="300">
              <script>window.parent.injected=true</script><rect width="100%" height="100%" fill="orange"/>
            </svg>
            """.utf8)
        let samples: [(String, String, Data)] = [
            ("png", "image/png", try XCTUnwrap(picture.pngData())),
            ("jpg", "image/jpeg", try XCTUnwrap(picture.jpegData(compressionQuality: 0.8))),
            ("gif", "image/gif", try encoded("com.compuserve.gif", count: 2)),
            ("webp", "image/webp", try XCTUnwrap(Data(base64Encoded: "UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAcQ/Y/+ByKi/wEA"))),
            ("svg", "image/svg+xml; charset=utf-8", svg),
            ("SVG", "text/plain", svg),
            ("heic", "application/octet-stream", heic),
            ("heif", "image/heif", heic),
        ]
        var replica = CloudReplica()
        replica.initialized = true
        let order = ["intro"] + samples.map { "photo." + $0.0 } + ["broken", "file", "end"]
        replica.records = [record("document", "library", ["noteOrder": ["note"]]),
                           record("note", "note", ["title": "Photos"]),
                           record("order", "note", ["blocks": order]),
                           record("block", "intro", ["type": "markdown", "source": "Above"]),
                           record("block", "end", ["type": "markdown", "source": "Below"]),
                           record("block", "file", ["type": "file", "asset": "pdf"]),
                           record("asset", "pdf", ["mime": "application/pdf", "name": "file.svg"]),
                           record("block", "broken", ["type": "image", "asset": "broken.png"]),
                           record("asset", "broken.png", ["mime": "image/png", "name": "broken.png", "sha256": String(repeating: "b", count: 64)])]
        var files: [String: CanvasImage] = [:]
        let hash = String(repeating: "a", count: 64)
        for (index, sample) in samples.enumerated() {
            let (ext, mime, data) = sample
            let asset: CloudJSON = ["mime": mime, "name": "photo." + ext, "sha256": hash, "bytes": data.count]
            files[ext] = CanvasImage(data: data, mime: try XCTUnwrap(ManuscriptImage.mime(for: asset)))
            replica.records.append(record("asset", ext, asset))
            replica.records.append(record("block", "photo." + ext, ["type": index < 4 ? "image" : "file",
                                                            "asset": ext, "caption": "Figure " + ext]))
        }
        let note = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(note.parts.compactMap(\.embed).count, samples.count + 1)
        XCTAssertTrue(ManuscriptPreview.needed(for: note))
        var draft = note
        draft.parts[0].text += "!"
        _ = try replica.edit(draft, original: note)
        XCTAssertEqual((replica.pending.first?["mutations"] as? [CloudJSON])?.compactMap { $0["id"] as? String }, ["intro"])
        var selectedDraft = note
        var actions = [String]()
        var moves = [String]()
        var retries = 0
        var edited = false
        let (window, web) = try await renderedReader(for: note, when: """
            document.querySelectorAll('.manuscript-image').length === \(samples.count + 1) &&
            [...document.images].every(i=>i.complete) && !document.querySelector('.photo-loading') && !!document.querySelector('.manuscript-image button')
            """, loadImage: { id, digest in
            if id == "broken.png" {
                retries += 1
                return retries == 1 ? CanvasImage(data: Data("bad".utf8), mime: "image/png") : try XCTUnwrap(files["png"])
            }
            XCTAssertEqual(digest, hash)
            return try XCTUnwrap(files[id])
        }, editImage: { key, action in
            XCTAssertTrue(selectedDraft.editImage(key, action: action))
            switch action {
            case .align(let value): actions.append(key + ":" + value)
            case .insertParagraph: actions.append(key + ":enter")
            case .caption, .removeParagraph, .resize, .crop, .delete, .removeEmbed: break
            }
        }, moveImage: { key, index, beside, _ in moves.append("\(key):\(index)" + (beside.map { ":" + $0 } ?? "")) }, beginEditing: { edited = true })
        defer { window.isHidden = true }
        let result = try await web.evaluateJavaScript("""
            [...document.querySelectorAll('.manuscript-image img')].filter(i=>{
              const r = i.getBoundingClientRect();
              return i.naturalWidth>0 && r.width>0 && r.height>0 && r.left>=0 && r.right<=innerWidth+1
            }).map(i=>i.alt)
            """)
        XCTAssertEqual(result as? [String], samples.map { "photo." + $0.0 })
        let intact = try await web.evaluateJavaScript("""
            !window.injected && document.querySelectorAll('figcaption').length === \(samples.count) &&
            document.querySelector('article').innerText.trim()==='Above' &&
            document.querySelector('article:last-child').innerText.trim()==='Below' &&
            !document.querySelector('aside:last-of-type img') &&
            document.querySelector('article').getBoundingClientRect().bottom <= document.images[0].getBoundingClientRect().top &&
            document.querySelector('article:last-child').getBoundingClientRect().top >= [...document.images].at(-1).getBoundingClientRect().bottom &&
            document.documentElement.scrollWidth<=innerWidth+1
            """)
        XCTAssertEqual(intact as? Bool, true)
        _ = try await web.evaluateJavaScript("document.querySelector('.manuscript-image button').click()")
        for _ in 0..<50 {
            if try await web.evaluateJavaScript("document.querySelector('img[alt=\"broken.png\"]')?.naturalWidth > 0") as? Bool == true { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        let recovered = try await web.evaluateJavaScript("document.querySelector('img[alt=\"broken.png\"]')?.naturalWidth > 0")
        XCTAssertEqual(recovered as? Bool, true)
        let drag = try await web.callAsyncJavaScript("""
            const first = document.images[0].getBoundingClientRect();
            const second = document.images[1].getBoundingClientRect();
            const caption = document.querySelector('figcaption').getBoundingClientRect();
            const x = first.x + first.width/2, y = first.y + first.height/2;
            window.imageDrag.lift(x,y);
            const lifted = document.images[0].classList.contains('image-lifted') &&
                !document.querySelector('.image-drag-preview,.image-drop-line') &&
                document.images[1].getBoundingClientRect().top === second.top;
            window.imageDrag.clear();
            const released = !document.querySelector('.image-lifted');
            window.imageDrag.lift(x,y);
            const start = window.imageDrag.start(x,y);
            window.imageDrag.update(x+12,second.bottom,false);
            const preview = document.querySelector('.image-drag-preview');
            const line = document.querySelector('.image-drop-line');
            const visible = preview?.getAttribute('aria-hidden') === 'true' && line && !line.hidden &&
                !document.querySelector('.image-lifted');
            window.imageDrag.clear();
            const cleared = !document.querySelector('.dragging,.image-drag-preview,.image-drop-line');
            window.imageDrag.start(x,y);
            window.imageDrag.update(x,second.bottom,true);
            for (const edge of [second.left+2, second.right-2]) {
                window.imageDrag.start(x,y);
                window.imageDrag.update(edge,second.top+second.height/2,false);
                const marker = document.querySelector('.image-drop-line');
                if (marker.hidden || marker.offsetWidth !== 3 || Math.abs(marker.offsetHeight-second.height)>1) return [];
                window.imageDrag.update(edge,second.top+second.height/2,true);
            }
            return [lifted, released, start, visible, cleared, Math.abs(second.top-caption.bottom-6)<1,
                    Math.abs(first.top - document.querySelector('article').getBoundingClientRect().bottom -
                             6 * parseFloat(getComputedStyle(document.documentElement).fontSize) / 17) < 1];
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(drag as? [Bool], [true, true, true, true, true, true, true])
        for _ in 0..<20 where moves.count < 3 { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertEqual(moves, ["photo.png:2", "photo.png:1:photo.jpg", "photo.png:2:photo.jpg"])
        XCTAssertEqual(retries, 2)
        XCTAssertFalse(edited)

        let controls = try await web.callAsyncJavaScript("""
            const img = document.images[0];
            img.click();
            await new Promise(requestAnimationFrame);
            const row = img.closest('.image-line');
            const valid = img.getAttribute('aria-pressed') === 'true' && !document.querySelector('.photo-tools') &&
                row.dataset.toolTarget === 'photo';
            const firstID = Number(row.dataset.toolID);
            performBlockTool(firstID, 'crop');
            await new Promise(requestAnimationFrame);
            const edge = document.querySelector('[data-crop-handle=e]');
            edge.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowLeft', bubbles:true, cancelable:true}));
            await new Promise(requestAnimationFrame);
            edge.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true}));
            await new Promise(requestAnimationFrame);
            performBlockTool(firstID, 'left'); // stale menu after a crop
            performBlockTool(Number(row.dataset.toolID), 'right');
            await new Promise(requestAnimationFrame);
            img.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, cancelable:true}));
            return valid;
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(controls as? Bool, true)
        for _ in 0..<20 where actions.count < 2 { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertEqual(actions, ["photo.png:right", "photo.png:enter"])
        XCTAssertGreaterThan(try XCTUnwrap(selectedDraft.parts[1].embed?.photo?.crop).right, 0)
        XCTAssertNil(window.rootViewController?.presentedViewController)
        // Feed the updated draft back through the same editor, just as Workspace does.
        let host = try XCTUnwrap(window.rootViewController as? UIHostingController<ManuscriptEditor>)
        var finished = false
        let photoEditor: (Bool) -> ManuscriptEditor = { editing in
            ManuscriptEditor(draft: .constant(selectedDraft), textRail: EdgeInsets(), nativeToolbar: true,
                             editing: editing, keyboardSession: nil, readOnly: false, caret: nil,
                             children: [], beginEditing: { _ in },
                             finishEditing: { finished = true }, toggleTask: { _, _ in }, editingChanged: { _, _ in },
                             richUndo: { _, _, _ in }, richLayout: true, loadCanvasImage: host.rootView.loadCanvasImage,
                             editImage: { key, action in
                                 XCTAssertTrue(selectedDraft.editImage(key, action: action))
                             })
        }
        host.rootView = photoEditor(true)
        let focused = try await web.callAsyncJavaScript("""
            for (let i = 0; i < 60; i++) {
                await new Promise(requestAnimationFrame);
                if (document.activeElement.closest('article')?.dataset.section === '2') {
                    return document.activeElement.textContent.trim() === '' &&
                        document.querySelector('.image-line').dataset.align === 'right';
                }
            }
            return false;
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(focused as? Bool, true)
        // Removing the empty paragraph must retain editing focus across the SwiftUI update.
        let backspace = """
            document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
                key:'Backspace', bubbles:true, cancelable:true
            }))
            """
        _ = try await web.evaluateJavaScript(backspace)
        for _ in 0..<40 where selectedDraft.parts.count != note.parts.count { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertFalse(finished)
        XCTAssertEqual(selectedDraft.parts.map(\.id), note.parts.map(\.id))
        host.rootView = photoEditor(true)
        let selected = try await web.callAsyncJavaScript("""
            for (let i = 0; i < 60; i++) {
                await new Promise(requestAnimationFrame);
                if (!document.querySelector('article[data-section="2"]') &&
                    document.querySelector('img[aria-pressed=true][data-photo="photo.png"]') &&
                    !document.querySelector('.photo-tools') && document.activeElement.matches('.source-field.photo-anchor')) return true;
            }
            return false;
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(selected as? Bool, true)
        _ = try await web.evaluateJavaScript(backspace)
        for _ in 0..<40 where selectedDraft.removedImageIDs.isEmpty { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertEqual(selectedDraft.removedImageIDs, ["photo.png"])
        window.isHidden = true

        var paired = note
        XCTAssertTrue(paired.moveImage("photo.png", to: 1, beside: "photo.jpg"))
        let (pairedWindow, pairedWeb) = try await renderedReader(for: paired, when: """
            document.images.length >= 3 && [...document.images].slice(0,3).every(i => i.naturalWidth)
            """, loadImage: { id, _ in try XCTUnwrap(files[id == "broken.png" ? "png" : id]) })
        defer { pairedWindow.isHidden = true }
        let layout = try await pairedWeb.evaluateJavaScript("""
            (() => {
                const [a,b,c] = [...document.images].map(i=>i.getBoundingClientRect());
                const caption = document.querySelector('figcaption').getBoundingClientRect();
                return a.top === b.top && Math.abs(a.width-b.width)<1 && Math.abs(b.left-a.right-6)<1 &&
                    c.top >= caption.bottom && b.right <= innerWidth && caption.right <= b.left;
            })()
            """)
        XCTAssertEqual(layout as? Bool, true)

        let anchored = try await pairedWeb.callAsyncJavaScript("""
            const [first,second] = document.images;
            const box = element => element.getBoundingClientRect();
            second.click();
            await new Promise(requestAnimationFrame);
            return !document.querySelector('.photo-tools') && first.getAttribute('aria-pressed') === 'false' &&
                second.getAttribute('aria-pressed') === 'true' && second.closest('.image-line').dataset.toolTarget === 'photo' &&
                box(second.parentElement).width === box(second).width;
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(anchored as? Bool, true)
        _ = try await pairedWeb.evaluateJavaScript("document.images[0].click()")
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertNil(pairedWindow.rootViewController?.presentedViewController)
        _ = try await pairedWeb.evaluateJavaScript("document.images[0].click()")
        func preview(in view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap { preview(in: $0) }.first
        }
        for _ in 0..<60 {
            if let view = pairedWindow.rootViewController?.presentedViewController?.view,
               let web = preview(in: view), web.bounds.width > 0,
               (try? await web.evaluateJavaScript("document.images[0]?.naturalWidth > 0") as? Bool) == true { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTFail("Second tap did not show the verified image")
    }

    func testImageCropRejectsInvalidEdges() {
        for value in [true, -0.1, 0.9, Double.nan, Double.infinity, "0.1"] as [Any] {
            XCTAssertNil(ManuscriptImage.Crop(["left": value, "top": 0, "right": 0.1, "bottom": 0]))
        }
        XCTAssertNil(ManuscriptImage.Crop(["left": 0, "top": 0.5, "right": 0, "bottom": 0.5]))
        XCTAssertNil(ManuscriptImage.Crop(["left": 0, "top": 0, "right": 0]))
    }

    func testHEICCompressionHistory() throws {
        for (source, target) in [("heic", "jpeg"), ("heif", "webp")] {
            var replica = CloudReplica()
            replica.initialized = true
            replica.records = [record("document", "library", ["noteOrder": ["note"]]),
                               record("note", "note", ["title": "Photos"]),
                               record("order", "note", ["blocks": ["photo"]]),
                               record("asset", "pic", ["mime": "image/" + target, "bytes": 400, "name": "pic." + target,
                                                       "sha256": String(repeating: "a", count: 64)]),
                               record("block", "photo", ["type": "image", "asset": "pic",
                                  "imageEdit": ["compressed": true, "originalMime": "image/" + source, "originalBytes": 800]])]
            let history = try XCTUnwrap(replica.manuscripts().first?.parts.first?.embed?.photo?.compression)
            XCTAssertEqual(history.originalFormat, source.uppercased())
            XCTAssertEqual(history.format, target.uppercased())
            XCTAssertEqual(history.originalBytes, 800)
            XCTAssertEqual(history.bytes, 400)
        }
    }

    func testImageEditsPreserveAssetAndHistory() throws {
        var replica = CloudReplica()
        replica.initialized = true
        replica.records = [record("document", "library", ["noteOrder": ["note"]]),
                           record("note", "note", ["title": "Photos"]),
                           record("order", "note", ["blocks": ["a", "b", "tail"]]),
                           record("block", "tail", ["type": "markdown", "source": "Tail"]),
                           record("asset", "pic", ["mime": "image/png", "bytes": 400, "name": "pic.png",
                                                  "sha256": String(repeating: "a", count: 64)])]
        for key in ["a", "b"] {
            replica.records.append(record("block", key, ["type": "image", "asset": "pic", "imageWidth": 50,
                "imageCrop": ["left": 0.1, "top": 0.2, "right": 0.3, "bottom": 0.2],
                "imageEdit": ["compressed": true, "originalMime": "image/png", "originalBytes": 800], "custom": 7]))
        }
        let original = try XCTUnwrap(replica.manuscripts().first)
        var draft = original
        let crop = try XCTUnwrap(ManuscriptImage.Crop(["left": 0, "top": 0.1, "right": 0.2, "bottom": 0]))
        XCTAssertEqual(original.parts[0].embed?.photo?.crop?.left, 0.1)
        XCTAssertTrue(draft.editImage("a", action: .crop(crop)))
        XCTAssertFalse(draft.editImage("a", action: .crop(crop)))
        XCTAssertFalse(draft.editImage("a", action: .caption(String(repeating: "😀", count: 1001))))
        XCTAssertFalse(draft.editImage("a", action: .resize(width: 60, neighbor: nil)))
        XCTAssertFalse(draft.editImage("a", action: .resize(width: 60, neighbor: "tail")))
        XCTAssertFalse(draft.editImage("a", action: .resize(width: 95, neighbor: "b")))
        XCTAssertTrue(draft.editImage("a", action: .resize(width: 60, neighbor: "b")))
        XCTAssertTrue(draft.editImage("a", action: .align("right")))
        XCTAssertTrue(draft.editImage("b", action: .caption("Second")))
        let paragraph = "text." + UUID().uuidString.lowercased()
        XCTAssertTrue(draft.editImage("a", action: .insertParagraph(paragraph)))
        XCTAssertEqual(draft.parts.map(\.id), ["a", "b", paragraph, "tail"])
        draft.parts[2].text = "new"
        var stale = replica
        stale.records[5]["version"] = 2
        XCTAssertThrowsError(try stale.edit(draft, original: original))
        _ = try replica.edit(draft, original: original)
        let mutations = try XCTUnwrap(replica.pending.first?["mutations"] as? [CloudJSON])
        XCTAssertEqual(mutations.compactMap { $0["id"] as? String }.sorted(), ["a", "b", paragraph, "note"].sorted())
        let updated = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(updated.parts.map(\.text), ["pic.png", "Second", "new", "Tail"])
        XCTAssertEqual(updated.parts.compactMap { $0.embed?.photo?.imageWidth }, [60, 40])
        for part in updated.parts.prefix(2) {
            let image = try XCTUnwrap(part.embed?.photo)
            XCTAssertEqual(image.imageAlign, "right")
            XCTAssertEqual(image.id, "pic")
            XCTAssertEqual(image.compression?.originalBytes, 800)
            XCTAssertEqual((replica.visible["block:" + part.id]?["data"] as? CloudJSON)?["custom"] as? Int, 7)
        }
        XCTAssertEqual(updated.parts[0].embed?.photo?.crop, crop)
        XCTAssertEqual(updated.parts[1].embed?.photo?.crop, original.parts[1].embed?.photo?.crop)
        var removing = updated
        XCTAssertTrue(removing.editImage("a", action: .crop(nil)))
        XCTAssertTrue(removing.editImage("b", action: .delete))
        _ = try replica.edit(removing, original: updated)
        XCTAssertNil((replica.visible["block:a"]?["data"] as? CloudJSON)?["imageCrop"])
        XCTAssertNil(replica.visible["block:b"])
        XCTAssertNotNil(replica.visible["asset:pic"])
        XCTAssertEqual(replica.manuscripts().first?.parts.first?.embed?.photo?.id, "pic")
    }

    @MainActor func testLockedImageOnlyPreviews() async throws {
        var note = Manuscript()
        note.usesBlockEditor = true
        let image = try XCTUnwrap(ManuscriptImage(id: "test", asset: [
            "mime": "image/png", "sha256": String(repeating: "a", count: 64)
        ], caption: nil))
        note.parts = [CloudPart(id: "photo", editable: false, text: image.name, embed: .image(image))]
        let png = UIGraphicsImageRenderer(size: CGSize(width: 80, height: 50)).pngData { $0.fill(CGRect(x: 0, y: 0, width: 80, height: 50)) }
        let (window, web) = try await renderedReader(for: note, when: "document.images[0]?.naturalWidth > 0 && !document.querySelector('.photo-loading')",
            loadImage: { _, _ in CanvasImage(data: png, mime: "image/png") }, locked: true,
            editImage: { _, _ in XCTFail("Locked image accepted an edit") })
        defer { window.isHidden = true }
        let hidden = try await web.callAsyncJavaScript("""
            document.images[0].click();
            await new Promise(requestAnimationFrame);
            return !document.querySelector('.photo-tools');
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(hidden as? Bool, true)
        for _ in 0..<30 where window.rootViewController?.presentedViewController == nil {
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertNotNil(window.rootViewController?.presentedViewController)
    }

    func testImageViewport() {
        let size = CGSize(width: 1200, height: 800), viewport = CGSize(width: 300, height: 300)
        var camera = ImageViewport(scale: 0.25)
        camera = camera.adjusted(to: 0.5, at: CGPoint(x: 70, y: -90), size: size, viewport: viewport)
        XCTAssertEqual(camera.offset, CGSize(width: -70, height: 50))
        camera.offset = CGSize(width: -500, height: 500)
        XCTAssertEqual(camera.adjusted(to: 0.5, at: .zero, size: size, viewport: viewport).offset,
                       CGSize(width: -150, height: 50))
        XCTAssertEqual(camera.adjusted(to: 0.25, at: .zero, size: size, viewport: viewport).offset, .zero)
    }
}
