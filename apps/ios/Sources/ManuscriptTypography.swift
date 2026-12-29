import UIKit

enum ManuscriptTypography {
    typealias Attributes = [NSAttributedString.Key: Any]

    static let paragraphSeparator = NSAttributedString.Key("NomiParagraphSeparator")
    static let proseLine = NSAttributedString.Key("NomiProseLine")
    static let proseBreak = NSAttributedString.Key("NomiProseBreak")

    static let emptyHeading = NSAttributedString.Key("NomiEmptyHeading")
    static let blockPrefix = NSAttributedString.Key("NomiBlockPrefix")
    static let emptyListParagraph = NSAttributedString.Key("NomiEmptyListParagraph")
    static let nextListMarker = NSAttributedString.Key("NomiNextListMarker")
    private static let bareListMarker = try! NSRegularExpression(pattern: #"^ {0,3}(?:[-+*]|[0-9]{1,9}[.)])$"#)
    private static let listMarker = try! NSRegularExpression(
        pattern: #"^( {0,3})(?:([-+*])|([0-9]{1,9})([.)]))[ \t]+(?![ \t]|\[[ xX]\](?:[ \t]|$))"#)
    static let inlineSyntax = NSAttributedString.Key("NomiInlineSyntax")
    static let codeBackground = UIColor(red: 55/255, green: 55/255, blue: 58/255, alpha: 1)
    static let codeInk = UIColor(red: 244/255, green: 244/255, blue: 245/255, alpha: 1)
    static let codeInset: CGFloat = 0.30
    static let gutter: CGFloat = 24
    static let railGutter: CGFloat = 12
    static let topInset: CGFloat = 8
    static let bottomInset: CGFloat = 24

    static let ink = UIColor { traits in
        traits.userInterfaceStyle == .dark || traits.accessibilityContrast == .high
            ? .label : UIColor(white: 48.0 / 255, alpha: 1)
    }

    // Dynamic Type's default body is 17pt (1rem in WebKit). Scale all gaps
    // and sizes from that reference, and line heights from each run.
    static let paragraphGap = Size.body.after
    static let bodyLineHeight = Size.body.lineHeight
    static func caretHeight(for pointSize: CGFloat) -> CGFloat { ceil(pointSize * 1.2) }
    static let hanTracking = 0.5 / Size.body.metrics.size
    static let hanDrop = 1 / Size.body.metrics.size
    // Core Text moves the glyphs without recomputing TextKit's line baseline.
    private static let glyphOffset = NSAttributedString.Key(kCTBaselineOffsetAttributeName as String)
    private static let han = try! NSRegularExpression(pattern: #"(?:\p{sc=Han}\p{Variation_Selector}?)+"#)

    enum Size {
        case title, heading, subheading, minorHeading, heading4, heading5, heading6, body

        static let headings: [Self] = [.heading, .subheading, .minorHeading, .heading4, .heading5, .heading6]

        var scale: CGFloat { metrics.size / 17 }
        var lineHeight: CGFloat { metrics.line / metrics.size }
        var before: CGFloat { metrics.before / 17 }
        var after: CGFloat { metrics.after / 17 }

        func font(_ traits: UITraitCollection) -> UIFont {
            let body = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits)
            return readingFont(size: body.pointSize * scale, bold: self != .body)
        }
    }

    // Select named faces so a bold Latin run also gets a bold Chinese fallback.
    private static func readingFont(size: CGFloat, bold: Bool = false, italic: Bool = false) -> UIFont {
        let face = bold ? (italic ? "BoldItalic" : "Bold") : (italic ? "Italic" : "Regular")
        guard let latin = UIFont(name: "Spectral-\(face)", size: size) else {
            return UIFont.systemFont(ofSize: size, weight: bold ? .bold : .regular)
        }
        let chinese = UIFontDescriptor(name: bold ? "PingFangSC-Semibold" : "PingFangSC-Regular", size: size)
        return UIFont(descriptor: latin.fontDescriptor.addingAttributes([.cascadeList: [chinese]]), size: size)
    }

    static func attributes(size: Size, traits: UITraitCollection, after previous: Size? = nil, blank: Bool = false,
                           afterBodySeparator: Bool = false, listSeparator: Bool = false) -> Attributes {
        var font = size.font(traits)
        let bodySize = font.pointSize / size.scale
        let paragraph = NSMutableParagraphStyle()
        let followsText = previous != nil && previous != .title
        // TextKit adds leading outside the line box. Match WebKit's fixed
        // line pitch even when the font's natural height exceeds it.
        paragraph.minimumLineHeight = font.pointSize * size.lineHeight - font.leading
        paragraph.maximumLineHeight = paragraph.minimumLineHeight
        if size == .title {
            paragraph.paragraphSpacing = bodySize * size.after
        } else if blank && followsText {
            // Only structural Markdown boundaries use compact spacing. A
            // writable prose line always uses the body font and line box.
            // Zero means automatic height to TextKit. Collapse only the
            // Markdown delimiter, keeping its UTF-16 position for editing.
            let gap = listSeparator ? 0.01 : bodySize * (previous?.after ?? paragraphGap)
            paragraph.minimumLineHeight = gap
            paragraph.maximumLineHeight = gap
            font = UIFont.systemFont(ofSize: gap)
        } else if let previous, followsText {
            // Body-to-body spacing depends on the source lines in apply().
            let gap = previous == .body ? size.before : previous.after
            paragraph.paragraphSpacingBefore = bodySize * gap
        } else if size != .body && previous == nil && afterBodySeparator {
            paragraph.paragraphSpacingBefore = bodySize * (size.before - paragraphGap)
        }
        return [.font: font, .foregroundColor: ink, .paragraphStyle: paragraph]
    }

    private static func weighted(_ font: UIFont, _ traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
        let descriptor = font.fontDescriptor
        let combined = descriptor.symbolicTraits.union(traits)
        if font.familyName == "Spectral" {
            return readingFont(size: font.pointSize, bold: combined.contains(.traitBold), italic: combined.contains(.traitItalic))
        }
        guard let styled = descriptor.withSymbolicTraits(combined) else { return font }
        return UIFont(descriptor: styled, size: font.pointSize)
    }

    // In a run of blank lines before a list, only the first newline
    // separating the blocks is structural. Extra rows keep body height.
    private static func nextBlockIsList(_ source: NSString, at start: Int) -> Bool {
        let next = source.rangeOfCharacter(from: .whitespacesAndNewlines.inverted,
                                           range: NSRange(location: start, length: source.length - start))
        guard next.location != NSNotFound else { return false }
        let line = source.lineRange(for: next)
        return listMarker.firstMatch(in: source as String, range: line) != nil
    }

    private static func startsHeading(_ source: NSString, at index: Int) -> Bool {
        var end = index
        while end < source.length, end - index < 6, source.character(at: end) == 35 { end += 1 }
        return end > index && end < source.length && source.character(at: end) == 32
    }

    @discardableResult
    static func apply(to storage: NSTextStorage, hasTitle: Bool, changed: NSRange?, traits: UITraitCollection) -> Bool {
        let source = storage.string as NSString
        guard source.length > 0 else { return false }
        let all = NSRange(location: 0, length: source.length)
        let hasFences = ["```", "~~~", "$$"].contains { source.range(of: $0, options: .literal).location != NSNotFound }
        // Preserve the insertion point for zero-length deletions, including EOF.
        let range = hasFences ? all : changed.map { edit in
            let start = min(edit.location, source.length)
            return source.lineRange(for: NSRange(location: start, length: min(edit.length, source.length - start)))
        } ?? all
        storage.beginEditing()
        defer { storage.endEditing() }
        var fence: String?
        // Recover the preceding blank run's role for incremental styling.
        let previousInk = source.rangeOfCharacter(from: .whitespacesAndNewlines.inverted, options: .backwards,
                                                  range: NSRange(location: 0, length: range.location))
        var start = hasFences || previousInk.location == NSNotFound ? 0 : source.lineRange(for: previousInk).location
        var precedingTextSize: Size?
        var previousWasList = false
        // TextKit inherits the final paragraph's spacingBefore for its empty
        // end fragment. Put the gap on the preceding paragraph instead.
        let gap = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits).pointSize * enterSpacing
        func finishProseRow(_ row: NSRange, followedByProse: Bool) {
            let spacing: CGFloat = followedByProse ? gap : 0
            guard let style = storage.attribute(.paragraphStyle, at: row.location, effectiveRange: nil) as? NSParagraphStyle,
                  style.paragraphSpacing != spacing,
                  let updated = style.mutableCopy() as? NSMutableParagraphStyle else { return }
            updated.paragraphSpacing = spacing
            storage.addAttribute(.paragraphStyle, value: updated, range: row)
        }
        var pendingProse: NSRange?
        var afterBodySeparator = false
        var restyleFollowingRow = false
        // Include the following paragraph when inserting or removing a newline.
        while start < source.length {
            var end = 0, contentEnd = 0
            source.getLineStart(nil, end: &end, contentsEnd: &contentEnd, for: NSRange(location: start, length: 0))
            let title = hasTitle && start == 0
            let line = source.substring(with: NSRange(location: start, length: contentEnd - start))
            let trimmed = line.drop(while: { $0 == " " })
            var literal = fence != nil
            if hasFences && !title {
                if let delimiter = fence {
                    let endMarker = trimmed.trimmingCharacters(in: .whitespaces)
                    if endMarker.hasPrefix(delimiter) && endMarker.allSatisfy({ $0 == delimiter.first }) { fence = nil }
                } else if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") || trimmed == "$$" {
                    fence = String(trimmed.prefix(while: { $0 == trimmed.first }))
                    literal = true
                }
            }
            let blank = line.allSatisfy { $0 == " " || $0 == "\t" }
            let prefix = title || literal ? nil : ["###### ", "##### ", "#### ", "### ", "## ", "# ", "> "]
                .first(where: line.hasPrefix)
            let size: Size
            if let prefix, prefix.first == "#" { size = Size.headings[prefix.count - 2] }
            else { size = title ? .title : .body }
            // Saved empty items may have lost the space after the marker.
            // Require list neighbours so typing "1." in prose stays plain.
            let bare = previousWasList && !literal && end < source.length &&
                bareListMarker.firstMatch(in: line, range: NSRange(location: 0, length: contentEnd - start)) != nil &&
                nextBlockIsList(source, at: end)
            let markerLine = bare ? line + " " : line
            let item = title || literal ? nil : listMarker.firstMatch(in: markerLine, range: NSRange(location: 0, length: markerLine.utf16.count))
            let prose = size == .body && !blank && !literal && item == nil &&
                !trimmed.hasPrefix(">") && !trimmed.hasPrefix("- [") && !trimmed.hasPrefix("* [") && !trimmed.hasPrefix("+ [")
            // Read one more row at the edge of an incremental update. Its
            // source determines the gap even if UIKit reset its attributes.
            let listSeparator = blank && !literal && precedingTextSize == .body &&
                (previousWasList || (end < source.length && Self.nextBlockIsList(source, at: end)))
            let separator = blank && !literal && contentEnd < end && precedingTextSize != nil &&
                precedingTextSize != .title && (listSeparator || precedingTextSize != .body || Self.startsHeading(source, at: end))
            let editableBlank = blank && !literal && !title && !separator
            if let pendingProse {
                finishProseRow(pendingProse, followedByProse: prose || editableBlank || (item != nil && precedingTextSize == nil))
            }
            guard start <= NSMaxRange(range) || restyleFollowingRow else { break }
            let regularBreak = editableBlank || (prose && !line.hasSuffix("  ") && !line.hasSuffix("\\"))
            if end > range.location || blank {
                var base = attributes(size: size, traits: traits, after: literal ? nil : precedingTextSize, blank: separator,
                                      afterBodySeparator: afterBodySeparator && !literal, listSeparator: listSeparator)
                if prose { base[proseLine] = true }
                if separator {
                    base[paragraphSeparator] = true
                }
                // A separator may be followed by extra editable blank rows.
                // Give the boundary its gap exactly once, before those rows.
                if !previousWasList, precedingTextSize == .body, listSeparator || item != nil,
                   let paragraph = base[.paragraphStyle] as? NSMutableParagraphStyle {
                    paragraph.paragraphSpacingBefore = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits).pointSize * listSpacing
                }
                if literal {
                    let size = (base[.font] as! UIFont).pointSize
                    base[.font] = UIFont.monospacedSystemFont(ofSize: size, weight: .regular)
                    base[.backgroundColor] = UIColor.secondarySystemFill
                }
                // Keep the native keyboard alive while the writer types the first
                // list in a plain document. Match the reader's hanging indent.
                if let item, let paragraph = base[.paragraphStyle] as? NSMutableParagraphStyle,
                   let font = base[.font] as? UIFont {
                    // Attach the gap to the preceding item, including when
                    // the next row is still an empty TextKit end fragment.
                    paragraph.paragraphSpacing = font.pointSize / Size.body.scale * listSpacing
                    let marker = (markerLine as NSString).substring(with: item.range) as NSString
                    let display = displayMarker(marker as String) as NSString
                    let width = display.size(withAttributes: [.font: font]).width
                    // Give a second digit the marker's leading space. Reserving
                    // a quarter em here pushed item 10 and its wraps to the right.
                    let pixel = 1 / max(traits.displayScale, 1)
                    paragraph.firstLineHeadIndent = max(pixel, font.pointSize * 1.45 - width)
                    paragraph.headIndent = paragraph.firstLineHeadIndent + width
                }
                storage.setAttributes(base, range: NSRange(location: start, length: end - start))
                if regularBreak && end > contentEnd {
                    storage.addAttribute(proseBreak, value: true, range: NSRange(location: contentEnd, length: end - contentEnd))
                }
                if let item {
                    let raw = markerLine as NSString
                    let marker = raw.substring(with: item.range) as NSString
                    let digits = item.range(at: 3)
                    var next = marker as String
                    if digits.location != NSNotFound, let number = Int(raw.substring(with: digits)) {
                        next = marker.replacingCharacters(in: digits, with: String(number + 1))
                    }
                    storage.addAttribute(nextListMarker, value: next, range: NSRange(location: start, length: min(item.range.length, contentEnd - start)))
                }
                if prose && line == "&nbsp;" {
                    let placeholder = NSRange(location: start, length: contentEnd - start)
                    storage.addAttributes([emptyListParagraph: true, .font: UIFont.systemFont(ofSize: 0.01),
                                           .foregroundColor: UIColor.clear], range: placeholder)
                } else if !title && !literal && contentEnd > start {
                    styleMarkdown(storage, text: line, prefix: prefix, start: start, base: base,
                                  darkCode: traits.userInterfaceStyle == .dark && traits.accessibilityContrast != .high)
                    if size == .body {
                        for match in han.matches(in: line, range: NSRange(location: 0, length: contentEnd - start)) {
                            let run = NSRange(location: start + match.range.location, length: match.range.length)
                            storage.enumerateAttribute(.font, in: run) { value, range, _ in
                                guard let font = value as? UIFont, font.pointSize >= 1,
                                      !font.fontDescriptor.symbolicTraits.contains(.traitMonoSpace) else { return }
                                storage.addAttributes([.kern: font.pointSize * hanTracking,
                                                       glyphOffset: -font.pointSize * hanDrop], range: range)
                            }
                        }
                    }
                }
            }
            restyleFollowingRow = blank && end < source.length
            afterBodySeparator = separator && precedingTextSize == .body
            precedingTextSize = blank || literal ? nil : size
            previousWasList = item != nil
            pendingProse = regularBreak && end > contentEnd && (end >= range.location || editableBlank)
                ? NSRange(location: start, length: end - start) : nil
            // The final editable line after a newline has no storage of its own.
            if end == source.length, let pendingProse {
                finishProseRow(pendingProse, followedByProse: true)
            }
            start = end
        }
        return hasFences
    }

    private static func displayMarker(_ marker: String) -> String {
        guard let first = marker.first, "-+*".contains(first) else { return marker }
        return "•" + marker.dropFirst()
    }

    // NSTextContentStorage requires the projected paragraph to keep the exact
    // UTF-16 length. Replace only the visible glyph, never textStorage.
    static func displayParagraph(in storage: NSTextStorage, range: NSRange) -> NSTextParagraph? {
        guard range.length > 0, NSMaxRange(range) <= storage.length,
              let marker = storage.attribute(nextListMarker, at: range.location, effectiveRange: nil) as? String,
              marker != displayMarker(marker) else { return nil }
        let result = NSMutableAttributedString(attributedString: storage.attributedSubstring(from: range))
        result.replaceCharacters(in: NSRange(location: 0, length: 1), with: "•")
        return NSTextParagraph(attributedString: result)
    }

    // Keep the original Markdown and UTF-16 offsets for native input, selection,
    // undo and sync. Presentation attributes are identical before and after focus.
    private static func styleMarkdown(_ storage: NSTextStorage, text: String, prefix: String?, start: Int, base: Attributes,
                                      darkCode: Bool) {
        var content = text[...]
        let font = base[.font] as! UIFont
        var color = ink
        if let prefix {
            content = content.dropFirst(prefix.count)
            if prefix == "> " { color = .secondaryLabel }
            let marker = NSRange(location: start, length: prefix.count)
            conceal(storage, marker, inline: false)
            if content.isEmpty && prefix.first == "#" {
                storage.addAttribute(emptyHeading, value: prefix.count - 1, range: marker)
            }
        }
        let offset = start + text[..<content.startIndex].utf16.count
        let span = NSRange(location: offset, length: content.utf16.count)
        storage.addAttributes([.font: font, .foregroundColor: color], range: span)
        defer {
            if content.contains("<u>") {
                let raw = String(content) as NSString
                for match in underline.matches(in: raw as String, range: NSRange(location: 0, length: raw.length)) {
                    let inner = match.range(at: 1)
                    let absolute = offset + match.range.location
                    let markerFont = storage.attribute(.font, at: absolute, effectiveRange: nil) as? UIFont
                    if markerFont?.fontDescriptor.symbolicTraits.contains(.traitMonoSpace) == true { continue }
                    conceal(storage, NSRange(location: absolute, length: 3))
                    storage.addAttribute(.underlineStyle, value: NSUnderlineStyle.single.rawValue,
                                         range: NSRange(location: offset + inner.location, length: inner.length))
                    conceal(storage, NSRange(location: offset + NSMaxRange(inner), length: 4))
                }
            }
        }
        guard content.rangeOfCharacter(from: CharacterSet(charactersIn: "*_`[~\\")) != nil else { return }
        let raw = String(content)
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace,
                                                              appliesSourcePositionAttributes: true)
        guard let parsed = try? AttributedString(markdown: raw, options: options) else { return }
        var cursor = offset
        for run in parsed.runs {
            guard let position = run.markdownSourcePosition, let indices = Range<String.Index>(position, in: raw) else { return }
            let local = NSRange(indices, in: raw)
            let range = NSRange(location: offset + local.location, length: local.length)
            guard range.location >= cursor else { return }
            conceal(storage, NSRange(location: cursor, length: range.location - cursor))
            let intent = run.inlinePresentationIntent ?? []
            var styled = font
            if intent.contains(.code) {
                styled = UIFont.monospacedSystemFont(ofSize: font.pointSize * (darkCode ? 0.91 : 1), weight: .regular)
                if darkCode {
                    storage.addAttribute(.textHighlightStyle, value: NSAttributedString.TextHighlightStyle.default, range: range)
                    if run.link == nil { storage.addAttribute(.foregroundColor, value: codeInk, range: range) }
                    // Use the concealed delimiters for spacing without inserting characters.
                    let text = raw as NSString
                    for i in [local.location - 1, NSMaxRange(local)] where i >= 0 && i < text.length && text.character(at: i) == 96 {
                        storage.addAttribute(.kern, value: styled.pointSize * codeInset + 1, range: NSRange(location: offset + i, length: 1))
                    }
                }
            }
            if intent.contains(.stronglyEmphasized) { styled = weighted(styled, .traitBold) }
            if intent.contains(.emphasized) { styled = weighted(styled, .traitItalic) }
            storage.addAttribute(.font, value: styled, range: range)
            if let link = run.link { storage.addAttribute(.link, value: link, range: range) }
            if intent.contains(.strikethrough) { storage.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: range) }
            cursor = NSMaxRange(range)
        }
        conceal(storage, NSRange(location: cursor, length: NSMaxRange(span) - cursor))
    }

    static func titleText(from source: String, traits: UITraitCollection) -> String {
        let storage = NSTextStorage(string: source)
        apply(to: storage, hasTitle: false, changed: nil, traits: traits)
        var text = ""
        storage.enumerateAttributes(in: NSRange(location: 0, length: storage.length)) { attributes, range, _ in
            if attributes[inlineSyntax] == nil && attributes[blockPrefix] == nil {
                text += (source as NSString).substring(with: range)
            }
        }
        return text
    }

    // Only pair punctuation already concealed by the renderer. Literal asterisks
    // and backticks in prose or code never enter this list.
    struct DelimiterPair {
        let open: NSRange
        let close: NSRange
    }

    private static let marker = try! NSRegularExpression(pattern: #"</?u>|`+|\*+|_+|~+"#)

    static func delimiterPairs(in storage: NSTextStorage, intersecting range: NSRange) -> [DelimiterPair] {
        let source = storage.string as NSString
        let lines = source.lineRange(for: range)
        var pending: [(token: String, range: NSRange)] = []
        var pairs: [DelimiterPair] = []
        var lineEnd = -1
        storage.enumerateAttribute(inlineSyntax, in: lines) { hidden, span, _ in
            guard hidden != nil else { return }
            if span.location >= lineEnd {
                pending.removeAll()
                lineEnd = NSMaxRange(source.lineRange(for: NSRange(location: span.location, length: 0)))
            }
            for match in marker.matches(in: storage.string, range: span) {
                let run = match.range
                let raw = source.substring(with: run)
                let emphasis = raw.hasPrefix("*") || raw.hasPrefix("_") || raw.hasPrefix("~")
                // An opening run inside existing emphasis may use the same
                // character as its parent, as in **bold *italic* bold**.
                let canClose = !emphasis || (run.location > 0 && source.rangeOfCharacter(
                    from: .whitespacesAndNewlines, range: NSRange(location: run.location - 1, length: 1)
                ).location == NSNotFound)
                let width = emphasis ? 1 : run.length
                let token = emphasis ? String(raw.prefix(1)) : raw
                for offset in stride(from: run.location, to: NSMaxRange(run), by: width) {
                    let part = NSRange(location: offset, length: width)
                    if canClose, let last = pending.last, last.range.location < run.location,
                       token == (last.token == "<u>" ? "</u>" : last.token) {
                        var pair = DelimiterPair(open: last.range, close: part)
                        // One strong or combined-emphasis delimiter is a run of
                        // characters. Treat it as a unit when adjacent runs join.
                        if emphasis, let inner = pairs.last, NSMaxRange(last.range) == inner.open.location,
                           NSMaxRange(inner.close) == part.location,
                           source.character(at: inner.open.location) == source.character(at: last.range.location) {
                            pairs.removeLast()
                            pair = DelimiterPair(open: NSUnionRange(last.range, inner.open), close: NSUnionRange(inner.close, part))
                        }
                        pairs.append(pair)
                        pending.removeLast()
                    } else if token != "</u>" {
                        pending.append((token, part))
                    }
                }
            }
        }
        return pairs
    }

    private static let underline = try! NSRegularExpression(pattern: #"(?<!\\)<u>(.*?)</u>"#)

    private static func conceal(_ storage: NSTextStorage, _ range: NSRange, inline: Bool = true) {
        if range.length > 0 {
            storage.addAttribute(inline ? inlineSyntax : blockPrefix, value: true, range: range)
            storage.addAttributes([.font: UIFont.systemFont(ofSize: 0.01), .foregroundColor: UIColor.clear], range: range)
        }
    }
}
