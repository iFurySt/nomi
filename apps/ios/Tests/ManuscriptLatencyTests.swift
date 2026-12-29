import SwiftUI
import XCTest
@testable import NomiMobile

extension ManuscriptRenderingTests {
    @MainActor func testNativeInputLatency() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for lines in [20, 600] {
            var note = Manuscript()
            note.title = "Title"
            note.body = String(repeating: "正文 Sample 文字内容 1234567890 记录学习过程以及一些中英文混排文字\n", count: lines) + "末尾"
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window, useProductionLayout: true)
            input.selectedRange = NSRange(location: input.textStorage.length, length: 0)
            input.layoutIfNeeded()
            // A full restyle erases this unrelated paragraph attribute.
            let probe = NSAttributedString.Key("test.unrelated")
            input.textStorage.addAttribute(probe, value: true, range: NSRange(location: 6, length: 1))
            var expected = note.body
            var times: [String: [Double]] = [:]
            func measure(_ name: String, _ run: () -> Void) {
                let start = CACurrentMediaTime()
                run()
                input.layoutIfNeeded()
                times[name, default: []].append(1000 * (CACurrentMediaTime() - start))
            }
            for i in 0..<12 {
                measure("insert") { input.insertText("字") }
                measure("delete") { input.deleteBackward() }
                measure("marked") { input.setMarkedText("wo", selectedRange: NSRange(location: 2, length: 0)) }
                measure("commit") { input.insertText("我") }
                expected += "我"
                XCTAssertEqual(note.body, expected, "round \(i)")
                XCTAssertNotNil(input.textStorage.attribute(probe, at: 6, effectiveRange: nil))
                await Task.yield()
            }
            for name in times.keys.sorted() {
                let ms = times[name]!.sorted()
                print("InputLatency", lines, name, "median", ms[ms.count / 2], "max", ms.last!)
            }
            input.resignFirstResponder()
            window.isHidden = true
        }
    }

    @MainActor func testIncrementalInputAcrossDuoViewports() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        for (pose, width, height, left, right) in duoViewports + splits {
            var note = Manuscript()
            note.title = "Title"
            note.body = "开头\n甲乙\n后一行\n末尾"
            let input = try openEditor(Binding(get: { note }, set: { note = $0 }), in: window, useProductionLayout: true)
            input.frame.size = CGSize(width: width, height: height)
            input.textContainerInset = UIEdgeInsets(top: 8, left: left, bottom: 0, right: right)
            input.selectedRange = NSRange(location: 9, length: 2)
            input.setMarkedText("wo", selectedRange: NSRange(location: 2, length: 0))
            input.insertText("我🌿")
            XCTAssertEqual(note.body, "开头\n我🌿\n后一行\n末尾", pose)
            input.deleteBackward()
            XCTAssertEqual(note.body, "开头\n我\n后一行\n末尾", pose)
            input.insertText("\n### 标题\n正文")
            input.layoutIfNeeded()
            let actual = input.textStorage
            // Compare identical TextKit stacks. Standalone NSTextStorage
            // substitutes fallback fonts for CJK when fixing attributes.
            let referenceView = UITextView(usingTextLayoutManager: true)
            referenceView.text = actual.string
            let reference = referenceView.textStorage
            ManuscriptTypography.apply(to: reference, hasTitle: true, changed: nil, traits: input.traitCollection)
            for offset in 0..<reference.length {
                for key in [NSAttributedString.Key.font, .paragraphStyle, .kern, ManuscriptTypography.proseBreak] {
                    let value = actual.attribute(key, at: offset, effectiveRange: nil) as? NSObject
                    let expected = reference.attribute(key, at: offset, effectiveRange: nil) as? NSObject
                    XCTAssertEqual(value, expected, "\(pose) \(offset) \(key)")
                }
            }
            input.resignFirstResponder()
            window.isHidden = true
        }
    }
}
