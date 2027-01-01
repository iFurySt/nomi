import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

final class ManuscriptSearchTests: XCTestCase {
    func testNativeSegmentationKeepsLiteralHitsAndRespectsScope() async throws {
        let engine = ManuscriptSearchEngine()
        let key = "test.search." + UUID().uuidString
        var exact = Manuscript(), title = Manuscript(), body = Manuscript(), split = Manuscript()
        exact.title = "数据库备份"
        exact.body = "数据库备份"
        title.title = "数据库自动备份"
        body.title = "操作说明"
        body.usesBlockEditor = true
        body.parts = [.init(id: "a", editable: true, text: "首页"),
                      .init(id: "b", editable: true, text: "## 怎么备份生产数据库")]
        split.title = "数据库"
        split.body = "备份"
        let docs = [split, body, title, exact].map(SearchDocument.init)
        for scope in ["all", "title", "body"] {
            let literal = await engine.matches(docs, in: key, query: exact.title, scope: scope)
            XCTAssertEqual(literal.map(\.id), [exact.id])
            let related = await engine.related(docs, in: key, query: exact.title, scope: scope, excluding: literal)
            let expected = scope == "all" ? [title.id, body.id] : [scope == "body" ? body.id : title.id]
            XCTAssertEqual(related.map(\.id), expected)
            XCTAssertEqual(related.first?.terms, ["数据库", "备份"])
            if scope != "title" {
                XCTAssertEqual(related.last?.snippet, "怎么备份生产数据库")
                XCTAssertEqual(related.last?.block, 1)
            }
        }
        let explicit = await engine.matches(docs, in: key, query: "数据库 备份", scope: "all")
        XCTAssertEqual(explicit.count, 4)
        for query in ["", "数据库 备份", "数据库/备份", "English", String(repeating: "数据库备份", count: 10)] {
            let skipped = await engine.related(docs, in: key, query: query, scope: "all", excluding: [])
            XCTAssertTrue(skipped.isEmpty)
        }
        _ = await engine.matches([], in: key + ".other", query: "", scope: "all")
        let stale = await engine.related(docs, in: key, query: exact.title, scope: "all", excluding: [])
        XCTAssertTrue(stale.isEmpty)
    }

    func testRankingAndPersistence() async throws {
        let key = "test.search." + UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: key) }
        let engine = ManuscriptSearchEngine()
        var exact = Manuscript(), other = Manuscript(), article = Manuscript()
        exact.title = "Info"
        other.title = "Personal Information"
        article.title = "NGINX"
        article.usesBlockEditor = true
        article.parts = [.init(id: "a", editable: true, text: "首页"),
                         .init(id: "b", editable: true, text: "## 部署 info")]
        let documents = [article, other, exact].map(SearchDocument.init)
        let hits = await engine.matches(documents, in: key, query: "INFO", scope: "all")
        XCTAssertEqual(hits.map(\.id), [exact.id, other.id, article.id])
        XCTAssertEqual(hits.last?.block, 1)
        XCTAssertEqual(hits.last?.snippet, "部署 info")
        let mixed = await engine.matches(documents, in: key, query: "部署 nginx", scope: "all")
        XCTAssertEqual(mixed.map(\.id), [article.id])
        let title = await engine.matches(documents, in: key, query: "info", scope: "title")
        let body = await engine.matches(documents, in: key, query: "info", scope: "body")
        XCTAssertEqual(title.map(\.id), [exact.id, other.id])
        XCTAssertEqual(body.map(\.id), [article.id])
        for _ in 0..<3 {
            await engine.record(.choose, in: key, id: other.id, query: "info", position: 1)
        }
        await engine.record(.visit, in: key, id: other.id)
        let restarted = ManuscriptSearchEngine()
        let learned = await restarted.matches(documents, in: key, query: "info", scope: "all")
        XCTAssertEqual(learned.first?.id, other.id)
        let recent = await restarted.matches(documents, in: key, query: "", scope: "all")
        XCTAssertEqual(recent.map(\.id), [other.id])
        let isolated = await restarted.matches(documents, in: key + ".other", query: "info", scope: "all")
        XCTAssertEqual(isolated.first?.id, exact.id)
        let reduced = await restarted.matches([SearchDocument(exact)], in: key, query: "info", scope: "all")
        XCTAssertEqual(reduced.map(\.id), [exact.id])
    }

    @MainActor func testRevealInBothReaders() async throws {
        let target = SearchTarget(match: try XCTUnwrap(ManuscriptMatch([
            "id": UUID().uuidString, "terms": ["target"], "line": "target", "block": 0
        ])), query: "target", space: "test")
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let window = UIWindow(windowScene: scene)
        let field = UITextView(frame: CGRect(x: 0, y: 0, width: 320, height: 300))
        field.text = "target\n" + String(repeating: "paragraph\n", count: 100) + "target"
        let original = field.text
        let controller = UIViewController()
        window.rootViewController = controller
        controller.view.addSubview(field)
        window.isHidden = false
        defer { window.isHidden = true }
        field.layoutIfNeeded()
        target.highlight(in: field, includesTitle: true, scrolls: true)
        XCTAssertGreaterThan(field.contentOffset.y, 100)
        XCTAssertEqual(field.text, original)
        XCTAssertFalse(field.isFirstResponder)

        let commands = ManuscriptPreview.Commands()
        let preview = ManuscriptPreview(title: "Reader", blocks: [
            .init(key: "", source: String(repeating: "- item\n", count: 100) + "\n## target", editable: true)
        ], scrolls: true, margins: EdgeInsets(), readOnly: false, editing: false, focus: nil, commands: commands,
           edit: {}, change: { _, _, _ in XCTFail("Search edited a note") }, updateUndo: { _, _, _ in },
           toggleTask: { _, _ in }, tableHeaders: .constant(nil), height: .constant(0))
        window.rootViewController = UIHostingController(rootView: preview.environment(\.searchTarget, target))
        let scrolled = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            (commands.web?.scrollView.contentOffset.y ?? 0) > 100
        }, object: nil)
        await fulfillment(of: [scrolled], timeout: 10)
        let web = try XCTUnwrap(commands.web)
        let marked = try await web.evaluateJavaScript("CSS.highlights.has('nomi-search')")
        XCTAssertEqual(marked as? Bool, true)
    }
}
