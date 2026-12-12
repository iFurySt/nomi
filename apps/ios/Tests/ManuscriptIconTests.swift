import SwiftUI
import XCTest
@testable import NomiMobile

final class ManuscriptIconTests: XCTestCase {
    private let digest = String(repeating: "b", count: 64)

    private func fixture() -> CloudReplica {
        func record(_ kind: String, _ id: String, _ data: CloudJSON) -> CloudJSON {
            ["kind": kind, "id": id, "data": data, "deleted": false, "version": 1]
        }
        var replica = CloudReplica()
        replica.initialized = true
        let icons: [CloudJSON?] = [
            ["type": "emoji", "value": "🧑🏽‍💻"], ["type": "image", "asset": "picture"],
            nil, ["type": "image", "asset": "missing"], ["type": "future"]
        ]
        let ids = icons.indices.map { "note.\($0)" }
        replica.records = [record("document", "doc", ["id": "doc", "noteOrder": ids]),
                           record("asset", "picture", ["id": "picture", "sha256": digest, "mime": "image/png", "bytes": 128])]
        for (id, icon) in zip(ids, icons) {
            var data: CloudJSON = ["id": id, "title": id]
            data["icon"] = icon
            if id != ids.first { data["parentId"] = ids[0] }
            replica.records += [record("note", id, data), record("order", id, ["blocks": []])]
        }
        return replica
    }

    func testDesktopIconsSurviveReopenAndMobileRename() throws {
        var replica = fixture()
        let url = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: url) }
        try replica.persist(at: url)
        replica = try CloudReplica(at: url)
        let notes = replica.manuscripts()
        XCTAssertEqual(notes.map(\.icon), [.emoji("🧑🏽‍💻"), .image(asset: "picture", digest: digest), nil, nil, nil])
        var edited = notes[1]
        edited.title = "New title"
        _ = try replica.edit(edited, original: notes[1])
        XCTAssertEqual(replica.manuscripts()[1].icon, notes[1].icon)
    }

    @MainActor func testSidebarEmojiKeepsBothEdges() throws {
        var note = Manuscript()
        note.icon = .emoji("😃")
        note.title = "A long title that truncates"
        let row = ManuscriptRowLabel(note: note).lineLimit(1).frame(width: 140)
            .foregroundStyle(.white).padding(8).background(.black)
        let renderer = ImageRenderer(content: row)
        renderer.scale = 3
        let image = try XCTUnwrap(renderer.cgImage)
        let context = try XCTUnwrap(CGContext(data: nil, width: image.width, height: image.height,
            bitsPerComponent: 8, bytesPerRow: image.width * 4, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let pixels = try XCTUnwrap(context.data).assumingMemoryBound(to: UInt8.self)
        // The yellow face is round. A narrow text proposal cuts off its right edge.
        var bounds = CGRect.null
        for i in 0..<(image.width * image.height) where pixels[4*i] > 195 &&
            pixels[4*i+1] > 100 && pixels[4*i+2] < 100 {
            bounds = bounds.union(CGRect(x: i % image.width, y: i / image.width, width: 1, height: 1))
        }
        XCTAssertGreaterThan(bounds.height, 30)
        XCTAssertEqual(bounds.width, bounds.height, accuracy: 2)
    }

    @MainActor func testSidebarImageDisplaysInOriginalColor() async throws {
        let note = try XCTUnwrap(fixture().manuscripts().dropFirst().first)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        let data = UIGraphicsImageRenderer(size: CGSize(width: 64, height: 32)).pngData { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 64, height: 32))
        }
        let label = ManuscriptRowLabel(note: note)
            .environment(\.manuscriptIconLoader, { id, digest in
                XCTAssertEqual(id, "picture")
                XCTAssertEqual(digest, self.digest)
                return CanvasImage(data: data, mime: "image/png")
            })
        let host = UIHostingController(rootView: label)
        window.rootViewController = host
        window.makeKeyAndVisible()
        // Look for the source color in the actual row. A generic symbol or
        // an accidentally template-tinted image cannot pass this assertion.
        let width = Int(window.bounds.width), height = Int(window.bounds.height)
        for _ in 0..<30 {
            try await Task.sleep(for: .milliseconds(50))
            host.view.layoutIfNeeded()
            var pixels = [UInt8](repeating: 0, count: width * height * 4)
            let red = pixels.withUnsafeMutableBytes { buffer -> Int in
                guard let context = CGContext(data: buffer.baseAddress, width: width, height: height,
                                              bitsPerComponent: 8, bytesPerRow: width * 4,
                                              space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return 0 }
                UIGraphicsPushContext(context)
                host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
                UIGraphicsPopContext()
                let rgba = buffer.bindMemory(to: UInt8.self)
                return stride(from: 0, to: buffer.count, by: 4).reduce(into: 0) { count, i in
                    if rgba[i] > 220 && rgba[i + 1] < 35 && rgba[i + 2] < 35 { count += 1 }
                }
            }
            if red >= 20 { return }
        }
        XCTFail("The row did not render the colored image from the desktop note")
    }
}
