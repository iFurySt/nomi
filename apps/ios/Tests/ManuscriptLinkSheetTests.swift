import SwiftUI
import XCTest
@testable import NomiMobile

@MainActor
final class ManuscriptLinkSheetTests: XCTestCase {
    private struct Presenter: View {
        let draft: ManuscriptLink
        let compact: Bool
        @State private var visible = false

        var body: some View {
            Color.clear.onAppear { visible = true }
                .sheet(isPresented: $visible) {
                    ManuscriptLinkEditor(session: draft, compact: compact) { _ in XCTFail("Unexpected edit") }
                }
        }
    }

    func testFittedLinkSheetAcrossDuoViewports() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive })
        let address = "https://example.org/" + String(repeating: "abcde/", count: 20)
        let draft = try XCTUnwrap(ManuscriptLink(key: "", source: "[资料](\(address))", selection: NSRange(location: 1, length: 0)))
        let poses = [
            ("cover", 466, 678, true), ("cover-left", 678, 466, true), ("cover-right", 678, 466, true),
            ("inner", 951, 669, false), ("inner-inverted", 951, 669, false),
            ("inner-left", 669, 951, false), ("inner-right", 669, 951, false)
        ]
        for (pose, width, height, compact) in poses {
            let window = UIWindow(windowScene: scene)
            defer { window.isHidden = true }
            window.bounds.size = CGSize(width: width, height: height)
            window.overrideUserInterfaceStyle = pose.contains("right") ? .dark : .light
            window.traitOverrides.horizontalSizeClass = compact ? .compact : .regular
            window.traitOverrides.verticalSizeClass = height < 500 ? .compact : .regular
            let controller = UIHostingController(rootView: Presenter(draft: draft, compact: compact))
            window.rootViewController = controller
            window.isHidden = false
            for _ in 0..<100 {
                try await Task.sleep(for: .milliseconds(50))
                if let sheet = controller.presentedViewController, sheet.view.window != nil,
                   sheet.transitionCoordinator == nil, !sheet.isBeingPresented { break }
            }
            let sheet = try XCTUnwrap(controller.presentedViewController, pose)
            XCTAssertEqual(Int(window.bounds.width), width, pose)
            XCTAssertEqual(Int(window.bounds.height), height, pose)
            let rect = sheet.view.convert(sheet.view.bounds, to: window)
            XCTAssertGreaterThanOrEqual(rect.height, 160, pose)
            XCTAssertLessThan(rect.height, window.bounds.height - 40, pose)
            XCTAssertTrue(window.bounds.insetBy(dx: -1, dy: -1).contains(rect), "\(pose) \(rect)")
            func fields(_ view: UIView) -> [UITextField] {
                if let input = view as? UITextField { return [input] }
                return view.subviews.flatMap(fields)
            }
            let inputs = fields(sheet.view)
            XCTAssertEqual(inputs.count, 2, pose)
            for input in inputs {
                XCTAssertTrue(rect.contains(input.convert(input.bounds, to: window)), pose)
            }
        }
    }
}
