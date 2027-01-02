import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

extension ManuscriptRenderingTests {
    @MainActor func testTextKitHeadingFoldsAcrossDuoViewports() async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var draft = Manuscript()
        draft.title = "手冲"
        let body = "# 实验\n\n准备\n\n## 细节\n\n称重\n\n# 记录\n\n结果\n\n# 末尾"
        let binding = Binding(get: { draft }, set: { draft = $0 })
        for (pose, width, height, left, right) in duoViewports + splits {
            draft.body = body
            let field = try openEditor(binding, in: window, useProductionLayout: true)
            field.frame.size = CGSize(width: width, height: height)
            field.textContainerInset = UIEdgeInsets(top: 8, left: left, bottom: 24, right: right)
            let text = field.text as NSString
            let button = try XCTUnwrap(field.subviews.first { $0.accessibilityIdentifier == "headingFold" } as? UIButton)
            func select(_ value: String) {
                field.selectedRange = NSRange(location: NSMaxRange(text.range(of: value)), length: 0)
                field.layoutIfNeeded()
            }
            func y(_ value: String) -> CGFloat {
                field.layoutIfNeeded()
                return field.caretRect(for: field.position(from: field.beginningOfDocument, offset: text.range(of: value).location)!).midY
            }
            func toggle() {
                button.sendActions(for: .touchUpInside)
                field.layoutIfNeeded()
            }
            select("手冲")
            XCTAssertTrue(button.isHidden, pose)
            select("末尾")
            XCTAssertTrue(button.isHidden, pose)
            select("细节")
            XCTAssertFalse(button.isHidden, pose)
            XCTAssertEqual(button.frame.midY, y("细节"), accuracy: 1, pose)
            XCTAssertEqual(button.frame.maxX, left, accuracy: 1, pose)
            let before = y("记录")
            toggle()
            let nested = y("记录")
            XCTAssertLessThan(nested, before - 20, pose)
            select("实验")
            let original = field.selectedRange
            toggle()
            XCTAssertEqual(field.selectedRange, original, pose)
            XCTAssertLessThan(y("记录"), nested - 40, pose)
            toggle()
            XCTAssertEqual(y("记录"), nested, accuracy: 1, pose)
            select("准备")
            XCTAssertTrue(button.isHidden, pose)
            field.headingFolds.reveal(text.range(of: "称重"))
            XCTAssertEqual(y("记录"), before, accuracy: 1, pose)
            XCTAssertEqual(field.text, text as String, pose)
            XCTAssertEqual(draft.body, body, pose)
            select("实验")
            toggle()
            field.insertText("\n")
            XCTAssertFalse(field.headingFolds.hides((field.text as NSString).range(of: "准备").location), pose)
            XCTAssertTrue(draft.body.contains("称重"), pose)
        }
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testReaderHeadingFoldsAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader()
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let issues = try await web.callAsyncJavaScript(#"""
                const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const page = document.getElementById("page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const first = "# 周末手冲\n\n准备\n\n## 细节\n\n称重";
                const last = "温度\n\n# 记录\n\n测试\n\n# 末尾";
                const blocks = [{key:"a",source:first,editable:true},{key:"b",source:"附件",editable:false},
                    {key:"c",source:last,editable:true}];
                showManuscript("标题", blocks, false);
                await document.fonts.ready;
                await frame();
                const errors = [];
                const button = document.querySelector(".heading-fold");
                const visible = selector => !!document.querySelector(selector)?.offsetHeight;
                const next = () => visible('article[data-section="2"] > h1');
                const nested = () => visible("article > h2");
                const hidden = () => !visible("aside") && !visible('article[data-section="2"] > p') && next();
                if (!button.hidden) errors.push("idle");
                focusManuscriptAt("a",first.indexOf("细节"));
                await frame();
                const box = button.getBoundingClientRect();
                const title = page.querySelector("article > h2");
                if (Math.abs(box.right-left)>1 || Math.abs(box.top+22-title.getBoundingClientRect().top-
                    parseFloat(getComputedStyle(title).lineHeight)/2)>1 || box.height!==44)
                    errors.push("position "+JSON.stringify(box));
                const before = manuscriptSelection();
                const focused = document.activeElement;
                button.click();
                if (!hidden() || button.ariaExpanded !== "false" || !nested()) errors.push("nested");
                if (JSON.stringify(before) !== JSON.stringify(manuscriptSelection()) ||
                    !page.contains(focused) || document.activeElement !== focused)
                    errors.push("selection");
                if (!matchMedia("(prefers-reduced-motion: reduce)").matches &&
                    getComputedStyle(button.querySelector("svg")).transitionProperty !== "transform") errors.push("rotation");
                endManuscriptEditing();
                focusManuscriptAt("a",3);
                button.click();
                if (!hidden() || nested()) errors.push("parent");
                button.click();
                if (!hidden() || !nested()) errors.push("restore");
                endManuscriptEditing();
                if (!button.hidden) errors.push("blur");
                revealSearchMatch(2,"温度",["温度"],false);
                if (!visible("aside") || hidden()) errors.push("reveal");
                focusManuscriptAt("c",last.length);
                if (!button.hidden) errors.push("empty section");
                if (manuscriptSelection()?.source !== last) errors.push("source");
                endManuscriptEditing();
                showManuscript("标题", blocks, true);
                const row = page.querySelector("article > h1");
                row.click();
                button.click();
                if (button.hidden || !hidden() || nested() || manuscriptSelection()) errors.push("locked");
                button.click();
                page.querySelector("article p").click();
                if (!button.hidden || !nested()) errors.push("dismiss");
                return errors;
                """#, arguments: ["left": left, "right": right], in: nil, contentWorld: .page)
            XCTAssertEqual(issues as? [String], [], pose)
        }
    }
}
