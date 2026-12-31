import XCTest
import WebKit
@testable import NomiMobile

private let stateColumn = ManuscriptProperty(id: "state", key: "状态", type: .select, options: ["待安排", "进行中", "已完成"])

private func sampleRecords() throws -> CollectionRecords {
    var state = stateColumn
    state.values = ["进行中"]
    let rows: [CloudJSON] = [
        ["id": "a", "title": "预约北堤的第一班船", "properties": [state.json], "extension": ["key": true]],
        ["id": "b", "title": "查潮汐时间，留出步行到白塔的时间"],
        ["id": "c", "noteId": "note.east"]
    ]
    return try CollectionRecords(["fields": [stateColumn.json], "rows": rows, "titleKey": "事项"] as CloudJSON)
}

final class CollectionRecordsTests: XCTestCase {
    func testProjectionAndLimits() throws {
        let special = try CollectionRecords(["fields": [], "rows": [["id":"a","title":"A|B\\C\r\n𠮷野\nE"]]] as CloudJSON)
        XCTAssertEqual(special.source, "| Name |\n| --- |\n| A\\|B\\\\C<br>𠮷野<br>E |")
        let long = try CollectionRecords(["fields": [], "rows": [["id":"a","title":String(repeating:"😀",count:100_000)]]] as CloudJSON)
        XCTAssertTrue(long.source.isEmpty)
        XCTAssertTrue(long.matches(""))
        XCTAssertFalse(long.matches("外部修改"))
        XCTAssertThrowsError(try CollectionRecords(["fields": [], "rows": [["id":"a","title":"A"],["id":"a","title":"B"]]] as CloudJSON))
        XCTAssertThrowsError(try CollectionRecords(["fields": [], "rows": [["id":"a","noteId":"n","title":"wrong"]]] as CloudJSON))
        XCTAssertThrowsError(try CollectionRecords(["fields": [], "rows": [["id":"a","title":"A","editedAt":"invalid"]]] as CloudJSON))
        XCTAssertThrowsError(try CollectionRecords(["fields": [], "rows": [["id":"a","noteId":"n"],["id":"b","noteId":"n"]]] as CloudJSON))
        XCTAssertThrowsError(try CollectionSettings.read(["active":"a","name":String(repeating:"a",count:101),"views":[["id":"a","layout":"list"]]]))
    }

    func testBasicColumnsAndAdvancedValuesSurviveEdits() throws {
        let column: CloudJSON = ["type":"text","key":"日期","id":"date","format":"date","value":""]
        let cell: CloudJSON = ["type":"text","key":"日期","id":"imported","value":"2026-12","extra":"range"]
        let rows: [CloudJSON] = [["id":"item","title":"A","properties":[cell]]]
        let records = try CollectionRecords(["fields":[column],"rows":rows] as CloudJSON)
            .changingColumn(stateColumn)
        var item = try records.draft(id: "item")
        XCTAssertTrue(item.readOnly.contains("imported"))
        item.cells[0].values = ["2027"]
        XCTAssertThrowsError(try records.applying(item))
        item.cells[0].values = ["2026-12"]
        item.cells[1].values = ["已完成"]
        let next = try records.applying(item)
        let cells = try XCTUnwrap(next.rows.first?["properties"] as? [CloudJSON])
        XCTAssertTrue((cells[0] as NSDictionary).isEqual(to: cell))
        XCTAssertEqual(try next.draft(id:"item").cells.last?.values, ["已完成"])
        let removed = try next.changingColumn(stateColumn, remove:true)
        XCTAssertEqual(removed.fields.count, 1)
        XCTAssertEqual((removed.rows.first?["properties"] as? [CloudJSON])?.count, 1)
        XCTAssertEqual((removed.json["fields"] as? [CloudJSON])?.first?["format"] as? String, "date")
    }

    func testSystemTimesAndMultiSelect() throws {
        let stamp = "2026-12-30T03:15:00.000Z"
        let system: CloudJSON = ["type":"text", "key":"创建时间", "id":"time", "format":"created", "value":""]
        let rows: [CloudJSON] = [["id":"trip", "title":"船票", "createdAt":stamp]]
        let records = try CollectionRecords(["fields":[system], "rows":rows] as CloudJSON)
        XCTAssertTrue(records.groupableFields.isEmpty)
        var filter = records.fields[0]
        filter.values = ["2026"]
        XCTAssertTrue(try records.draft(id:nil, defaults:[filter]).cells[0].values.isEmpty)
        let draft = try records.draft(id:"trip")
        XCTAssertEqual(draft.cells[0].values,[stamp])
        XCTAssertEqual(try records.applying(draft),records)

        var tags = ManuscriptProperty(id:"tags", key:"标签", type:.multi, options:["交通","预约","优先"])
        let withTags = try records.changingColumn(tags)
        var item = try withTags.draft(id:"trip")
        item.cells[1].values = ["交通","预约"]
        try item.cells[1].moveValue(from:"预约",to:"优先")
        tags.updateOption(at:0, name:"出行", tone:2)
        let renamed = try withTags.applying(item).changingColumn(tags)
        XCTAssertEqual(try renamed.draft(id:"trip").cells[1].values,["出行","优先"])
        XCTAssertEqual(renamed.groupableFields,[tags])
    }

    @MainActor func testLocalPackageAndExternalMarkdown() throws {
        let root = URL.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let library = Library(directory: root)
        var parent = Manuscript()
        parent.body = "正文"
        try parent.insertCollection(at: 1, ordinary: true)
        try parent.insertCollection(at: 2)
        let key = parent.parts[1].id
        parent.indexView = key
        XCTAssertEqual(parent.settings(for: key)?.views.map(\.layout), ["table"])
        let records = try sampleRecords()
        try parent.setRecords(records, for: key)
        try parent.configure(.init(name:"行前准备", active:"table"), for:key)
        try library.save(parent)
        let reopened = try XCTUnwrap(Library(directory: root).notes.first)
        XCTAssertEqual(reopened.body, "正文")
        XCTAssertEqual(reopened.records(for: key), records)
        XCTAssertNil(reopened.records(for: parent.parts[2].id))
        XCTAssertEqual(reopened.settings(for: key)?.name, "行前准备")
        let file = root.appending(path: parent.fileName).appending(path: "text/\(key).md")
        XCTAssertEqual(try String(contentsOf:file,encoding:.utf8),records.source)
        try "外部修改".write(to:file,atomically:true,encoding:.utf8)
        let external = Library(directory:root)
        var edited = try XCTUnwrap(external.notes.first)
        XCTAssertNil(edited.expandedCollection)
        XCTAssertNil(edited.records(for:key))
        XCTAssertTrue(edited.body.contains("外部修改"))
        let audio = try ImportedFile(name: "trip.m4a", data: Data([1, 2, 3]))
        XCTAssertThrowsError(try edited.insert(.file(audio), at: .init(key: key)))
        XCTAssertEqual(edited.parts[1].records, records)
        edited.title = "保留外部修改"
        try external.save(edited)
        XCTAssertEqual(try String(contentsOf:file,encoding:.utf8),"外部修改")
    }

    func testCloudProjectionAndVersionedEdits() throws {
        var replica = CloudReplica()
        replica.initialized = true
        var parent = Manuscript()
        parent.body = "正文"
        _ = try replica.edit(parent, original:nil)
        let original = try XCTUnwrap(replica.manuscripts().first)
        var first = original
        try first.insertCollection(at: 0, ordinary: true)
        let key = first.parts[0].id
        first.indexView = key
        let sample = try sampleRecords()
        try first.setRecords(sample, for:key)
        try first.configure(.init(name: "行前准备", active:"table"), for:key)
        _ = try replica.edit(first,original:original)
        let saved = try XCTUnwrap(replica.manuscripts().first)
        XCTAssertEqual(saved.expandedCollection, key)
        XCTAssertFalse(saved.parts[0].editable)
        XCTAssertEqual(saved.records(for:key), sample)
        XCTAssertEqual(saved.body,"正文")
        XCTAssertThrowsError(try sample.draft(id:"c"))
        var item = try sample.draft(id:"a")
        item.title = "更新船票"
        try item.cells[0].moveValue(from:"进行中",to:"已完成")
        var draft = saved
        try draft.setRecords(sample.applying(item), for:key)
        _ = try replica.edit(draft, original:saved)
        XCTAssertThrowsError(try replica.edit(draft,original:saved))
        let updated = try XCTUnwrap(replica.manuscripts().first)
        let data = try XCTUnwrap(updated.records(for:key))
        XCTAssertEqual(data.row("a")?["title"] as? String, "更新船票")
        XCTAssertNotNil(data.row("a")?["extension"])
        XCTAssertEqual((data.row("a")?["editedAt"] as? String)?.count,24)
        XCTAssertEqual(data.row("c")?["noteId"] as? String,"note.east")
        XCTAssertTrue(updated.parts[0].text.contains("| 更新船票 | 已完成 |"))
        XCTAssertTrue(updated.parts[0].text.contains("| [[note.east]] |  |"))
        var added = try data.draft(id:nil)
        added.title = "新行"
        let appended = try data.applying(added)
        XCTAssertEqual(appended.rows.count,4)
        let id = try XCTUnwrap(appended.rows.last?["id"] as? String)
        XCTAssertEqual(try appended.applying(appended.draft(id:id),remove:true),data)
        var map = replica.visible
        var block = try XCTUnwrap(map["block:"+key]?["data"] as? CloudJSON)
        for source in ["","外部编辑"] {
            block["source"] = source
            map["block:"+key]?["data"] = block
            let result = try XCTUnwrap(CloudReplica.manuscripts(in:map).first)
            XCTAssertEqual(result.parts[0].editable,!source.isEmpty)
            XCTAssertEqual(result.records(for:key),source.isEmpty ? data : nil)
            XCTAssertEqual(result.expandedCollection,source.isEmpty ? key : nil)
        }
        block["source"] = ""
        block["records"] = nil
        map["block:"+key]?["data"] = block
        let old = try XCTUnwrap(CloudReplica.manuscripts(in:map).first)
        XCTAssertEqual(old.settings(for:key)?.name,"行前准备")
        XCTAssertEqual(old.expandedCollection,key)
        XCTAssertNil(old.records(for:key))
    }
}

extension ManuscriptRenderingTests {
    @MainActor func testRecordsAcrossDuoViewports() async throws {
        var note = Manuscript(), child = Manuscript(), linked = Manuscript()
        note.remoteID = "note.trip"
        note.body = "周六出发，周日傍晚回程。"
        note.parts = [CloudPart(id: "text.trip", editable: true, text: note.body)]
        try note.insertCollection(at: 1, ordinary: true)
        try note.insertCollection(at: 2)
        let key = note.parts[1].id
        try note.setRecords(sampleRecords(), for: key)
        try note.configure(.init(name:"行前准备", active:"table"), for:key)
        child.title = "民宿地址"
        child.parentID = note.id
        child.remoteID = "note.stay"
        linked.remoteID = "note.east"
        linked.title = "东港骑行路线"
        var status = stateColumn
        status.values = ["已完成"]
        linked.properties = [status]
        linked.body = "PRIVATE"
        let source = note.collectionSource(children:[child], locked:[], library:[linked,child])
        XCTAssertFalse(source.contains("PRIVATE"))
        let web = try await loadOfflineReader(nativeTools: true)
        defer { web.removeFromSuperview() }
        let blocks = ManuscriptPreview.Block.readerValues(note.readerBlocks)
        for (pose,width,height,left,right) in duoViewports + splits {
            web.overrideUserInterfaceStyle = pose.hasSuffix("left") ? .dark : .light
            web.frame.size = CGSize(width:width,height:height)
            web.layoutIfNeeded()
            let result = try await web.callAsyncJavaScript("""
                const q = s => document.querySelector(s);
                const page=q("#page"), data=JSON.parse(source);
                page.style.setProperty("--left",left+"px");
                page.style.setProperty("--right",right+"px");
                for(let i=0;i<100 && innerWidth!==width;i++) await new Promise(requestAnimationFrame);
                const render = (layout, locked=false) => {
                  data.settings[key].active=layout;
                  window.showManuscript("海岛漫游",blocks,locked,[],JSON.stringify(data));
                  return q("[data-records]");
                };
                if(innerWidth!==width)return "width";
                for (const [view,selector] of [["list",".collection-row"],["table","tbody tr"],["board",".collection-card"]]) {
                  const section=render(view);
                  if (!section || section.querySelectorAll(selector).length!==3) return view+" count";
                  if (section.innerText.includes("民宿地址") || !section.innerText.includes("东港骑行路线") ||
                    !q(".note-collection:not([data-records])").innerText.includes("民宿地址"))return view+" sources";
                  if(page.scrollWidth>innerWidth+1 || section.scrollWidth>section.clientWidth+1)return view+" width";
                  if(!section.querySelector(".collection-tools").offsetHeight)return "hidden tools";
                  if([...section.querySelectorAll("button")].some(b=>b.offsetHeight<44))return view+" target";
                  if(view==="board" && (section.querySelectorAll(".collection-grip").length!==2 ||
                    !section.querySelector('[data-lane="已完成"] .collection-card')))return "group";
                  if(view==="table") {
                    const scroller=section.querySelector(".collection-scroll");
                    if(scroller.scrollWidth>scroller.clientWidth){scroller.scrollLeft=10;if(!scroller.scrollLeft)return "scroll"}
                  }
                }
                data.expanded=key;
                const table=data.settings[key].views.find(v=>v.layout==="table");
                table.filter={field:"state",value:"进行中"};
                const locked=render("table",true);
                if(q("article") || q(".collection-tools") || locked.querySelectorAll("tbody tr").length!==1)return "filter";
                locked.querySelector(".collection-tabs button").click();
                await new Promise(requestAnimationFrame);
                if(!q(".collection-row"))return "locked";
                delete table.filter;
                delete data.expanded;
                render("table");
                // Subnote tabs still target the native dock. Only the active tab is highlighted.
                const subnotes = q(".note-collection:not([data-records])");
                const tabs = subnotes.querySelectorAll(".collection-tabs [aria-pressed]");
                if (tabs.length !== 3) return "missing subnote tabs";
                for (const tab of tabs) {
                  tab.click();
                  if (subnotes.dataset.toolTarget !== "collection") return "missing collection tools";
                  if (getComputedStyle(subnotes).outlineStyle !== "none") return "collection outline";
                  window.performBlockTool(Number(subnotes.dataset.toolID), "done");
                }
                return "ok";
                """, arguments:["width":width,"left":left,"right":right,"source":source,"blocks":blocks,"key":key], in:nil,contentWorld:.page)
            XCTAssertEqual(result as? String,"ok",pose)
            if pose == "cover" || pose == "inner" {
                let snapshot = XCTAttachment(image: try await web.takeSnapshot(configuration:nil))
                snapshot.name = "Records-" + pose
                snapshot.lifetime = .keepAlways
                add(snapshot)
            }
        }
    }
}
