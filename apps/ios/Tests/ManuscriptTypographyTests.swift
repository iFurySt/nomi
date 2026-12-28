import UIKit
import XCTest
@testable import NomiMobile

final class ManuscriptTypographyTests: XCTestCase {
    @MainActor func testReadingControlsIgnoreBounceAndSmallReversals() {
        let controls = ReadingControls()
        controls.moved(from: -36, to: 12, limit: 100)
        XCTAssertFalse(controls.hidden)
        controls.moved(from: 12, to: 48, limit: 100)
        XCTAssertTrue(controls.hidden)
        controls.moved(from: 48, to: 140, limit: 100)
        controls.moved(from: 140, to: 93, limit: 100)
        XCTAssertTrue(controls.hidden)
        controls.moved(from: 93, to: 84, limit: 100)
        XCTAssertFalse(controls.hidden)
    }

    func testBodyScalesSpectralWithDynamicType() {
        for category: UIContentSizeCategory in [.small, .large, .extraExtraLarge, .accessibilityExtraLarge] {
            let traits = UITraitCollection(preferredContentSizeCategory: category)
            let body = ManuscriptTypography.Size.body.font(traits).pointSize
            XCTAssertEqual(ManuscriptTypography.Size.body.font(traits).fontName, "Spectral-Regular")
            XCTAssertEqual(body, UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits).pointSize * 18 / 17, accuracy: 0.01)
            let levels = [ManuscriptTypography.Size.title] + ManuscriptTypography.Size.headings
            let sizes: [CGFloat] = [32, 28, 24, 21, 19, 18, 17]
            let lines: [CGFloat] = [36, 32, 29, 26, 25, 24, 23]
            XCTAssertEqual(levels.count, sizes.count)
            for (index, level) in levels.enumerated() {
                let font = level.font(traits)
                XCTAssertEqual(font.fontName, "Spectral-Bold")
                XCTAssertEqual(font.pointSize, sizes[index] * body / 18, accuracy: 0.01)
                XCTAssertEqual(font.pointSize * level.lineHeight, lines[index] * body / 18, accuracy: 0.01)
            }
            if category == .large {
                XCTAssertEqual(body * ManuscriptTypography.bodyLineHeight, 28, accuracy: 0.01)
            }
        }
    }

    @MainActor func testTrackingOnlyOnBodyHanCharacters() {
        for category: UIContentSizeCategory in [.large, .accessibilityLarge] {
            let traits = UITraitCollection(preferredContentSizeCategory: category)
            let source = "标题\n# 章节\n汉字JD**中文**😀`代码`\n~~~\n示例\n~~~"
            let storage = NSTextStorage(string: source)
            ManuscriptTypography.apply(to: storage, hasTitle: true, changed: nil, traits: traits)
            let expected = ManuscriptTypography.Size.body.font(traits).pointSize / 36
            for i in 0..<storage.length {
                let tracking = storage.attribute(.kern, at: i, effectiveRange: nil) as? CGFloat
                let offset = storage.attribute(NSAttributedString.Key(kCTBaselineOffsetAttributeName as String),
                                               at: i, effectiveRange: nil) as? CGFloat
                if ["汉字", "中文"].contains(where: { NSLocationInRange(i, (source as NSString).range(of: $0)) }) {
                    XCTAssertEqual(tracking ?? 0, expected, accuracy: 0.001)
                    XCTAssertEqual(offset ?? 0, -2 * expected, accuracy: 0.001)
                } else {
                    XCTAssertNil(tracking)
                    XCTAssertNil(offset)
                }
            }
        }
    }

    @MainActor func testProseBlankRowsUseBodyPitchAndHeadingsKeepTheirGap() {
        let traits = UITraitCollection(preferredContentSizeCategory: .large)
        let source = "**Bold line**\n\nPlain after Enter\n\n*Italic line*\n\nPlain after Enter"
        func caretCenters(_ source: String) -> [CGFloat] {
            let text = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 360, height: 640))
            text.text = source
            ManuscriptTypography.apply(to: text.textStorage, hasTitle: false, changed: nil,
                                       traits: traits)
            text.layoutIfNeeded()
            XCTAssertEqual(text.text, source)
            let raw = source as NSString
            var offset = 0
            var result = [CGFloat]()
            while offset < raw.length {
                var end = 0, contentEnd = 0
                raw.getLineStart(nil, end: &end, contentsEnd: &contentEnd, for: NSRange(location: offset, length: 0))
                let line = raw.substring(with: NSRange(location: offset, length: contentEnd - offset))
                if let index = line.firstIndex(where: { $0.isLetter }) {
                    let position = text.position(from: text.beginningOfDocument,
                                                 offset: offset + line[..<index].utf16.count)!
                    result.append(text.caretRect(for: position).midY)
                }
                offset = end
            }
            return result
        }
        let lines = caretCenters(source)
        XCTAssertEqual(lines.count, 4)
        func gap(_ separator: String) -> CGFloat {
            let y = caretCenters("Alpha" + separator + "Bravo")
            return y[1] - y[0]
        }
        let line: CGFloat = 28
        let paragraph = gap("\n\n")
        XCTAssertEqual(gap("\n"), line + 16, accuracy: 1)
        XCTAssertEqual(gap("\r\n"), line + 16, accuracy: 1)
        XCTAssertEqual(gap("  \n"), line, accuracy: 1)
        XCTAssertEqual(paragraph, line * 2, accuracy: 1)
        for item in ["1. ", "- "] {
            let y = caretCenters("Alpha\n\n" + item + "Bravo\n" + item + "Charlie\n\nDelta")
            XCTAssertEqual(y.count, 4)
            for (a, b) in zip(y, y.dropFirst()) {
                XCTAssertEqual(b - a, line + 12, accuracy: 1, item)
            }
            XCTAssertEqual(gap("\n\n\n" + item), paragraph + 12, accuracy: 1)
        }
        for (a, b) in zip(lines, lines.dropFirst()) {
            XCTAssertEqual(b - a, paragraph, accuracy: 1)
        }
        XCTAssertEqual(gap("\r\n \t\r\n"), paragraph, accuracy: 1)
        XCTAssertEqual(gap("\n\n\n") - paragraph, line, accuracy: 1)
        let leadingBlank = caretCenters("\nAlpha").first! - caretCenters("Alpha").first!
        XCTAssertEqual(leadingBlank, line, accuracy: 1)
        let heading = caretCenters("## Alpha\nBravo")
        let separatedHeading = caretCenters("## Alpha\n\nBravo")
        XCTAssertEqual(heading.last!, separatedHeading.last!, accuracy: 1)

    }

    @MainActor func testReturnBeforeFollowingParagraphAndDeleteAreInverse() throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let bounds = scene.coordinateSpace.bounds
        let width = min(ManuscriptTypography.columnWidth, bounds.width - 2 * ManuscriptTypography.gutter)
        let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: width, height: bounds.height))
        print("Paragraph input viewport \(bounds.size), orientation \(scene.effectiveGeometry.interfaceOrientation.rawValue)")
        let title = "可以哦很长的标题" + String(repeating: "x", count: 38) + "哈哈"
        let first = title + "\n可以吗？"
        let second = "其实还可以了"
        func layout() throws -> CGRect {
            ManuscriptTypography.apply(to: view.textStorage, hasTitle: true, changed: nil, traits: view.traitCollection)
            view.resolveParagraphCaret()
            view.layoutIfNeeded()
            return view.caretRect(for: try XCTUnwrap(view.selectedTextRange?.start))
        }
        for separator in ["\n", "\n\n", "\r\n", "\r\n\r\n"] {
            view.text = first + separator + second
            view.selectedRange = NSRange(location: first.utf16.count, length: 0)
            let original = try layout()
            view.insertText("\n")
            let blank = try layout()
            let saved = try XCTUnwrap(view.text) as NSString
            let suffix = view.caretRect(for: try XCTUnwrap(view.position(from: view.beginningOfDocument,
                                        offset: saved.range(of: second).location)))
            XCTAssertGreaterThan(blank.midY, original.midY + 12)
            XCTAssertLessThan(blank.midY, suffix.midY - 12)
            XCTAssertEqual(blank.height, original.height, accuracy: 0.5)
            view.deleteBackward()
            let joined = try layout()
            XCTAssertEqual(view.selectedRange.location, first.utf16.count)
            XCTAssertEqual(joined.midY, original.midY, accuracy: 1)
            XCTAssertEqual(view.text, first + separator + second)
        }
    }

    @MainActor func testMiddleBodyLinePreservesParagraphAndSoftBreakWhileTypingAndReopening() throws {
        let title = "可以哦很长的标题" + String(repeating: "x", count: 34) + "哈哈"
        let upper = title + "\n可以吗？"
        let lower = "其实还可以了"
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first(where: { $0.activationState == .foregroundActive }))
        let bounds = scene.coordinateSpace.bounds
        // The two lateral orientations of each screen share a viewport.
        let viewports = [bounds.size, CGSize(width: 466, height: 678), CGSize(width: 678, height: 466),
                         CGSize(width: 669, height: 951), CGSize(width: 951, height: 669)]
        for viewport in viewports {
            try checkMiddleLine(upper: upper, lower: lower, viewport: viewport)
        }
    }

    @MainActor private func checkMiddleLine(upper: String, lower: String, viewport: CGSize) throws {
        let width = min(ManuscriptTypography.columnWidth, viewport.width - 2 * ManuscriptTypography.gutter)
        for separator in ["\n", "\n\n"] {
            let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: width, height: viewport.height))
            func style(_ changed: NSRange? = nil) {
                ManuscriptTypography.apply(to: view.textStorage, hasTitle: true, changed: changed, traits: view.traitCollection)
                view.resolveParagraphCaret()
                view.layoutIfNeeded()
            }
            func check(_ middle: Int, _ stage: String, above upperOffset: Int = upper.utf16.count) throws {
                let source = view.textStorage.string as NSString
                func center(_ offset: Int) throws -> CGFloat {
                    let p = try XCTUnwrap(view.position(from: view.beginningOfDocument, offset: offset))
                    return view.caretRect(for: p).midY
                }
                let above = try center(middle) - center(upperOffset)
                let below = try center(source.range(of: lower).location) - center(middle)
                print("Body row distances \(viewport) \(stage): \(above), \(below)")
                let body = ManuscriptTypography.Size.body.font(view.traitCollection).pointSize
                let middleRange = source.lineRange(for: NSRange(location: middle, length: 0))
                let filled = !source.substring(with: middleRange).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                let extra = filled ? body * 16 / 18 : 0
                XCTAssertEqual(above, body * ManuscriptTypography.bodyLineHeight + extra, accuracy: 1, stage)
                XCTAssertEqual(below, body * ManuscriptTypography.bodyLineHeight * CGFloat(separator.count) + (separator.count == 1 ? extra : 0), accuracy: 1, stage)
                XCTAssertGreaterThan(above, ManuscriptTypography.Size.body.font(view.traitCollection).lineHeight)
            }
            view.text = upper + separator + lower
            view.selectedRange = NSRange(location: upper.utf16.count, length: 0)
            style()
            view.insertText("\n")
            style(NSRange(location: upper.utf16.count, length: 1))
            XCTAssertEqual(view.text, upper + "\n" + separator + lower)
            let start = view.selectedRange.location
            try check(start, "empty row")
            view.selectedRange = NSRange(location: view.textStorage.length, length: 0)
            view.resolveParagraphCaret()
            try check(start, "caret moved to lower paragraph")
            view.selectedRange = NSRange(location: start, length: 0)
            view.insertText("标题 1")
            style(NSRange(location: start, length: 4))
            try check(view.selectedRange.location, "typed line")
            let saved = view.textStorage.string
            view.text = saved
            style()
            try check(start, "reopened line")
            let titleEnd = start + "标题 1".utf16.count
            view.selectedRange = NSRange(location: titleEnd, length: 0)
            view.insertText("\n")
            style(NSRange(location: titleEnd, length: view.textStorage.length - saved.utf16.count))
            try check(view.selectedRange.location, "empty row after typed line", above: titleEnd)
            view.deleteBackward()
            style()
            XCTAssertEqual(view.text, saved)
            try check(view.selectedRange.location, "after backspace")
        }
    }

    @MainActor func testReturnAtStartOfFollowingLineAndRepeatedDeletes() throws {
        let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 340, height: 500))
        func style() {
            ManuscriptTypography.apply(to: view.textStorage, hasTitle: false, changed: nil, traits: view.traitCollection)
            view.resolveParagraphCaret()
        }
        for gap in ["\n", "\n\n"] {
            let source = "第一句" + gap + "第二句"
            view.text = source
            view.selectedRange = NSRange(location: 3 + gap.utf16.count, length: 0)
            style()
            for _ in 0..<2 {
                view.insertText("\n")
                style()
                XCTAssertEqual(view.selectedRange.location, (view.text as NSString).range(of: "第二句").location)
            }
            for _ in 0..<2 {
                view.deleteBackward()
                style()
            }
            XCTAssertEqual(view.text, source)
            XCTAssertEqual(view.selectedRange.location, 3 + gap.utf16.count)
        }
    }

    @MainActor func testHalfOfEachGapBelongsToEachNativeRow() throws {
        let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 350, height: 600))
        view.includesTitle = true
        view.text = "Title\n第一行\n第二行\n\n正文\n## Heading\n内容\n\n# End"
        ManuscriptTypography.apply(to: view.textStorage, hasTitle: true, changed: nil, traits: view.traitCollection)
        view.layoutIfNeeded()
        let ends = ["Title","第一行","第二行","\n\n正文","正文","Heading","内容","End"].map { text in
            let range = (view.text as NSString).range(of: text)
            return text == "\n\n正文" ? range.location + 1 : NSMaxRange(range)
        }
        let rows = try ends.map { offset in
            view.caretRect(for: try XCTUnwrap(view.position(from: view.beginningOfDocument, offset: offset)))
        }
        for i in 1..<rows.count {
            let mid = (rows[i-1].maxY + rows[i].minY) / 2
            for side in [-1, 1] {
                let point = CGPoint(x: 200, y: mid + CGFloat(side) * 2)
                let hit = try XCTUnwrap(view.closestPosition(to: point))
                XCTAssertEqual(view.offset(from: view.beginningOfDocument, to: hit), ends[side < 0 ? i-1 : i], "row \(i), side \(side)")
            }
        }
    }

    @MainActor func testParagraphGapHasNoCaretAndAnAuthoredEmptyLineDoes() {
        let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 360, height: 640))
        func load(_ source: String) {
            view.text = source
            ManuscriptTypography.apply(to: view.textStorage, hasTitle: false, changed: nil, traits: view.traitCollection)
            view.layoutIfNeeded()
        }
        func place(_ offset: Int) -> Int {
            view.selectedRange = NSRange(location: offset, length: 0)
            view.resolveParagraphCaret()
            return view.selectedRange.location
        }
        for delimiter in ["\n\n", "\r\n \t\r\n"] {
            load("# One" + delimiter + "Second")
            let next = 5 + delimiter.utf16.count
            XCTAssertEqual(place(5), 5)
            XCTAssertEqual(place(next - 1), next)
            XCTAssertEqual(place(next - 1), 5)
            for offset in 6..<next {
                let position = view.position(from: view.beginningOfDocument, offset: offset)!
                let rect = view.caretRect(for: position)
                let hit = view.closestPosition(to: CGPoint(x: 20, y: rect.midY))!
                let tapped = view.offset(from: view.beginningOfDocument, to: hit)
                XCTAssertFalse((6..<next).contains(tapped))
            }
            _ = place(next)
            view.deleteBackward()
            XCTAssertEqual(view.text, "# OneSecond")
        }
        load("A\n\nB")
        XCTAssertEqual(place(2), 2)
        view.insertText("X")
        XCTAssertEqual(view.text, "A\nX\nB")
        load("A\n\n\nB")
        XCTAssertEqual(place(3), 3)
        view.insertText("X")
        XCTAssertEqual(view.text, "A\n\nX\nB")
        load("A\n\n")
        XCTAssertEqual(place(3), 3)
        view.deleteBackward()
        XCTAssertEqual(view.text, "A\n")
    }

    @MainActor func testDeletingVisibleTextAcrossFormattingBoundaries() {
        let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 360, height: 640))
        func check(_ source: String, _ caret: Int, _ expected: String, selected: Int = 0) {
            view.text = source
            ManuscriptTypography.apply(to: view.textStorage, hasTitle: false, changed: nil, traits: view.traitCollection)
            view.selectedRange = NSRange(location: caret, length: selected)
            view.deleteBackward()
            XCTAssertEqual(view.text, expected, source)
        }
        check("*Italic*", 1, "*Italic*")
        check("文\n\n*Italic*", 4, "文\n*Italic*")
        check("A *italic* B", 3, "A*italic* B")
        check("A *italic* B", 10, "A *itali* B")
        check("**bold *猫* bold**", 10, "**bold  bold**")
        check("A ***猫*** B", 9, "A  B")
        check("A <u>猫</u> B", 10, "A  B")
        check("A ~~猫~~ B", 7, "A  B")
        check("A `猫` B", 5, "A  B")
        check("A *abc* xyz", 4, "A *a*yz", selected: 5)
        check("xy *abc*", 1, "x*bc*", selected: 4)
        check("A *👩🏽‍💻* B", ("A *👩🏽‍💻*" as NSString).length, "A  B")
        check("2 * 3", 3, "2  3")
        check("### Heading", 4, "Heading")
        view.text = "*word*"
        ManuscriptTypography.apply(to: view.textStorage, hasTitle: false, changed: nil, traits: view.traitCollection)
        view.selectedRange = NSRange(location: 0, length: 6)
        view.insertText("新")
        XCTAssertEqual(view.text, "*新*")
    }

    @MainActor func testJoiningMatchingStylesWhileEditingVisibleWords() {
        let view = ManuscriptInput()
        func edit(_ source: String, selecting selection: NSRange, replacement: String, expected: String, continued: String) {
            view.text = source
            ManuscriptTypography.apply(to: view.textStorage, hasTitle: false, changed: nil, traits: view.traitCollection)
            view.selectedRange = selection
            if replacement.isEmpty { view.deleteBackward() } else { view.insertText(replacement) }
            XCTAssertEqual(view.text, expected)
            view.insertText("Z")
            XCTAssertEqual(view.text, continued, "continue typing at the join")
        }
        edit("*Alpha* *Bravo*", selecting: NSRange(location: 9, length: 0), replacement: "", expected: "*AlphaBravo*", continued: "*AlphaZBravo*")
        edit("**Alpha** and **Bravo**", selecting: NSRange(location: 5, length: 13), replacement: "新", expected: "**Alp新avo**", continued: "**Alp新Zavo**")
        edit("*Alpha* and *Bravo*", selecting: NSRange(location: 7, length: 5), replacement: "新", expected: "*Alpha*新*Bravo*", continued: "*Alpha*新Z*Bravo*")
    }

    @MainActor func testFormattingBoundaryDeletionHasOneNativeUndoAndRedo() throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let host = try XCTUnwrap(scene.windows.first(where: \.isKeyWindow) ?? scene.windows.first)
        let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 320, height: 140))
        host.addSubview(view)
        defer { view.removeFromSuperview() }
        view.text = "A *italic* B"
        ManuscriptTypography.apply(to: view.textStorage, hasTitle: false, changed: nil, traits: view.traitCollection)
        view.becomeFirstResponder()
        let undo = try XCTUnwrap(view.undoManager)
        view.selectedRange = NSRange(location: 3, length: 0)
        undo.beginUndoGrouping()
        view.deleteBackward()
        undo.endUndoGrouping()
        XCTAssertEqual(view.text, "A*italic* B")
        undo.undo()
        XCTAssertEqual(view.text, "A *italic* B")
        undo.redo()
        XCTAssertEqual(view.text, "A*italic* B")
    }

    @MainActor func testCaretUsesVisibleFontLineHeightAndScalesWithText() throws {
        for category: UIContentSizeCategory in [.large, .accessibilityExtraLarge] {
            let traits = UITraitCollection(preferredContentSizeCategory: category)
            let view = ManuscriptInput(frame: CGRect(x: 0, y: 0, width: 340, height: 600))
            view.traitOverrides.preferredContentSizeCategory = category
            view.text = "Title\n**Bold**\n\n*Italic*\n"
            ManuscriptTypography.apply(to: view.textStorage, hasTitle: true, changed: nil, traits: traits)
            view.typingAttributes = ManuscriptTypography.attributes(size: .body, traits: traits)
            view.layoutIfNeeded()
            for offset in [0, 6, 8, 12, 17, view.textStorage.length] {
                let expected = ceil((offset == 0 ? ManuscriptTypography.Size.title : .body).font(traits).pointSize * 1.2)
                let rect = view.caretRect(for: try XCTUnwrap(view.position(from: view.beginningOfDocument, offset: offset)))
                XCTAssertEqual(rect.height, expected, accuracy: 1, "offset \(offset), \(category.rawValue)")
            }
        }
    }

    func testEditingAnEmptyLineRestylesTheNextSeparator() {
        let traits = UITraitCollection(preferredContentSizeCategory: .extraExtraLarge)
        let storage = NSTextStorage(string: "题\n\nA\n\n\nB\n\n")
        func apply(_ changed: NSRange?) {
            ManuscriptTypography.apply(to: storage, hasTitle: true, changed: changed, traits: traits)
            let reopened = NSTextStorage(string: storage.string)
            ManuscriptTypography.apply(to: reopened, hasTitle: true, changed: nil, traits: traits)
            XCTAssertTrue(storage.isEqual(to: reopened))
        }
        apply(nil)
        for replacement in ["新", ""] {
            let range = NSRange(location: 4, length: replacement.isEmpty ? 1 : 0)
            storage.replaceCharacters(in: range, with: replacement)
            apply(NSRange(location: range.location, length: replacement.utf16.count))
        }
    }

    func testMixedScriptMarkdownKeepsSourceAndStylesAcrossEdits() throws {
        let source = "散步 Walk 🌱\n## 第一段\n这是 **粗体 Bold** 和 *italic*、***both***。\n末段"
        let traits = UITraitCollection(preferredContentSizeCategory: .extraLarge)
        let storage = NSTextStorage(string: source)
        ManuscriptTypography.apply(to: storage, hasTitle: true, changed: nil, traits: traits)
        func font(_ text: String) throws -> UIFont {
            let range = (storage.string as NSString).range(of: text)
            return try XCTUnwrap(storage.attribute(.font, at: range.location, effectiveRange: nil) as? UIFont)
        }
        XCTAssertEqual(storage.string, source)
        XCTAssertTrue(try font("散步").fontDescriptor.symbolicTraits.contains(.traitBold))
        XCTAssertTrue(try font("粗体").fontDescriptor.symbolicTraits.contains(.traitBold))
        XCTAssertEqual(try font("粗体").fontName, "PingFangSC-Semibold")
        XCTAssertEqual(try font("Bold").fontName, "Spectral-Bold")
        XCTAssertEqual(try font("italic").fontName, "Spectral-Italic")
        XCTAssertEqual(try font("both").fontName, "Spectral-BoldItalic")
        XCTAssertGreaterThan(try font("第一段").pointSize, try font("末段").pointSize)
        let bodyRange = (storage.string as NSString).range(of: "末段")
        let paragraph = try XCTUnwrap(storage.attribute(.paragraphStyle, at: bodyRange.location, effectiveRange: nil) as? NSParagraphStyle)
        let bodyFont = try font("末段")
        let leading = ManuscriptTypography.Size.body.font(traits).leading
        XCTAssertEqual(paragraph.minimumLineHeight + leading, bodyFont.pointSize * ManuscriptTypography.bodyLineHeight, accuracy: 0.01)
        let range = (storage.string as NSString).range(of: "粗体")
        storage.replaceCharacters(in: range, with: "新内容")
        ManuscriptTypography.apply(to: storage, hasTitle: true, changed: NSRange(location: range.location, length: 3), traits: traits)
        let reopened = NSTextStorage(string: storage.string)
        ManuscriptTypography.apply(to: reopened, hasTitle: true, changed: nil, traits: traits)
        XCTAssertTrue(storage.isEqual(to: reopened))
    }
}
