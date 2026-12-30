import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

extension ManuscriptRenderingTests {
    @MainActor func testPhotoInputAcrossDuoViewports() async throws {
        let web = try await loadOfflineReader(nativeTools: true, loadImage: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="green"/></svg>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        }, embeddedTop: 0)
        defer { web.removeFromSuperview() }
        for (pose, width, height, left, right) in duoViewports + splits {
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let failures = try await web.callAsyncJavaScript(#"""
                const page = document.querySelector("#page");
                page.style.setProperty("--left", left + "px");
                page.style.setProperty("--right", right + "px");
                const list = {key:"",blockID:"head",editable:true,source:"- Alpha\n- Bravo"};
                const photo = {key:"photo",source:"",image:{id:"img",sha256:"test",name:"A",imageListItem:{block:"head",item:1}}};
                const other = {key:"other",source:"",image:{id:"img",sha256:"test",name:"B"}};
                const show = source => showManuscript("Title",[list,photo,{key:"body",source,editable:true},other],false);
                const base = "正文";
                const tail = "\n\n- List";
                show(base + tail);
                const images = [...page.querySelectorAll(".image-line img")];
                await Promise.all(images.map(img => img.decode()));
                const frame = () => new Promise(requestAnimationFrame);
                for(let i=0;i<30 && page.querySelector(".photo-loading");i++) await frame();
                const failures = [];
                let loads = 0;
                const track = e => { if (e.target.tagName === "IMG") loads++; };
                page.addEventListener("load",track,true);
                function key(inputType) {
                  const target = document.activeElement;
                  if(target.dispatchEvent(new InputEvent("beforeinput",{inputType,bubbles:true,cancelable:true})))
                    document.execCommand(inputType.startsWith("delete") ? "delete" : "insertParagraph");
                }
                function check(expected, pos, step) {
                  const s = manuscriptSelection();
                  if(s?.source !== expected || s.location !== pos || s.length || s.key !== "body")
                    failures.push(JSON.stringify({step,expected,pos,s}));
                  if (!page.querySelector("#title")) throw Error("Lost document at " + step);
                }
                try {
                  focusManuscriptAt("body",base.length);
                  document.execCommand("insertText", false, "abc");
                  const head = base+"abc";
                  check(head+tail, head.length, "typing");
                  for (let i=1;i<=4;i++) {
                    key(i%2 ? "insertLineBreak" : "insertParagraph");
                    check(head+"\n".repeat(i)+tail,head.length+i+1,"return "+i);
                    await frame();
                  }
                  for (let i=3;i>=0;i--) {
                    key("deleteContentBackward");
                    check(head+"\n".repeat(i)+tail,head.length+(i ? i+1 : 0),"delete "+i);
                    await frame();
                  }
                  document.execCommand("insertText",false,"字");
                  check(head+"字"+tail,head.length+1,"resume");
                  endManuscriptEditing();
                  await frame();
                  if(images.length!==2 || images.some(img=>!img.isConnected || !img.naturalWidth) ||
                     page.querySelector(".photo-loading") || loads)
                    failures.push("image replaced or reloaded " + loads);
                  photo.image.imageListItem.item = 2;
                  show(head + tail);
                  if (!page.querySelector("li:nth-child(2) .image-line img")) failures.push("move");
                  showManuscript("Title",[photo,other],false);
                  if (page.querySelectorAll("#page > .image-line").length!==2) failures.push("fallback");
                } finally { page.removeEventListener("load",track,true); }
                return failures;
                """#, arguments: ["left":left,"right":right], in:nil, contentWorld:.page)
            let problems = try XCTUnwrap(failures as? [String])
            XCTAssertEqual(problems, [], pose)
            if !problems.isEmpty { return }
        }
    }
}

private struct PhotoInputHost: View {
    @State var note: Manuscript
    @State var editing = false
    let loader: CanvasImageLoader
    var body: some View {
        ManuscriptEditor(draft: $note, textRail: EdgeInsets(), nativeToolbar: true, editing: editing,
            keyboardSession: nil, readOnly: false, caret: nil, children: [],
            beginEditing: { _ in editing = true }, finishEditing: { editing = false },
            toggleTask: { _, _ in }, editingChanged: { _, _ in }, richUndo: { _, _, _ in },
            richLayout: true, loadCanvasImage: loader)
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testPhotoInputNative() async throws {
        try await checkPhotoInput(list: false)
        try await checkPhotoInput(list: true)
    }

    @MainActor private func checkPhotoInput(list: Bool) async throws {
        let scene = try await activeScene()
        let window = UIWindow(windowScene: scene)
        let previous = scene.keyWindow
        defer { window.isHidden = true; previous?.makeKey() }
        var note = Manuscript()
        note.usesBlockEditor = true
        note.title = "Title"
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        func picture(_ color: UIColor) -> Data {
            let size = CGSize(width: 3000, height: 360)
            return UIGraphicsImageRenderer(size: size, format: format).pngData { context in
                color.setFill()
                context.fill(CGRect(origin: .zero, size: size))
            }
        }
        func photo(_ key: String) throws -> CloudPart {
            let asset: CloudJSON = ["mime":"image/png", "sha256":String(repeating: "a", count: 64), "width":3000, "height":360]
            let image = try XCTUnwrap(ManuscriptImage(id: key, asset: asset, caption: nil,
                listItem: list && key == "red" ? ["block":"head", "item":1] : nil))
            return .init(id: key, editable: false, text: "", embed: .image(image))
        }
        let red = picture(.red), green = picture(.green)
        let suffix = list ? "\n\n- List" : ""
        note.parts = [.init(id: "head", editable: true, text: list ? "- Hello" : "Hello"), try photo("red"),
                      .init(id: "mid", editable: true, text: "Input" + suffix), try photo("green")]
        let host = UIHostingController(rootView: PhotoInputHost(note: note, loader: { id, _ in
            CanvasImage(data: id == "red" ? red : green, mime: "image/png")
        }))
        host.view.backgroundColor = .white
        window.rootViewController = host
        window.windowLevel = .normal + 1
        window.makeKeyAndVisible()
        host.view.layoutIfNeeded()
        func findWeb(_ view: UIView) -> WKWebView? {
            if let web = view as? WKWebView { return web }
            return view.subviews.lazy.compactMap(findWeb).first
        }
        func keyboard(_ view: UIView) -> UIKeyInput? {
            if let field = view as? UIKeyInput, view.isFirstResponder { return field }
            return view.subviews.lazy.compactMap(keyboard).first
        }
        let web = try XCTUnwrap(findWeb(host.view))
        for _ in 0..<300 where web.bounds.height < 200 {
            try await Task.sleep(for: .milliseconds(100))
        }
        web.becomeFirstResponder()
        _ = try await web.callAsyncJavaScript("""
            window.originalPhotos = [...document.images];
            await Promise.all(originalPhotos.map(img => img.decode()));
            window.focusManuscriptAt('mid', 5);
            """, arguments: [:], in: nil, contentWorld: .page)
        for _ in 0..<100 where keyboard(web) == nil { try await Task.sleep(for: .milliseconds(30)) }
        let sequence = list ? "\n\n\n\n<<<<" : String(repeating: "\n<", count: 6)
        for ch in "abc打字测试def" + sequence + "尾" {
            let field = try XCTUnwrap(keyboard(web))
            if ch == "<" { field.deleteBackward() } else { field.insertText(String(ch)) }
            try await Task.sleep(for: .milliseconds(100))
        }
        let source = try await web.evaluateJavaScript("manuscriptSelection()?.source")
        XCTAssertEqual(source as? String, "Inputabc打字测试def尾" + suffix)
        let intact = try await web.evaluateJavaScript("""
            originalPhotos.length === 2 && originalPhotos.every(img => img.isConnected && img.naturalWidth > 0)
            """)
        XCTAssertEqual(intact as? Bool, true)
        // The SwiftUI scroll target ends at the measured page. WebKit still
        // needs enough backing space for the frame before one Backspace.
        let height = try await web.evaluateJavaScript("document.querySelector('#page').offsetHeight")
        let pageHeight = try XCTUnwrap(height as? CGFloat)
        let pitch = ManuscriptTypography.Size.body.metrics.line + 17 * ManuscriptTypography.enterSpacing
        XCTAssertGreaterThanOrEqual(web.bounds.height - pageHeight, ceil(pitch))
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testSeededPhotoInput() async throws {
        let web = try await loadOfflineReader(loadImage: { _, _ in
            let svg = #"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"/>"#
            return CanvasImage(data: Data(svg.utf8), mime: "image/svg+xml")
        }, embeddedTop: 0)
        defer { web.removeFromSuperview() }
        let count = Int(ProcessInfo.processInfo.environment["NOMI_IMAGE_FUZZ_SEEDS"] ?? "") ?? 16
        let result = try await web.callAsyncJavaScript(#"""
            const image = {id:"sample", name:"sample.svg", sha256:"test"};
            const list = {key:"head", editable:true, source:"- Header"};
            const photo = {key:"photo", image:{...image, imageListItem:{block:"head",item:1}}};
            const end = {key:"end", image};
            const base = "测试abc";
            const show = source => showManuscript("Title",[list,photo,{key:"body",editable:true,source},end],false);
            show(base);
            const images = [...document.images];
            await Promise.all(images.map(img => img.decode()));
            function key(inputType) {
              const event = new InputEvent("beforeinput",{inputType,cancelable:true,bubbles:true});
              if (document.activeElement.dispatchEvent(event))
                document.execCommand(inputType.startsWith("delete") ? "delete" : "insertParagraph");
            }
            for (const [newline, marker] of [["\n",""], ["\n","- List"], ["\r\n","1. List"]]) {
              const tail = marker ? newline + newline + marker : "";
              for (let i=0; i<count; i++) {
                const seed = 1021+i*5711;
                let rng = seed;
                const random = () => (rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296;
                show(base+tail);
                focusManuscriptAt("body",base.length);
                const input = [];
                for (let step=0; step<44; step++) {
                  const roll = random();
                  if (input.length && roll < (marker ? .5 : .33)) {
                    key("deleteContentBackward");
                    input.pop();
                  } else if (roll < (marker ? .78 : .62) || (marker && input.at(-1) === newline)) {
                    // At a list boundary grow and shrink the gap. In ordinary
                    // prose also mix text, empty lines and grapheme deletion.
                    key(random()<.5 ? "insertParagraph" : "insertLineBreak");
                    input.push(newline);
                  } else {
                    const glyph = ["a","新","🌱"][Math.floor(random()*3)];
                    document.execCommand("insertText",false,glyph);
                    input.push(glyph);
                  }
                  const prefix = base + input.join("");
                  const location = prefix.length + (marker && prefix.endsWith(newline) ? newline.length : 0);
                  const state = manuscriptSelection();
                  if (state?.source !== prefix+tail || state.location !== location || state.length ||
                      state.key !== "body" || images.some(img=>!img.isConnected))
                    return JSON.stringify({seed,step,marker,prefix,location,state});
                }
                endManuscriptEditing();
              }
            }
            return "ok";
            """#, arguments: ["count": max(1, count)], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? String, "ok")
    }
}
