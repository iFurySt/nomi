import UIKit

enum ManuscriptTypography {
    typealias Attributes = [NSAttributedString.Key: Any]

    static let paragraphSeparator = NSAttributedString.Key("NomiParagraphSeparator")

    static let blockPrefix = NSAttributedString.Key("NomiBlockPrefix")
    static let inlineSyntax = NSAttributedString.Key("NomiInlineSyntax")
    static let columnWidth: CGFloat = 620
    static let gutter: CGFloat = 24
    static let railGutter: CGFloat = 12
    static let topInset: CGFloat = 8
    static let bottomInset: CGFloat = 24

    // Line heights are relative to the run's font; block gaps scale with the body font.
    static let bodyLineHeight: CGFloat = 26 / Size.body.rawValue
    static let headingLineHeight: CGFloat = 1.35
    static let paragraphGap: CGFloat = 12 / Size.body.rawValue
    static let titleGap: CGFloat = 18 / Size.body.rawValue
    static let sectionGap: CGFloat = 24 / Size.body.rawValue

    // Relative to the standard 17 pt body, including accessibility sizes.
    enum Size: CGFloat {
        case title = 23, heading = 20, subheading = 18, minorHeading = 16, body = 17

        var scale: CGFloat { rawValue / Size.body.rawValue }

        func font(_ traits: UITraitCollection) -> UIFont {
            let body = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traits)
            if self == .body { return body }
            return UIFont.systemFont(ofSize: body.pointSize * scale, weight: self == .title ? .bold : .semibold)
        }
    }

    static func attributes(size: Size, traits: UITraitCollection, after previous: Size? = nil, blank: Bool = false, afterAuthoredBlank: Bool = false) -> Attributes {
        var font = size.font(traits)
        let bodySize = font.pointSize / size.scale
        let paragraph = NSMutableParagraphStyle()
        let followsText = previous != nil && previous != .title
        paragraph.minimumLineHeight = font.pointSize * (size == .body ? bodyLineHeight : headingLineHeight)
        if size == .title {
            paragraph.paragraphSpacing = bodySize * titleGap
        } else if blank && followsText {
            // The first empty source line after text represents the Markdown
            // paragraph gap. Keep its source offsets for formatting and sync.
            let gap = bodySize * paragraphGap
            paragraph.minimumLineHeight = gap
            paragraph.maximumLineHeight = gap
            font = UIFont.systemFont(ofSize: gap)
        } else if size != .body {
            paragraph.paragraphSpacingBefore = bodySize * (followsText ? sectionGap : sectionGap - paragraphGap)
        } else if followsText || afterAuthoredBlank {
            // A visible body row gets one paragraph gap, whether the source used
            // a single newline or an explicit Markdown paragraph separator.
            paragraph.paragraphSpacingBefore = bodySize * paragraphGap
        }
        return [.font: font, .foregroundColor: UIColor.label, .paragraphStyle: paragraph]
    }

    private static func weighted(_ font: UIFont, _ traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
        let descriptor = font.fontDescriptor
        guard let styled = descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(traits)) else { return font }
        return UIFont(descriptor: styled, size: font.pointSize)
    }

    static func apply(to storage: NSTextStorage, hasTitle: Bool, changed: NSRange?, traits: UITraitCollection, editingSource: Bool = false) {
        let source = storage.string as NSString
        guard source.length > 0 else { return }
        let all = NSRange(location: 0, length: source.length)
        let range = changed.map { source.lineRange(for: NSIntersectionRange($0, all)) } ?? all
        storage.beginEditing()
        defer { storage.endEditing() }
        let hasFences = storage.string.contains("```") || storage.string.contains("~~~") || storage.string.contains("$$")
        var fence: String?
        // Recover the preceding blank run's role for incremental styling.
        let previousInk = source.rangeOfCharacter(from: .whitespacesAndNewlines.inverted, options: .backwards,
                                                  range: NSRange(location: 0, length: range.location))
        var start = hasFences || previousInk.location == NSNotFound ? 0 : source.lineRange(for: previousInk).location
        var precedingTextSize: Size?
        var afterAuthoredBlank = false
        var restyleFollowingRow = false
        // Include the following paragraph when inserting or removing a newline.
        repeat {
            guard start < source.length else { break }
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
            let size: Size = switch prefix {
            case "# ": .heading
            case "## ": .subheading
            case "### ", "#### ", "##### ", "###### ": .minorHeading
            default: title ? .title : .body
            }
            let separator = blank && !literal && precedingTextSize != nil && precedingTextSize != .title && contentEnd < end
            if end > range.location {
                var base = attributes(size: size, traits: traits, after: literal ? nil : precedingTextSize, blank: blank && contentEnd < end,
                                      afterAuthoredBlank: afterAuthoredBlank && !literal)
                if separator {
                    base[paragraphSeparator] = true
                }
                if literal {
                    let size = (base[.font] as! UIFont).pointSize
                    base[.font] = UIFont.monospacedSystemFont(ofSize: size, weight: .regular)
                    base[.backgroundColor] = UIColor.secondarySystemFill
                }
                storage.setAttributes(base, range: NSRange(location: start, length: end - start))
                if !title && !literal && contentEnd > start {
                    styleMarkdown(storage, text: line, prefix: prefix, start: start, base: base, editingSource: editingSource)
                }
            }
            restyleFollowingRow = blank && end < source.length
            afterAuthoredBlank = blank && !separator && !title && !literal
            precedingTextSize = blank || literal ? nil : size
            start = end
        } while start <= NSMaxRange(range) || restyleFollowingRow
    }

    // Keep the original Markdown and UTF-16 offsets for native input, selection,
    // undo and sync. Presentation attributes are identical before and after focus.
    private static func styleMarkdown(_ storage: NSTextStorage, text: String, prefix: String?, start: Int, base: Attributes, editingSource: Bool) {
        var content = text[...]
        let font = base[.font] as! UIFont
        var color = UIColor.label
        if let prefix {
            content = content.dropFirst(prefix.count)
            if prefix == "> " { color = .secondaryLabel }
            conceal(storage, NSRange(location: start, length: prefix.count), inline: false)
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
            var styled = intent.contains(.code) ? UIFont.monospacedSystemFont(ofSize: font.pointSize, weight: .regular) : font
            if intent.contains(.stronglyEmphasized) { styled = weighted(styled, .traitBold) }
            if intent.contains(.emphasized) { styled = weighted(styled, .traitItalic) }
            storage.addAttribute(.font, value: styled, range: range)
            if let link = run.link { storage.addAttribute(.link, value: link, range: range) }
            if intent.contains(.strikethrough) { storage.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: range) }
            cursor = NSMaxRange(range)
        }
        conceal(storage, NSRange(location: cursor, length: NSMaxRange(span) - cursor))
        // The link command selects its destination in the native editor. Expose
        // that range while editing and keep formatting on the rest of the line.
        if editingSource && content.contains("](") {
            for match in ManuscriptFormat.inlineLink.matches(in: raw, range: NSRange(location: 0, length: span.length)) {
                let url = match.range(at: 2)
                let target = NSRange(location: offset + url.location, length: url.length)
                guard target.length > 0, storage.attribute(inlineSyntax, at: target.location, effectiveRange: nil) != nil else { continue }
                storage.removeAttribute(inlineSyntax, range: target)
                storage.addAttributes([.font: font, .foregroundColor: color], range: target)
            }
        }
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
