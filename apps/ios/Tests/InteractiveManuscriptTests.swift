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

    @MainActor private func renderedReader(for note: Manuscript, when condition: String, loadImage: CanvasImageLoader? = nil,
                                           beginEditing: @escaping () -> Void = {}) async throws -> (UIWindow, WKWebView) {
        let editor = ManuscriptEditor(draft: .constant(note), textRail: EdgeInsets(), nativeToolbar: true,
                                      editing: false, keyboardSession: nil, readOnly: false, caret: nil,
                                      children: [], openChild: { _ in }, beginEditing: { _ in beginEditing() },
                                      finishEditing: {}, toggleTask: { _, _ in }, editingChanged: { _, _ in },
                                      richUndo: { _, _, _ in }, richLayout: ManuscriptPreview.needed(for: note), loadCanvasImage: loadImage)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: editor)
        window.isHidden = false
        func reader(in view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap { reader(in: $0) }.first
        }
        for _ in 0..<100 {
            if let web = reader(in: window),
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
        let (window, web) = try await renderedReader(for: note, when: "document.querySelectorAll('.interactive-surface').length === 3") {
            beganEditing = true
        }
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
        let drawing: CloudJSON = ["id": "ink", "type": "drawing", "width": 200, "height": 140,
                                  "elements": [["id": "pen", "kind": "pen", "width": 2, "color": "#123456", "points": [["x": 4, "y": 2]]]]]
        let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "temperature", withExtension: "json"))
        let study: CloudJSON = ["id": "study", "type": "interactive", "program": try JSONSerialization.jsonObject(with: Data(contentsOf: fixture))]
        let digest = String(repeating: "a", count: 64)
        let asset: CloudJSON = ["id": "Photo.A", "name": "Diagram.png", "bytes": 68, "mime": "image/png", "sha256": digest]
        let photo: CloudJSON = ["id": "image", "type": "image", "asset": "Photo.A", "caption": "Diagram"]
        let cards: [CloudJSON] = [
            ["id": "left", "content": "start", "x": -120, "y": -200, "width": 180, "height": 80],
            ["id": "right", "content": "note", "x": 220, "y": -200, "width": 200],
            ["id": "bottom", "content": "study", "x": 0, "y": 100, "width": 350]
        ]
        let wire: CloudJSON = ["id": "wire", "from": ["placement": "left", "side": "e"], "to": ["placement": "right", "side": "w"],
                               "routing": "straight", "style": "solid", "startArrow": false, "endArrow": true, "label": "Feed", "color": "#d23456"]
        var scene: CloudJSON = ["schema": "nomi-document-ir/draft-1", "id": "scene", "revision": 1, "title": "Mechanism",
                                "blocks": [shape, text, drawing, study, photo], "assets": [asset],
                                "notes": [["id": "note", "title": "Measurement", "blocks": ["details", "ink", "image"]]],
                                "board": ["id": "board", "placements": cards, "connectors": [wire]] as CloudJSON]
        var replica = CloudReplica()
        replica.initialized = true
        let order = ["canvas", "legacy", "empty", "bad", "end"]
        replica.records = [record("document", "library", ["noteOrder": ["lesson"]]), record("note", "lesson", ["title": "Reading"]),
                           record("order", "lesson", ["blocks": order]),
                           record("block", "canvas", ["id": "canvas", "type": "canvas", "scene": scene, "preview": ["width": 80, "height": 240]]),
                           record("block", "end", ["type": "markdown", "source": "Continue"])]
        var legacy = drawing
        legacy["id"] = "legacy"
        legacy["type"] = "canvas"
        replica.records.append(record("block", "legacy", legacy))
        scene["board"] = ["id": "board", "placements": []] as CloudJSON
        replica.records.append(record("block", "empty", ["id": "empty", "type": "canvas", "scene": scene]))
        replica.records.append(record("block", "bad", ["id": "bad", "type": "canvas", "scene": ["schema": "future"]]))
        let original = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(original.parts.map(\.id), order)
        XCTAssertTrue(ManuscriptPreview.needed(for: original))
        var updated = original
        updated.parts[4].text += "!"
        _ = try replica.edit(updated, original: original)
        XCTAssertEqual((replica.pending.first?["mutations"] as? [CloudJSON])?.compactMap { $0["id"] as? String }, ["end"])
        XCTAssertEqual(replica.manuscripts().first?.parts.compactMap(\.embed), original.parts.compactMap(\.embed))

        var edited = false
        let (window, web) = try await renderedReader(for: original, when: "document.querySelector('.canvas-reader-image img')?.naturalWidth > 0",
                                                     loadImage: { id, hash in
            XCTAssertEqual(id, "Photo.A")
            XCTAssertEqual(hash, digest)
            let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPZkAAAAASUVORK5CYII="))
            return CanvasImage(data: png, mime: "image/png")
        }, beginEditing: { edited = true })
        defer { window.isHidden = true }
        let result = try await web.callAsyncJavaScript("""
            const [scene, legacy, empty, invalid] = document.querySelectorAll('.manuscript-canvas');
            const shape = scene.querySelector('[data-preview-placement=left]');
            const note = scene.querySelector('[data-preview-placement=right]');
            const preview = scene.querySelector('.embedded-canvas-preview');
            const box = preview.getBoundingClientRect(), left = shape.getBoundingClientRect(), right = note.getBoundingClientRect();
            const line = scene.querySelector('[data-connector=wire] .canvas-connection-line');
            const head = document.getElementById(line.getAttribute('marker-end').slice(5,-1));
            preview.click();
            return [box.height === 240 && box.width < scene.clientWidth && left.left >= box.left && right.right <= box.right + 1,
                    right.left > left.right && shape.textContent === 'Start', note.querySelector('strong').textContent === 'Measurement',
                    !!note.querySelector('math') && !!note.querySelector('[data-drawing-element=pen]') && !!note.querySelector('.canvas-reader-image img'),
                    scene.querySelector('.canvas-connection-label').textContent === 'Feed' && !!head?.querySelector('g[stroke="#d23456"]'),
                    !!scene.querySelector('.interactive-surface'), !!legacy.querySelector('[data-drawing-element=pen]'),
                    !!empty.querySelector('.embedded-canvas-empty') && !!invalid.querySelector('[role=status]'),
                    document.querySelector('article:last-child').innerText.trim() === 'Continue' && !document.querySelector('.source-field'),
                    scene.querySelector('[role=img]').getAttribute('aria-label').includes('Start')];
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? [Bool], Array(repeating: true, count: 10))
        XCTAssertFalse(edited)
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
        var retries = 0
        var edited = false
        let (window, web) = try await renderedReader(for: note, when: """
            document.querySelectorAll('.manuscript-image').length === \(samples.count + 1) &&
            [...document.images].every(i=>i.complete) && !!document.querySelector('.manuscript-image button')
            """, loadImage: { id, digest in
            if id == "broken.png" {
                retries += 1
                return retries == 1 ? CanvasImage(data: Data("bad".utf8), mime: "image/png") : try XCTUnwrap(files["png"])
            }
            XCTAssertEqual(digest, hash)
            return try XCTUnwrap(files[id])
        }, beginEditing: { edited = true })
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
        XCTAssertEqual(retries, 2)
        XCTAssertFalse(edited)
    }
}
