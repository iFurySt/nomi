import SwiftUI
import XCTest
@testable import NomiMobile

@MainActor
final class PropertySheetTests: XCTestCase {
    private final class Host: ObservableObject {
        @Published var session: PropertySession?
    }

    private struct Presenter: View {
        @ObservedObject var host: Host
        @Environment(\.horizontalSizeClass) var horizontal
        @Environment(\.verticalSizeClass) var vertical

        var body: some View {
            Color.white.sheet(item: $host.session) { session in
                PropertyEditor(session: session, compact: horizontal == .compact || vertical == .compact) { _, _ in }
                    .id(session.id)
            }
        }
    }

    func testReopeningChoicesKeepsFittedHeight() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let host = Host()
        let window = UIWindow(windowScene: scene)
        let controller = UIHostingController(rootView: Presenter(host: host))
        window.rootViewController = controller
        window.isHidden = false
        defer { window.isHidden = true }

        let single = ManuscriptProperty(key: "文体", type: .select, options: ["随笔", "游记", "诗歌", "小说"], values: ["随笔"])
        let multi = ManuscriptProperty(key: "线索", type: .multi, options: ["春天", "向日葵", "夏天", "秋天", "冬天", "季节"],
                                       values: ["春天", "向日葵"])
        let long = ManuscriptProperty(key: "分类", type: .select, options: (1...30).map { "Item \($0)" })
        var note = Manuscript()
        note.properties = [single, multi, long]
        let schema = ManuscriptProperties(note, in: [note])
        var heights: [String: CGFloat] = [:]
        for (field, definition) in [(single, false), (multi, false), (long, false), (long, true), (single, false), (multi, false)] {
            host.session = PropertySession(note: note, schema: schema, field: field, conversion: nil, definition: definition)
            for _ in 0..<120 {
                try await Task.sleep(for: .milliseconds(50))
                if let sheet = controller.presentedViewController, sheet.view.window != nil,
                   sheet.transitionCoordinator == nil, !sheet.isBeingPresented { break }
            }
            let sheet = try XCTUnwrap(controller.presentedViewController)
            let height = sheet.view.bounds.height
            if definition {
                // Even a thirty-option property only needs two rows to edit its name/type.
                XCTAssertLessThan(height, 220)
                XCTAssertGreaterThan(height, 90)
            } else {
                XCTAssertGreaterThan(height, 260)
                XCTAssertLessThan(height, window.bounds.height - 48, field.key)
                if let previous = heights[field.id] {
                    XCTAssertEqual(height, previous, accuracy: 1, field.key)
                }
                heights[field.id] = height
            }
            host.session = nil
            for _ in 0..<120 where controller.presentedViewController != nil {
                try await Task.sleep(for: .milliseconds(50))
            }
            XCTAssertNil(controller.presentedViewController)
        }
    }
}
