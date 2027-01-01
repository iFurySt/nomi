import SwiftUI
import WebKit
import XCTest
@testable import NomiMobile

extension ManuscriptRenderingTests {
    @MainActor private func reader(_ files: [ImportedFile], host: UIWindow, scope: String,
                        full: Bool = false, canvas: String? = nil,
                        share: @escaping (ManuscriptAttachment) -> Void = { _ in },
                        close: @escaping () -> Void = {},
                        enlarge: @escaping (ManuscriptAttachment) -> Void = { _ in },
                        load: @escaping AttachmentLoader) async throws -> (WKWebView, ManuscriptPreview.Coordinator) {
        var blocks = files.enumerated().map { i, item in
            ManuscriptPreview.Block(key: "file\(i)", source: item.file.name, editable: false, embed: .attachment(item.file))
        }
        if let canvas {
            blocks.append(.init(key: "board", source: "", editable: false, embed: .canvas(canvas)))
        }
        if !full { blocks.append(.init(key: "tail", source: "上岸后沿海走，午饭前到白塔。", editable: true)) }
        let commands = ManuscriptPreview.Commands()
        let preview = ManuscriptPreview(title: "去岛上的第一天", blocks: blocks,
            scrolls: true, margins: .init(), readOnly: full, editing: false, focus: nil, commands: commands,
            edit: { XCTFail("Preview entered editing") }, change: { _, _, _ in XCTFail("Preview changed the document") },
            updateUndo: { _,_,_ in }, toggleTask: { _,_ in XCTFail("Unexpected task") },
            tableHeaders: .constant(nil), height: .constant(0), loadAttachment: load, attachmentScope: scope,
            enlargedFile: full, closeAttachment: close, enlargeAttachment: { enlarge($0.file) }, shareAttachment: share)
        let coordinator = preview.makeCoordinator()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        let scripts = config.userContentController
        scripts.add(coordinator, name: "manuscript")
        scripts.addScriptMessageHandler(coordinator, contentWorld: .page, name: "readAttachment")
        scripts.addUserScript(WKUserScript(source: "window.nativeBlockTools=true", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        scripts.addUserScript(WKUserScript(source: try XCTUnwrap(ManuscriptPreview.script),
                                         injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 466, height: 678), configuration: config)
        if full { web.isOpaque = false; web.backgroundColor = .darkGray }
        web.navigationDelegate = coordinator
        web.scrollView.contentInsetAdjustmentBehavior = .never
        commands.web = web
        host.addSubview(web)
        coordinator.loadPage(web)
        for _ in 0..<150 {
            if (try? await web.evaluateJavaScript("!!document.querySelector('.manuscript-attachment')") as? Bool) == true {
                return (web, coordinator)
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw LibraryError.unsupported
    }

    @MainActor func testAttachmentAcrossDuoViewports() async throws {
        let scene = try await activeScene()
        let host = try XCTUnwrap(scene.windows.first)
        let csv = """
        出发,抵达,船名,码头,余票,经停,登船口,备注
        07:10,07:45,白鹭,北堤,12,无,1,准点
        08:40,09:15,青屿,北堤,6,无,2,"准点,待检"
        10:20,10:55,飞鱼,东港,24,无,1,准点
        13:00,13:35,白鹭,北堤,19,无,2,准点
        """
        let file = try ImportedFile(name: "时刻.CSV", data: Data(csv.utf8))
        let scope = UUID().uuidString
        var enlarged = false
        let (web, coordinator) = try await reader([file], host: host, scope: scope, enlarge: { enlarged = $0 == file.file }) { _ in file.data }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }

        for (pose, width, height, left, right) in duoViewports + splits {
            let dark = pose == "cover" || pose.hasSuffix("left")
            web.overrideUserInterfaceStyle = dark ? .dark : .light
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let value = try await web.callAsyncJavaScript("""
                const page=document.querySelector("#page"), el=page.querySelector("aside");
                page.style.setProperty("--left",left+"px"); page.style.setProperty("--right",right+"px");
                for(let n=0;n<100 && (innerWidth!==width || !el.querySelector("td"));n++)await new Promise(requestAnimationFrame);
                const scroller=el.querySelector(".asset-table-scroll");
                if(!scroller || innerWidth!==width || el.querySelectorAll("td")[15].textContent!=="准点,待检")return [innerWidth,el.outerHTML].join("/");
                if(page.scrollWidth>innerWidth+1 || scroller.scrollWidth<=scroller.clientWidth)return "overflow";
                scroller.scrollLeft=50;
                if(scroller.scrollLeft<1)return "swipe";
                el.dispatchEvent(new Event("select-tools"));
                for(const mode of ["card","inline","preview"]){
                    const id=Number(el.dataset.toolID);
                    window.performBlockTool(id,mode);
                    for(let i=0;i<60 && (el.dataset.view!==mode || Number(el.dataset.toolID)===id);i++)await new Promise(requestAnimationFrame);
                    if(el.dataset.view!==mode)return "mode "+mode;
                    if(mode!=="preview" && el.querySelector("button")?.offsetHeight<44)return "target";
                }
                window.performBlockTool(Number(el.dataset.toolID),"done");
                for(let n=0;n<120;n++) {
                    if(el.querySelector("td") && matchMedia("(prefers-color-scheme: dark)").matches===dark) break;
                    await new Promise(requestAnimationFrame);
                }
                if(!el.querySelector("td") || matchMedia("(prefers-color-scheme: dark)").matches!==dark) return "theme";
                return page.querySelector("article").innerText;
                """, arguments: ["width":width,"left":left,"right":right,"dark":dark], in:nil, contentWorld:.page)
            XCTAssertEqual(value as? String, "上岸后沿海走，午饭前到白塔。", pose)
            if pose == "cover" || pose == "inner" {
                let image = try await web.takeSnapshot(configuration: nil)
                let snapshot = XCTAttachment(image: image)
                snapshot.name = "Attachment-\(pose)"
                snapshot.lifetime = .keepAlways
                add(snapshot)
            }
        }
        _ = try await web.evaluateJavaScript("document.querySelector('.file-content').click()")
        XCTAssertTrue(enlarged)
        let rejected = try await web.callAsyncJavaScript("""
            try { await webkit.messageHandlers.readAttachment.postMessage({request:300,key:'other',digest:digest}); return false }
            catch { return true }
            """, arguments: ["digest":file.file.digest], in:nil, contentWorld:.page)
        XCTAssertEqual(rejected as? Bool,true)
    }

    @MainActor func testCorruptAndUnsupportedFilesStayCards() async throws {
        let scene = try await activeScene()
        let files = try [
            ("broken.csv", "a,b\n1,2"), ("unknown.7z", "unknown"), ("sample.json", "{\"n\":1}"),
            ("sample.md", "**原文**"), ("file.tsv", "a\tb\n1\t2"),
            ("unsafe.js", "window.previewRan = true"), ("truncated.csv", "\"missing quote")
        ].map { try ImportedFile(name: $0.0, data: Data($0.1.utf8)) }
        let (web, coordinator) = try await reader(files, host: XCTUnwrap(scene.windows.first),scope:UUID().uuidString) { file in
            XCTAssertNotEqual(file.name,"unknown.7z")
            if file.name=="broken.csv" {return Data("invalid".utf8)}
            return try XCTUnwrap(files.first{$0.file==file}?.data)
        }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript("""
            for(let i=0;i<100;i++){
              if(document.querySelectorAll(".file-card").length===3 && document.querySelector(".pv-tree") &&
                  document.querySelector(".canvas-markdown strong")?.textContent==="原文" && document.querySelector(".file-content td") &&
                  document.querySelector(".file-content code")?.textContent.includes("previewRan") && !window.previewRan)return "ok";
              await new Promise(requestAnimationFrame);
            }
            return document.querySelector("#page").innerHTML;
            """, arguments:[:], in:nil, contentWorld:.page)
        XCTAssertEqual(result as? String,"ok")
        let raw = try await web.callAsyncJavaScript("""
            const el=document.querySelector(".canvas-markdown").closest("aside");
            el.dispatchEvent(new Event("select-tools"));
            performBlockTool(Number(el.dataset.toolID),"raw");
            for(let i=0;i<50 && !el.querySelector("pre");i++)await new Promise(requestAnimationFrame);
            return el.querySelector("pre")?.textContent;
            """, arguments:[:], in:nil, contentWorld:.page)
        XCTAssertEqual(raw as? String, "**原文**")
    }

    @MainActor func testAudioPreviewReleasesMediaWhenHidden() async throws {
        let scene = try await activeScene()
        // One second of unsigned 8-bit PCM silence at 8 kHz.
        let header = try XCTUnwrap(Data(base64Encoded: "UklGRmQfAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YUAfAAA="))
        let file = try ImportedFile(name: "silence.wav", data: header + Data(repeating: 128, count: 8000))
        let scope = UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: "attachmentView." + CloudAPI.identifier(scope + "/file0").uuidString) }
        let (web, coordinator) = try await reader([file], host: XCTUnwrap(scene.windows.first), scope: scope) { _ in file.data }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript("""
            const el = document.querySelector(".manuscript-attachment");
            for (let i=0; i<150 && !el.querySelector("audio")?.readyState; i++)
                await new Promise(resolve => setTimeout(resolve, 40));
            const player = el.querySelector("audio");
            if (!player?.controls || !player.paused || Math.abs(player.duration - 1) > .01 || !player.readyState)
                return "metadata";
            const url = player.src, revoke = URL.revokeObjectURL;
            let released = false;
            URL.revokeObjectURL = value => { released ||= value === url; revoke.call(URL, value) };
            el.dispatchEvent(new Event("select-tools"));
            performBlockTool(Number(el.dataset.toolID), "card");
            for (let i=0; i<60 && !released; i++) await new Promise(requestAnimationFrame);
            URL.revokeObjectURL = revoke;
            return released && !player.isConnected ? "ok" : "release";
            """, arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(result as? String, "ok")
    }

    @MainActor func testSwitchToCardCancelsAttachmentLoad() async throws {
        let scene = try await activeScene()
        let file = try ImportedFile(name: "slow.txt", data: Data("pending".utf8))
        var started = false
        var cancelled = false
        let scope = UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: "attachmentView." + CloudAPI.identifier(scope + "/file0").uuidString) }
        let (web, coordinator) = try await reader([file], host: XCTUnwrap(scene.windows.first), scope: scope) { _ in
            started = true
            do { try await Task.sleep(for: .seconds(15)) }
            catch { cancelled = Task.isCancelled; throw error }
            return file.data
        }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }
        for _ in 0..<100 where !started { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(started)
        _ = try await web.evaluateJavaScript("""
            const fileBlock = document.querySelector(".manuscript-attachment");
            fileBlock.dispatchEvent(new Event("select-tools"));
            performBlockTool(Number(fileBlock.dataset.toolID),"card");
            """)
        for _ in 0..<100 where !cancelled { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(cancelled)
        let view = try await web.evaluateJavaScript("document.querySelector('.manuscript-attachment').dataset.view")
        XCTAssertEqual(view as? String, "card")
    }

    @MainActor func testEnlargedCodeToolsAcrossDuoViewports() async throws {
        let host = try await activeScene()
        let source = "let pier = \"北堤\"\nlet time = \"07:10\"\nprint(pier, time)"
        let code = try ImportedFile(name: "行程.swift", data: Data(source.utf8))
        var shared = false, closed = false
        let (web, coordinator) = try await reader([code], host: XCTUnwrap(host.windows.first), scope: UUID().uuidString,
            full: true, share: { shared = $0 == code.file }, close: { closed = true }) { _ in code.data }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }
        for (pose, width, height, _, _) in duoViewports + splits {
            web.overrideUserInterfaceStyle = pose == "cover" ? .dark : .light
            web.frame.size = CGSize(width: width, height: height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript("""
                const el = document.querySelector("aside[data-full]");
                const wait = async fn => { for(let i=0;i<100 && !fn();i++)await new Promise(requestAnimationFrame) };
                // WebKit can update innerWidth before the fixed preview has resized.
                const ready = () => innerWidth === width && innerHeight === height &&
                    el?.offsetWidth === width && el.offsetHeight === height && el.querySelector(".code-copy");
                await wait(ready);
                if (!ready()) return "preview did not resize to " + width + "x" + height;
                if(!el?.querySelector(".code-copy")) return "no code";
                const bar=el.querySelector(".file-actions"), rect=bar.getBoundingClientRect();
                for (const name of ["Share", "Eye", "Code"]) {
                    const icon = bar.querySelector('button svg[data-icon="' + name + '"]');
                    if (!icon || !icon.getBoundingClientRect().width) return "missing icon " + name;
                }
                if (!el.querySelector('.code-copy svg[data-icon="Copy"]')) return "missing copy icon";
                const box=el.querySelector(".file-content").getBoundingClientRect();
                if(rect.left<0 || rect.right>innerWidth+1 || rect.bottom>innerHeight+1 ||
                    box.bottom>rect.top || box.top<50 || box.width>innerWidth) return "bounds "+JSON.stringify([box,rect]);
                const actions=[...el.querySelectorAll(".code-toolbar button[aria-pressed]")];
                if(actions.length!==2 || actions.some(b=>b.offsetHeight<44 || getComputedStyle(b).pointerEvents==="none"))return "buttons";
                if(el.querySelectorAll(".code-gutter-line").length!==3)return "gutter";
                actions[0].click();actions[1].click();
                await wait(()=>el.querySelector("[data-wrap]") && !el.querySelector(".code-gutter"));
                if(!el.querySelector("[data-wrap]") || el.querySelector(".code-gutter"))return "wrap";
                const toggle=bar.querySelector("[aria-pressed]");
                toggle.click();await wait(()=>el.querySelector(".pv-body>pre"));
                if(el.querySelector(".pv-body>pre")?.textContent!==source)return "raw";
                toggle.click();await wait(()=>el.querySelector(".code-gutter"));
                return "ok";
                """, arguments:["width":width, "height":height, "source":source], in:nil, contentWorld:.page)
            XCTAssertEqual(result as? String, "ok", pose)
            if pose == "inner" || pose == "cover" {
                let snapshot = XCTAttachment(image: try await web.takeSnapshot(configuration: nil))
                snapshot.name = "FileTools-" + pose
                snapshot.lifetime = .keepAlways
                add(snapshot)
            }
        }
        _ = try await web.evaluateJavaScript("""
            document.querySelector(".file-actions button:nth-last-child(2)").click();
            document.querySelector(".file-close").click();true
            """)
        XCTAssertTrue(shared)
        XCTAssertTrue(closed)
    }

    @MainActor func testFailedPreviewRetryAndInline() async throws {
        let host = try await activeScene()
        let file = try ImportedFile(name:"船票.csv", data:Data("票号,余票\n001,3".utf8))
        let unknown = try ImportedFile(name:"logs.7z", data:Data("x".utf8))
        var reads = 0, shared = false
        let scope = UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: "attachmentView." + CloudAPI.identifier(scope + "/file1").uuidString) }
        let (web, coordinator) = try await reader([file, unknown], host: XCTUnwrap(host.windows.first), scope: scope,
            share: { shared = $0 == unknown.file }) { requested in
                XCTAssertEqual(requested, file.file)
                reads += 1
                if reads == 1 {
                    try await Task.sleep(for: .milliseconds(600))
                    throw LibraryError.unsupported
                }
                return file.data
            }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }
        let result = try await web.callAsyncJavaScript("""
            const [file,other]=document.querySelectorAll(".manuscript-attachment");
            const wait=async fn=>{for(let i=0;i<140&&!fn();i++) await new Promise(requestAnimationFrame)};
            await wait(()=>file.querySelector(".canvas-asset-loading .skeleton"));
            if(!file.querySelector(".canvas-asset-loading .skeleton"))return "skeleton";
            await wait(()=>file.querySelector(".file-error"));
            if(!file.querySelector(".file-error [data-tone=green]") || other.querySelector(".file-error") ||
                !other.querySelector("[data-tone=orange]"))return "fallback";
            file.querySelector(".file-error>button:last-child").click();
            await wait(()=>file.querySelector("td"));
            if(file.querySelector("td")?.textContent!=="001")return "retry";
            other.dispatchEvent(new Event("select-tools"));
            performBlockTool(Number(other.dataset.toolID),"inline");
            await wait(()=>other.dataset.view==="inline");
            performBlockTool(Number(other.dataset.toolID),"share");
            return other.dataset.view;
            """, arguments:[:], in:nil, contentWorld:.page)
        XCTAssertEqual(result as? String,"inline")
        XCTAssertEqual(reads,2)
        XCTAssertTrue(shared)
    }

    @MainActor func testCanvasFilesAcrossDuoViewports() async throws {
        let host = try await activeScene()
        let file = try ImportedFile(name:"时刻.csv", data:Data("船名,时间\n青屿,07:10".utf8))
        let asset: CloudJSON = ["id":file.file.id,"name":file.file.name,"mime":file.file.mime,
                                "bytes":file.file.bytes,"sha256":file.file.digest]
        let blocks = ["first","second","hidden"].map { ["id":$0, "type":"file", "asset":file.file.id] }
        let cards: [CloudJSON] = [["id":"a","content":"first","x":0,"y":0,"width":330],
                                  ["id":"b","content":"note","x":370,"y":0,"width":330]]
        let scene: CloudJSON = ["schema":"nomi-document-ir/draft-1", "id":"test", "revision":1, "title":"去岛上",
                                "blocks":blocks,"assets":[asset],
                                "notes":[["id":"note","title":"行程","blocks":["second"]] as CloudJSON],
                                "board":["id":"board","placements":cards] as CloudJSON]
        let data = try JSONSerialization.data(withJSONObject:["type":"canvas","id":"board","scene":scene])
        let source = String(decoding:data, as:UTF8.self)
        XCTAssertEqual(Set(ManuscriptAttachment.placedFiles(in:source).keys), ["first","second"])
        var opened = false
        let (web, coordinator) = try await reader([], host:XCTUnwrap(host.windows.first), scope:UUID().uuidString,
            canvas:source, enlarge:{ opened = $0 == file.file }) { requested in
                XCTAssertEqual(requested,file.file)
                return file.data
            }
        defer { ManuscriptPreview.dismantleUIView(web, coordinator: coordinator); web.removeFromSuperview() }
        for (pose, width, height, _, _) in duoViewports + splits {
            web.frame.size = CGSize(width:width,height:height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript("""
                const all=()=>[...document.querySelectorAll(".manuscript-canvas [data-canvas-file]")];
                for(let i=0;i<120 && (innerWidth!==width || !all().every(f=>f.querySelector("td")));i++)
                    await new Promise(requestAnimationFrame);
                if(all().length!==2)return "count";
                for(const f of all()){
                    if(f.querySelector("td")?.textContent!=="青屿" || f.hasAttribute("data-block"))return "cell";
                    f.dispatchEvent(new Event("select-tools"));
                    const r=f.querySelector("td").getBoundingClientRect();
                    if(!f.contains(document.elementFromPoint(r.left+4,r.top+4)) || f.dataset.toolID)return "touch";
                }
                return "ok";
                """, arguments:["width":width], in:nil, contentWorld:.page)
            XCTAssertEqual(result as? String,"ok",pose)
            if pose == "inner" {
                let snapshot = XCTAttachment(image: try await web.takeSnapshot(configuration: nil))
                snapshot.name = "CanvasFiles"
                snapshot.lifetime = .keepAlways
                add(snapshot)
            }
        }
        _ = try await web.evaluateJavaScript("document.querySelector('[data-canvas-file=second] td').click();true")
        XCTAssertTrue(opened)
        let denied = try await web.callAsyncJavaScript("""
            try { await webkit.messageHandlers.readAttachment.postMessage({key:"board",item:"hidden",digest,request:42,offset:0,length:1});return false }
            catch { return true }
            """, arguments:["digest":file.file.digest], in:nil, contentWorld:.page)
        XCTAssertEqual(denied as? Bool, true)
    }
}
