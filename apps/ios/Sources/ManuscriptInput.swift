import UIKit

final class ManuscriptInput: UITextView {
    // System highlights join touching lines. Keep each visual line of code separate.
    override func drawTextHighlightBackground(for textRange: NSTextRange, origin: CGPoint) {
        guard let layout = textLayoutManager else { return }
        let start = layout.documentRange.location
        let visible = NSRange(location: layout.offset(from: start, to: textRange.location),
                              length: layout.offset(from: textRange.location, to: textRange.endLocation))
        ManuscriptTypography.codeBackground.setFill()
        textStorage.enumerateAttribute(.textHighlightStyle, in: visible) { value, range, _ in
            guard value != nil, let font = self.textStorage.attribute(.font, at: range.location, effectiveRange: nil) as? UIFont,
                  let from = layout.location(start, offsetBy: range.location),
                  let to = layout.location(from, offsetBy: range.length),
                  let code = NSTextRange(location: from, end: to) else { return }
            layout.enumerateTextSegments(in: code, type: .standard, options: [.rangeNotRequired]) { _, rect, baseline, _ in
                let box = CGRect(x: rect.minX + origin.x, y: rect.minY + baseline - font.ascender + origin.y,
                                 width: rect.width, height: font.ascender - font.descender)
                    .insetBy(dx: -font.pointSize * ManuscriptTypography.codeInset, dy: -font.pointSize * 0.09)
                UIBezierPath(roundedRect: box, cornerRadius: 4).fill()
                return true
            }
        }
    }

    lazy var headingFolds = HeadingFolds(self)
    var includesTitle = false
    var format: ((ManuscriptFormat) -> Void)?
    var backFromStart: (() -> Void)?
    var pasteTable: ((String) -> Bool)?

    // The marker stays concealed in TextKit. Paint a non-editable label at
    // the insertion point without adding characters or changing undo ranges.
    private var headingHint: UILabel?

    func updateHeadingHint() {
        headingFolds.show(at: isFirstResponder && markedTextRange == nil && selectedRange.length == 0 ? selectedRange.location : nil)
        let index = selectedRange.location
        guard isFirstResponder, markedTextRange == nil, selectedRange.length == 0,
              index > 0, index <= textStorage.length,
              let level = textStorage.attribute(ManuscriptTypography.emptyHeading, at: index - 1,
                                                effectiveRange: nil) as? Int,
              let caret = selectedTextRange?.start else {
            headingHint?.isHidden = true
            return
        }
        let label = headingHint ?? UILabel()
        if headingHint == nil {
            label.isUserInteractionEnabled = false
            label.isAccessibilityElement = false
            label.textColor = .placeholderText
            addSubview(label)
            headingHint = label
        }
        let pointSize = ManuscriptTypography.Size.headings[level - 1].font(traitCollection).pointSize
        label.font = .systemFont(ofSize: pointSize, weight: .medium)
        label.text = "H\(level)"
        label.sizeToFit()
        label.isHidden = false
        positionHint(label, at: caret)
    }

    private func positionHint(_ label: UILabel, at caret: UITextPosition) {
        let rect = caretRect(for: caret)
        label.frame.origin = CGPoint(x: rect.minX, y: rect.midY - label.bounds.height / 2)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        headingFolds.positionButton()
        if let label = headingHint, !label.isHidden, let caret = selectedTextRange?.start {
            positionHint(label, at: caret)
        }
    }

    private var lastCaret = 0
    // Both a soft break and a paragraph boundary can surround the same new
    // blank line. Retain the immediate inverse for the keyboard's next Delete.
    private var insertedBreak: (range: NSRange, caret: Int, source: String)?

    // The compact line still has source offsets, but the insertion points on
    // screen belong to the paragraphs on either side of it.
    private func paragraphBreak(at offset: Int) -> NSRange? {
        guard offset > 0, offset < textStorage.length,
              textStorage.attribute(ManuscriptTypography.paragraphSeparator, at: offset, effectiveRange: nil) != nil else { return nil }
        let text = textStorage.string as NSString
        var start = 0, end = 0, contentEnd = 0
        text.getLineStart(&start, end: &end, contentsEnd: &contentEnd, for: NSRange(location: offset, length: 0))
        guard start > 0, contentEnd < end,
              text.substring(with: NSRange(location: start, length: contentEnd - start)).allSatisfy({ $0 == " " || $0 == "\t" }) else { return nil }
        var previousEnd = 0
        text.getLineStart(nil, end: nil, contentsEnd: &previousEnd, for: NSRange(location: start - 1, length: 0))
        return NSRange(location: previousEnd, length: end - previousEnd)
    }

    private func emptyListParagraph(at index: Int) -> NSRange? {
        guard index >= 0, index < textStorage.length else { return nil }
        var range = NSRange()
        guard textStorage.attribute(ManuscriptTypography.emptyListParagraph, at: index, effectiveRange: &range) != nil else { return nil }
        return range
    }

    func resolveParagraphCaret() {
        let range = selectedRange
        guard markedTextRange == nil, range.location != NSNotFound else { return }
        defer { lastCaret = selectedRange.location }
        guard range.length == 0 else { return }
        var marker = NSRange()
        if range.location < textStorage.length,
           textStorage.attribute(ManuscriptTypography.nextListMarker, at: range.location, effectiveRange: &marker) != nil {
            // The marker is presentation. A tap or a vertical move into its
            // gutter lands at the first editable character.
            selectedRange = NSRange(location: NSMaxRange(marker), length: 0)
        } else if let blank = emptyListParagraph(at: range.location - 1) {
            selectedRange = NSRange(location: blank.location, length: 0)
        } else if let gap = paragraphBreak(at: range.location) {
            selectedRange = NSRange(location: range.location < lastCaret ? gap.location : NSMaxRange(gap), length: 0)
        } else if let syntax = hiddenSyntax(at: range.location), range.location > syntax.location {
            selectedRange = NSRange(location: range.location < lastCaret ? syntax.location : NSMaxRange(syntax), length: 0)
        }
    }

    // When the keyboard first composes on a reopened blank row, UIKit may
    // inherit typing attributes from the compact paragraph break to its left.
    // Set the destination style before UIKit lays out the first marked glyph.
    private func prepareEmptyLineForComposition() {
        guard markedTextRange == nil, selectedRange.length == 0 else { return }
        if let blank = emptyListParagraph(at: selectedRange.location) {
            selectedRange = blank
            return
        }
        if let separator = trailingListSeparator() { super.insertText(separator) }
        let index = selectedRange.location
        let source = textStorage.string as NSString
        guard index > 0, index <= source.length,
              index == source.length || [10, 13].contains(source.character(at: index)) else { return }
        let previous = textStorage.attributes(at: index - 1, effectiveRange: nil)
        let followsProse = previous[ManuscriptTypography.proseBreak] != nil
        guard followsProse || previous[ManuscriptTypography.paragraphSeparator] != nil else { return }
        let body = ManuscriptTypography.attributes(size: .body, traits: traitCollection)
        // Preserve the blank's spacing below the marked text. The previous
        // row already supplies the gap above it.
        if index < source.length, let paragraph = body[.paragraphStyle] as? NSMutableParagraphStyle,
           let current = textStorage.attribute(.paragraphStyle, at: index, effectiveRange: nil) as? NSParagraphStyle {
            paragraph.paragraphSpacing = current.paragraphSpacing
        }
        var attributes = typingAttributes
        attributes.removeValue(forKey: ManuscriptTypography.proseBreak)
        attributes.removeValue(forKey: ManuscriptTypography.paragraphSeparator)
        attributes[.font] = body[.font]
        attributes[.paragraphStyle] = body[.paragraphStyle]
        typingAttributes = attributes
    }

    override func setMarkedText(_ markedText: String?, selectedRange: NSRange) {
        if let markedText, !markedText.isEmpty { prepareEmptyLineForComposition() }
        super.setMarkedText(markedText, selectedRange: selectedRange)
    }

    override func setAttributedMarkedText(_ markedText: NSAttributedString?, selectedRange: NSRange) {
        if let markedText, markedText.length > 0 { prepareEmptyLineForComposition() }
        super.setAttributedMarkedText(markedText, selectedRange: selectedRange)
    }

    override func closestPosition(to point: CGPoint) -> UITextPosition? {
        guard let hit = super.closestPosition(to: point) else { return nil }
        let upper: CGRect, lower: CGRect
        if let gap = paragraphBreak(at: offset(from: beginningOfDocument, to: hit)),
           let before = position(from: beginningOfDocument, offset: gap.location),
           let after = position(from: beginningOfDocument, offset: NSMaxRange(gap)) {
            upper = caretRect(for: before)
            lower = caretRect(for: after)
        } else {
            // TextKit assigns the entire paragraph margin to one row. Compare
            // the visible caret edges, including when the fonts differ.
            let row = caretRect(for: hit)
            guard point.y < row.minY || point.y > row.maxY else { return hit }
            let above = point.y < row.minY
            guard let adjacent = position(from: hit, in: above ? .up : .down, offset: 1) else { return hit }
            let other = caretRect(for: adjacent)
            (upper, lower) = above ? (other, row) : (row, other)
            guard point.y >= upper.maxY, point.y <= lower.minY else { return hit }
        }
        let y = point.y < (upper.maxY + lower.minY) / 2 ? upper.midY : lower.midY
        return super.closestPosition(to: CGPoint(x: point.x, y: y)) ?? hit
    }

    // UIKit moves by visual lines, including soft wraps. A compact Markdown
    // separator represents spacing, not the following editable row.
    func keyboardLines() -> (caret: CGRect, nextBottom: CGFloat)? {
        guard let end = selectedTextRange?.end else { return nil }
        let caret = caretRect(for: end)
        var next = position(from: end, in: .down, offset: 1)
        if let position = next,
           let gap = paragraphBreak(at: offset(from: beginningOfDocument, to: position)) {
            next = self.position(from: beginningOfDocument, offset: NSMaxRange(gap))
        }
        return (caret, next.map { caretRect(for: $0).maxY } ?? caret.maxY)
    }

    override func paste(_ sender: Any?) {
        if let data = UIPasteboard.general.data(forPasteboardType: ManuscriptFormat.tablePasteboardType),
           let markdown = String(data: data, encoding: .utf8), pasteTable?(markdown) == true { return }
        super.paste(sender)
    }

    private func hiddenSyntax(at index: Int) -> NSRange? {
        guard index >= 0, index < textStorage.length else { return nil }
        var span = NSRange()
        guard textStorage.attribute(ManuscriptTypography.inlineSyntax, at: index, effectiveRange: &span) != nil else { return nil }
        return span
    }

    override func caretRect(for position: UITextPosition) -> CGRect {
        let rect = super.caretRect(for: position)
        guard rect.height > 0, !rect.isInfinite else { return rect }
        let source = textStorage.string as NSString
        let offset = self.offset(from: beginningOfDocument, to: position)
        let previous = (hiddenSyntax(at: offset - 1)?.location ?? offset) - 1
        // TextKit can land on the concealed Markdown prefix when approaching
        // a heading from above. Measure the visible text for the gap midpoint.
        var next = offset
        var prefix = NSRange()
        if next < source.length,
           textStorage.attribute(ManuscriptTypography.blockPrefix, at: next, effectiveRange: &prefix) != nil {
            next = NSMaxRange(prefix)
        }
        next = hiddenSyntax(at: next).map(NSMaxRange) ?? next
        let font = [previous, next].compactMap { index -> UIFont? in
            guard index >= 0, index < source.length, ![10, 13].contains(source.character(at: index)),
                  textStorage.attribute(ManuscriptTypography.paragraphSeparator, at: index, effectiveRange: nil) == nil,
                  let font = textStorage.attribute(.font, at: index, effectiveRange: nil) as? UIFont,
                  font.pointSize >= 1 else { return nil }
            return font
        }.first
        let typingFont = typingAttributes[.font] as? UIFont
        let typingGap = typingAttributes[ManuscriptTypography.paragraphSeparator] != nil
        let fallback = typingFont.flatMap { !typingGap && $0.pointSize >= 1 ? $0 : nil } ?? ManuscriptTypography.Size.body.font(traitCollection)
        let newlineFont = [next, previous].compactMap { index -> UIFont? in
            guard index >= 0, index < source.length, [10, 13].contains(source.character(at: index)),
                  textStorage.attribute(ManuscriptTypography.paragraphSeparator, at: index, effectiveRange: nil) == nil else { return nil }
            return textStorage.attribute(.font, at: index, effectiveRange: nil) as? UIFont
        }.first
        let emptyBody = offset > 0 && offset <= source.length && [10, 13].contains(source.character(at: offset - 1))
        let lineFont = font ?? newlineFont ?? (emptyBody ? ManuscriptTypography.Size.body.font(traitCollection) : fallback)
        // Spectral includes generous leading. The insertion bar follows the
        // type size, not the full distance between successive baselines.
        let height = min(ceil(lineFont.lineHeight), ManuscriptTypography.caretHeight(for: lineFont.pointSize))
        return CGRect(x: rect.minX, y: rect.midY - height / 2, width: rect.width, height: height)
    }

    // Translate the visible selection into a single native edit so UIKit owns
    // undo, keyboard notifications and composition. Partial runs keep their
    // delimiters; removing the last glyph removes both ends of its wrapper.
    private func replaceVisibleSelection(_ selection: NSRange, with value: String) {
        let source = textStorage.string as NSString
        var lower = selection.location, upper = NSMaxRange(selection)
        while lower < upper, let span = hiddenSyntax(at: lower) { lower = min(upper, NSMaxRange(span)) }
        while lower < upper, let span = hiddenSyntax(at: upper - 1) { upper = max(lower, span.location) }
        guard lower < upper else { return }
        let visible = NSRange(location: lower, length: upper - lower)
        var affected = visible
        var keep: [NSRange] = []
        let pairs = ManuscriptTypography.delimiterPairs(in: textStorage, intersecting: selection)
        for pair in pairs {
            let inner = NSRange(location: NSMaxRange(pair.open), length: pair.close.location - NSMaxRange(pair.open))
            if (value.isEmpty || lower < pair.open.location) && NSIntersectionRange(affected, inner) == inner {
                affected = NSUnionRange(affected, NSUnionRange(pair.open, pair.close))
            } else {
                for marker in [pair.open, pair.close] {
                    let overlap = NSIntersectionRange(visible, marker)
                    if overlap.length > 0 { keep.append(overlap) }
                }
            }
        }
        // Joining two surviving runs of the same style also joins their
        // wrappers. Otherwise the touching closing/opening stars become ink.
        let affectedEnd = NSMaxRange(affected)
        if let left = pairs.first(where: {
            NSMaxRange($0.open) < affected.location && NSMaxRange($0.close) >= affected.location && $0.close.location < affectedEnd
        }), let right = pairs.first(where: {
            NSMaxRange(left.close) <= $0.open.location && $0.open.location <= affectedEnd && affectedEnd < $0.close.location
        }), (value.isEmpty || lower < left.close.location),
           source.substring(with: left.open) == source.substring(with: right.open),
           source.substring(with: left.close) == source.substring(with: right.close),
           keep.allSatisfy({ $0 == left.close || $0 == right.open }) {
            affected = NSUnionRange(affected, NSUnionRange(left.close, right.open))
            keep.removeAll()
        }
        let retained = keep.sorted { $0.location < $1.location }.map(source.substring(with:)).joined()
        // Replacing the precise range also prevents UIKit smart-delete from taking an adjacent space.
        replaceSource(affected, with: value + retained, caret: affected.location + value.utf16.count)
    }

    private func selectionTouchesInlineSyntax(_ range: NSRange) -> Bool {
        guard range.length > 0 else { return false }
        if hiddenSyntax(at: range.location - 1) != nil || hiddenSyntax(at: NSMaxRange(range)) != nil { return true }
        var found = false
        textStorage.enumerateAttribute(ManuscriptTypography.inlineSyntax, in: range) { value, _, stop in
            if value != nil { found = true; stop.pointee = true }
        }
        return found
    }

    private func replaceSource(_ range: NSRange, with text: String, caret: Int) {
        guard let start = position(from: beginningOfDocument, offset: range.location),
              let end = position(from: start, offset: range.length),
              let inputRange = textRange(from: start, to: end) else { return }
        super.replace(inputRange, withText: text)
        selectedRange = NSRange(location: caret, length: 0)
    }

    // The title is plain text. Keep source syntax and the compact Markdown
    // paragraph gap out of it, while preserving any additional authored rows.
    private func joinFirstBodyLine(at boundary: Int) -> Bool {
        let source = textStorage.string as NSString
        var bodyStart = 0, titleEnd = 0
        source.getLineStart(nil, end: &bodyStart, contentsEnd: &titleEnd, for: NSRange(location: 0, length: 0))
        guard bodyStart == boundary, titleEnd < bodyStart else { return false }
        var lineEnd = 0, contentEnd = 0
        source.getLineStart(nil, end: &lineEnd, contentsEnd: &contentEnd, for: NSRange(location: bodyStart, length: 0))
        let content = NSRange(location: bodyStart, length: contentEnd - bodyStart)
        let plain = ManuscriptTypography.titleText(from: source.substring(with: content), traits: traitCollection)
        var replaceEnd = contentEnd
        // Joining into the title absorbs one Markdown paragraph delimiter.
        // Keep any further authored rows, even when the body uses full-height lines.
        if content.length > 0, lineEnd < source.length, !source.substring(with: content).isBlankManuscriptRow {
            var nextEnd = 0, nextContent = 0
            source.getLineStart(nil, end: &nextEnd, contentsEnd: &nextContent, for: NSRange(location: lineEnd, length: 0))
            if nextContent < nextEnd && source.substring(with: NSRange(location: lineEnd, length: nextContent - lineEnd))
                .allSatisfy({ $0 == " " || $0 == "\t" }) {
                replaceEnd = nextContent
            }
        }
        replaceSource(NSRange(location: titleEnd, length: replaceEnd - titleEnd), with: plain, caret: titleEnd)
        return true
    }

    // If the body starts with an authored blank row, splitting a nonempty tail
    // off the title adds a Markdown paragraph before that row.
    private func splitTitleBeforeBlankRow(at caret: Int) -> Bool {
        let source = textStorage.string as NSString
        var bodyStart = 0, titleEnd = 0
        source.getLineStart(nil, end: &bodyStart, contentsEnd: &titleEnd, for: NSRange(location: 0, length: 0))
        guard caret < titleEnd, bodyStart < source.length else { return false }
        var rowEnd = 0, contentEnd = 0
        source.getLineStart(nil, end: &rowEnd, contentsEnd: &contentEnd, for: NSRange(location: bodyStart, length: 0))
        let row = NSRange(location: bodyStart, length: contentEnd - bodyStart)
        let suffix = NSRange(location: caret, length: titleEnd - caret)
        guard contentEnd < rowEnd, source.substring(with: row).allSatisfy({ $0 == " " || $0 == "\t" }),
              source.rangeOfCharacter(from: .whitespaces.inverted, range: suffix).location != NSNotFound else { return false }
        let separator = source.substring(with: NSRange(location: titleEnd, length: bodyStart - titleEnd))
        replaceSource(suffix, with: separator + source.substring(with: suffix) + separator, caret: caret + separator.utf16.count)
        return true
    }

    private enum ListKey { case enter, backspace }

    // A final empty row only needs one line ending. Supply Markdown's
    // paragraph boundary when the writer actually starts the next paragraph.
    private func trailingListSeparator() -> String? {
        let caret = selectedRange.location
        guard selectedRange.length == 0, caret > 0, caret == textStorage.length else { return nil }
        let source = textStorage.string as NSString
        guard [10, 13].contains(source.character(at: caret - 1)) else { return nil }
        var start = 0, contentsEnd = 0
        source.getLineStart(&start, end: nil, contentsEnd: &contentsEnd, for: NSRange(location: caret - 1, length: 0))
        guard textStorage.attribute(ManuscriptTypography.nextListMarker, at: start, effectiveRange: nil) != nil else { return nil }
        return source.substring(from: contentsEnd)
    }

    // Use the same row roles as layout. Only the first blank between a
    // list and prose is structural. Further blank lines belong to the writer.
    private func listProseBoundary(_ source: NSString, at edge: Int, before: Bool) -> NSRange? {
        guard before ? edge > 0 : edge < source.length else { return nil }
        let search = before ? NSRange(location: 0, length: edge)
                            : NSRange(location: edge, length: source.length - edge)
        let ink = source.rangeOfCharacter(from: .whitespacesAndNewlines.inverted,
                                          options: before ? .backwards : [], range: search)
        if ink.location == NSNotFound {
            guard !before else { return nil }
        } else if textStorage.attribute(ManuscriptTypography.proseLine, at: ink.location, effectiveRange: nil) == nil {
            return nil
        }
        let first = before ? NSMaxRange(source.lineRange(for: ink)) : edge
        guard first < source.length, (!before || first < edge),
              textStorage.attribute(ManuscriptTypography.paragraphSeparator, at: first, effectiveRange: nil) != nil
        else { return nil }
        return source.lineRange(for: NSRange(location: first, length: 0))
    }

    // Include the following same-level numbers in one UIKit replacement.
    // Stop at a restart, a change of marker or a paragraph boundary.
    private func shiftOrderedSiblings(_ next: String, following end: Int, by delta: Int,
                                      through consumed: inout Int, replacement: inout String) {
        let source = textStorage.string as NSString
        let indent = next.prefix(while: { $0 == " " })
        let digits = next.dropFirst(indent.count).prefix(while: \.isNumber)
        guard end < source.length, var expected = Int(digits) else { return }
        let suffix = next.dropFirst(indent.count + digits.count)
        var cursor = end
        while cursor < source.length, expected + delta <= 999_999_999 {
            var range = NSRange()
            guard textStorage.attribute(ManuscriptTypography.nextListMarker, at: cursor,
                                        effectiveRange: &range) != nil,
                  source.substring(with: range) == "\(indent)\(expected)\(suffix)" else { break }
            replacement += source.substring(with: NSRange(location: consumed, length: cursor - consumed))
            replacement += "\(indent)\(expected + delta)\(suffix)"
            consumed = NSMaxRange(range)
            cursor = NSMaxRange(source.lineRange(for: range))
            expected += 1
        }
    }

    private func handleListKey(_ key: ListKey) -> Bool {
        let caret = selectedRange.location
        guard caret > 0, caret <= textStorage.length, selectedRange.length == 0 else { return false }
        // Ordinary deletion, including the last character of an item, stays in UIKit.
        var boundary = caret
        if key == .backspace {
            while let syntax = hiddenSyntax(at: boundary - 1) { boundary = syntax.location }
            guard boundary > 0, textStorage.attribute(
                ManuscriptTypography.nextListMarker, at: boundary - 1, effectiveRange: nil) != nil else { return false }
        }
        let source = textStorage.string as NSString
        var start = 0, end = 0, contentsEnd = 0, marker = NSRange()
        source.getLineStart(&start, end: &end, contentsEnd: &contentsEnd, for: selectedRange)
        guard start < caret,
              let next = textStorage.attribute(ManuscriptTypography.nextListMarker, at: start, effectiveRange: &marker) as? String,
              caret >= NSMaxRange(marker) else { return false }
        var previous = 0, previousContentsEnd = 0
        if start > 0 {
            source.getLineStart(&previous, end: nil, contentsEnd: &previousContentsEnd,
                                for: NSRange(location: start - 1, length: 0))
        }
        let newline: String
        if end > contentsEnd {
            newline = source.substring(with: NSRange(location: contentsEnd, length: end - contentsEnd))
        } else if start > 0 {
            newline = source.substring(with: NSRange(location: previousContentsEnd, length: start - previousContentsEnd))
        } else {
            newline = "\n"
        }
        func isItem(at index: Int) -> Bool {
            index < source.length && textStorage.attribute(
                ManuscriptTypography.nextListMarker, at: index, effectiveRange: nil) != nil
        }
        let followsItem = previous < start && isItem(at: previous)
        if NSMaxRange(marker) == contentsEnd {
            // Blank lines alone do not split a Markdown list. Keep a real
            // paragraph between the two lists until the first keystroke.
            if followsItem && isItem(at: end) {
                var through = NSMaxRange(marker)
                var replacement = newline + "&nbsp;" + newline
                shiftOrderedSiblings(next, following: end, by: -1, through: &through, replacement: &replacement)
                replaceSource(NSRange(location: start, length: through - start), with: replacement,
                              caret: start + newline.utf16.count)
                return true
            }
            // Only an existing following line needs a structural separator now.
            let needsBoundary = contentsEnd < end && followsItem
            let hasBreak = end < source.length && [10, 13].contains(source.character(at: end))
            replaceSource(marker, with: needsBoundary && !hasBreak ? newline : "",
                          caret: start + (needsBoundary ? newline.utf16.count : 0))
        } else if key == .backspace && boundary == NSMaxRange(marker) {
            // Keep the text outside the list on reload. Separate the next
            // item too, since "3." cannot interrupt a Markdown paragraph.
            var from = start, through = boundary
            var replacement = followsItem ? newline : ""
            if !followsItem, let left = listProseBoundary(source, at: start, before: true) {
                from = left.location
                let extra = NSMaxRange(left)
                replacement = source.substring(with: NSRange(location: extra, length: start - extra))
            }
            let position = from + replacement.utf16.count + (caret - boundary)
            let nextItem = isItem(at: end)
            let right = nextItem ? nil : listProseBoundary(source, at: end, before: false)
            if nextItem || right != nil {
                through = right.map(NSMaxRange) ?? end
                replacement += source.substring(with: NSRange(location: boundary, length: end - boundary))
                if nextItem {
                    replacement += newline
                    if followsItem {
                        shiftOrderedSiblings(next, following: end, by: -1, through: &through, replacement: &replacement)
                    }
                }
            }
            replaceSource(NSRange(location: from, length: through - from), with: replacement, caret: position)
        } else if key == .enter {
            var through = caret
            var replacement = newline + next
            let position = caret + replacement.utf16.count
            shiftOrderedSiblings(next, following: end, by: 1, through: &through, replacement: &replacement)
            if through == caret { super.insertText(replacement) }
            else { replaceSource(NSRange(location: caret, length: through - caret), with: replacement, caret: position) }
        } else { return false }
        return true
    }

    override func insertText(_ text: String) {
        if !text.isEmpty, markedTextRange == nil, selectedRange.length == 0,
           let blank = emptyListParagraph(at: selectedRange.location) {
            selectedRange = blank
            super.insertText(text)
            return
        }
        // Structural Markdown gaps and titles have separate boundary rules.
        if text == "\n", markedTextRange == nil, selectedRange.length == 0,
           includesTitle, splitTitleBeforeBlankRow(at: selectedRange.location) { return }
        if text == "\n", markedTextRange == nil, handleListKey(.enter) { return }
        if !text.isEmpty, markedTextRange == nil, let separator = trailingListSeparator() {
            super.insertText(separator + text)
            return
        }
        if text == "\n", markedTextRange == nil, selectedRange.length == 0,
           let edit = ManuscriptBreakEdit.returnAt(selectedRange.location, in: textStorage) {
            let inserted = NSRange(location: selectedRange.location, length: edit.text.utf16.count)
            let oldLength = textStorage.length
            super.insertText(edit.text)
            guard textStorage.length == oldLength + inserted.length else { return }
            insertedBreak = (inserted, edit.caret, textStorage.string)
            selectedRange = NSRange(location: edit.caret, length: 0)
            return
        }
        if markedTextRange == nil && selectionTouchesInlineSyntax(selectedRange) {
            replaceVisibleSelection(selectedRange, with: text)
        } else { super.insertText(text) }
    }

    override func deleteBackward() {
        guard markedTextRange == nil else { super.deleteBackward(); return }
        if handleListKey(.backspace) { return }
        if let recent = insertedBreak, selectedRange == NSRange(location: recent.caret, length: 0),
           textStorage.length == recent.source.utf16.count, textStorage.string == recent.source {
            insertedBreak = nil
            replaceVisibleSelection(recent.range, with: "")
            return
        }
        let caret = selectedRange
        if caret.length > 0 {
            if selectionTouchesInlineSyntax(caret) { replaceVisibleSelection(caret, with: "") }
            else { super.deleteBackward() }
            return
        }
        var end = caret.location
        while let syntax = hiddenSyntax(at: end - 1) { end = syntax.location }
        guard end > 0 else { backFromStart?(); return }
        var prefix = NSRange()
        let hasPrefix = textStorage.attribute(ManuscriptTypography.blockPrefix, at: end - 1, effectiveRange: &prefix) != nil
        let boundary = hasPrefix ? prefix.location : end
        if includesTitle, boundary > 0, [10, 13].contains((textStorage.string as NSString).character(at: boundary - 1)),
           joinFirstBodyLine(at: boundary) { return }
        if hasPrefix {
            selectedRange = prefix
            super.deleteBackward()
            return
        }
        let source = textStorage.string as NSString
        let previous = source.rangeOfComposedCharacterSequence(at: end - 1)
        if let gap = paragraphBreak(at: end - 1), NSMaxRange(gap) == end,
           end < source.length {
            // Keep the list terminator when deleting an editable blank row
            // before prose. The caret still goes to the end of the last item.
            let item = source.lineRange(for: NSRange(location: gap.location, length: 0))
            let afterItem = textStorage.attribute(ManuscriptTypography.nextListMarker, at: item.location, effectiveRange: nil) != nil
            if afterItem, let blank = emptyListParagraph(at: end),
               let nextGap = paragraphBreak(at: NSMaxRange(source.lineRange(for: blank))),
               NSMaxRange(nextGap) < source.length,
               textStorage.attribute(ManuscriptTypography.nextListMarker, at: NSMaxRange(nextGap), effectiveRange: nil) != nil {
                let through = NSMaxRange(source.lineRange(for: blank))
                replaceSource(NSRange(location: gap.location, length: through - gap.location), with: "", caret: gap.location)
            } else if afterItem && [10, 13].contains(source.character(at: end)) {
                replaceSource(source.rangeOfComposedCharacterSequence(at: end), with: "", caret: gap.location)
            } else {
                replaceVisibleSelection(gap, with: "")
            }
        } else if end != caret.location || hiddenSyntax(at: previous.location - 1) != nil || hiddenSyntax(at: end) != nil {
            replaceVisibleSelection(previous, with: "")
        } else { super.deleteBackward() }
    }
}

// Return uses UTF-16 just like UITextInput. Preserve the stored newline
// convention and never place a new insertion point inside a paragraph gap.
private enum ManuscriptBreakEdit {
    static func returnAt(_ offset: Int, in storage: NSTextStorage) -> (text: String, caret: Int)? {
        let source = storage.string as NSString
        func ending(_ index: Int) -> String? {
            guard index >= 0, index < source.length else { return nil }
            switch source.character(at: index) {
            case 13: return index + 1 < source.length && source.character(at: index + 1) == 10 ? "\r\n" : "\r"
            case 10: return "\n"
            default: return nil
            }
        }
        if offset > 0, let font = storage.attribute(.font, at: offset - 1, effectiveRange: nil) as? UIFont,
           font.fontDescriptor.symbolicTraits.contains(.traitMonoSpace) { return nil }
        // In prose each Return inserts exactly one line, even next to an
        // existing soft break. Preserve CRLF and skip structural spacers.
        guard let next = ending(offset) else { return nil }
        let width = next.utf16.count
        let following = offset + width
        if following < source.length,
           storage.attribute(ManuscriptTypography.paragraphSeparator, at: following, effectiveRange: nil) != nil {
            return (next, offset + 2 * width)
        }
        // A heading already owns its spacing. Give the new row a position
        // outside that spacer without changing ordinary prose breaks.
        var start = 0
        source.getLineStart(&start, end: nil, contentsEnd: nil, for: NSRange(location: offset, length: 0))
        if start < offset, storage.attribute(ManuscriptTypography.blockPrefix, at: start, effectiveRange: nil) != nil,
           source.character(at: start) == 35 {
            return (next + next, offset + 2 * width)
        }
        return next == "\n" ? nil : (next, offset + width)
    }
}
