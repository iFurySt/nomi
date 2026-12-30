import XCTest
import SwiftUI
import WebKit
@testable import NomiMobile

final class CloudMergeTests: XCTestCase {
    private func block(_ source: String) -> CloudJSON {
        ["id": "text.sample", "type": "markdown", "source": source]
    }

    private func library(_ source: String, version: Int) -> CloudReplica {
        var replica = CloudReplica()
        replica.initialized = true
        replica.cursor = version
        func add(_ kind: String, _ data: CloudJSON) {
            replica.records.append(["kind": kind, "id": data["id"]!, "data": data, "deleted": false,
                                    "version": kind == "block" ? version : 1, "updatedAt": "2026-01-01T00:00:00Z"])
        }
        add("document", ["id": "document.home", "schema": "nomi-document-ir/draft-1", "title": "Test", "noteOrder": ["note.sample"]])
        add("board", ["id": "board.home", "placements": [], "connectors": []])
        add("note", ["id": "note.sample", "title": "Sample"])
        add("order", ["id": "note.sample", "blocks": ["text.sample"]])
        add("block", block(source))
        return replica
    }

    private func edit(_ source: String, version: Int = 1) -> CloudJSON {
        ["kind": "block", "id": "text.sample", "data": block(source), "deleted": false, "baseVersion": version]
    }

    func testRebaseAllOfflineSavesAndKeepIndependentCloudChanges() async throws {
        var original = library("一\n二\n三", version: 1)
        original.enqueue([edit("甲\n二\n三")])
        original.enqueue([edit("甲乙\n二\n三", version: 2)])
        let fresh = library("一\n二\n丙", version: 4)
        let result = try await CloudMerge().rebase(original, onto: fresh)
        let next = try XCTUnwrap(result?.replica)
        XCTAssertEqual(next.cursor, 4)
        XCTAssertEqual(next.pending.count, 1)
        let change = try XCTUnwrap((next.pending[0]["mutations"] as? [CloudJSON])?.first)
        XCTAssertEqual(change["baseVersion"] as? Int, 4)
        XCTAssertEqual((change["data"] as? CloudJSON)?["source"] as? String, "甲乙\n二\n丙")
        XCTAssertNotEqual(next.pending[0]["requestId"] as? String, original.pending[0]["requestId"] as? String)
    }

    func testRejectCompetingEditAndMissingAncestor() async throws {
        var original = library("one", version: 1)
        original.enqueue([edit("local")])
        let concurrent = try await CloudMerge().rebase(original, onto: library("cloud", version: 40))
        XCTAssertNil(concurrent)
        let same = try await CloudMerge().rebase(original, onto: library("local", version: 4))
        XCTAssertEqual(same?.replica.pending.count, 0)
        original.enqueue([edit("stale", version: 1)])
        let stale = try await CloudMerge().rebase(original, onto: library("one", version: 4))
        XCTAssertNil(stale)
    }

    func testPreserveRichTableAndDeletionRecovery() async throws {
        let plain = "| Title |\n| --- |\n| Example |"
        let rich = "<!-- nomi-table-widths: [180] -->\n| Title   |\n| ------- |\n| Example |"
        func pair(_ value: String, _ version: Int) -> CloudReplica {
            var r = library(value, version: version)
            r.records[3]["data"] = ["id": "note.sample", "blocks": ["text.sample", "text.copy"]] as CloudJSON
            r.records.append(["kind": "block", "id": "text.copy", "data": ["id": "text.copy", "source": plain, "type": "markdown"],
                              "deleted": false, "version": 1])
            return r
        }
        var original = pair("original", 1)
        original.enqueue([["kind": "block", "id": "text.sample", "deleted": true, "data": NSNull(), "baseVersion": 1],
                          ["kind": "order", "id": "note.sample", "deleted": false, "baseVersion": 1,
                           "data": ["id": "note.sample", "blocks": ["text.copy"]] as CloudJSON]])
        let result = try await CloudMerge().rebase(original, onto: pair(rich, 4))
        let merged = try XCTUnwrap(result)
        XCTAssertNil(merged.replica.visible["block:text.sample"])
        XCTAssertEqual((merged.replica.visible["block:text.copy"]?["data"] as? CloudJSON)?["source"] as? String, rich)
        XCTAssertTrue(String(decoding: merged.recovery, as: UTF8.self).contains("nomi-table-widths"))
    }

    @MainActor func testFragmentPreviewAcrossDuoLayouts() async throws {
        var original = library("one\ntwo\nthree", version: 1)
        original.enqueue([edit("left\ntwo\nlocal")])
        let fresh = library("right\ntwo\ncloud", version: 4)
        let engine = CloudMerge()
        let response = try await engine.plans(original, onto: fresh)
        let plans = try XCTUnwrap(response)
        XCTAssertEqual(plans.first?.pieces.count, 2)
        XCTAssertEqual(plans.first?.baseVersion, 1)
        XCTAssertEqual(plans.first?.version, 4)
        let review = MobileCloud.Review(original: original, fresh: fresh, sessionID: "test", plans: plans,
                                        notes: original.manuscripts())
        let result = try await review.preview([["left", "cloud"]])
        let notes = result.replica.manuscripts()
        let note = try XCTUnwrap(notes.first)
        XCTAssertEqual(note.body, "left\ntwo\ncloud")
        XCTAssertTrue(String(decoding: result.recovery, as: UTF8.self).contains("right"))
        let invalid = try await engine.rebase(original, onto: fresh, answers: [["left"]])
        XCTAssertNil(invalid)
        let cloud = MobileCloud()
        let poses = [(466,678),(678,466),(678,466),(951,669),(951,669),(669,951),(669,951)]
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        let container = UIViewController()
        window.rootViewController = container
        window.isHidden = false
        defer { window.isHidden = true }
        func descendants(_ view: UIView) -> [UIView] {
            [view] + view.subviews.flatMap { descendants($0) }
        }
        for (index, size) in poses.enumerated() {
            let frame = CGRect(x: 0, y: 0, width: size.0, height: size.1)
            let reviewView = MergeReview(cloud: cloud, review: review)
            let reader = MergeReader(note: note, notes: notes, cloud: cloud)
            for (step, view) in [AnyView(reviewView), AnyView(reader)].enumerated() {
                let host = UIHostingController(rootView: view)
                host.overrideUserInterfaceStyle = index.isMultiple(of: 2) ? .light : .dark
                container.addChild(host)
                host.view.frame = frame
                container.view.addSubview(host.view)
                host.didMove(toParent: container)
                defer {
                    host.willMove(toParent: nil)
                    host.view.removeFromSuperview()
                    host.removeFromParent()
                }
                host.view.layoutIfNeeded()
                try await Task.sleep(for: .milliseconds(140))
                XCTAssertEqual(host.view.bounds.size, frame.size)
                let views = descendants(host.view)
                if step == 0 {
                    XCTAssertTrue(views.contains { $0 is UIScrollView && $0.bounds.width > 0 })
                } else {
                    let web = try XCTUnwrap(views.compactMap { $0 as? WKWebView }.first)
                    var rendered = false
                    for _ in 0..<80 {
                        if let text = try? await web.evaluateJavaScript("document.body.innerText") as? String,
                           text.contains("left"), text.contains("cloud"), !text.contains("right") {
                            rendered = true
                            break
                        }
                        try await Task.sleep(for: .milliseconds(100))
                    }
                    XCTAssertTrue(rendered, "Missing merged body in pose \(index)")
                }
            }
        }
    }
}
