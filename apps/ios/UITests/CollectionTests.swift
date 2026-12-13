import XCTest

final class CollectionTests: XCTestCase {
    @MainActor func testCreateBoardAndReturnToContent() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Project\nOriginal text")
        app.buttons["finishEditing"].tap()
        app.buttons["更多操作"].tap()
        app.buttons["toggleIndex"].tap()
        let buttons = app.webViews.buttons
        XCTAssertTrue(app.webViews.switches["看板"].waitForExistence(timeout: 8))
        app.webViews.switches["看板"].tap()
        buttons["创建状态看板"].tap()
        let columns = buttons.matching(identifier: "新建子文稿")
        XCTAssertTrue(columns.firstMatch.waitForExistence(timeout: 8))
        buttons["视图设置"].tap()
        let name = app.textFields["collectionName"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Workflow")
        app.buttons["saveCollection"].tap()
        XCTAssertTrue(app.webViews.switches["Workflow"].waitForExistence(timeout: 8))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.webViews.switches["Workflow"].waitForExistence(timeout: 8))
        XCTAssertTrue(columns.firstMatch.exists)
        XCTAssertFalse(app.webViews.staticTexts["Original text"].exists)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        shot.name = "Duo collection"
        add(shot)
        buttons["显示正文"].tap()
        XCTAssertTrue(app.webViews.staticTexts["Original text"].waitForExistence(timeout: 8))
        XCTAssertFalse(buttons["视图设置"].exists)
        XCTAssertFalse(app.webViews.switches["Workflow"].exists)

        // A saved index must not produce a second collection below an inserted block.
        app.buttons["更多操作"].tap()
        app.buttons["插入文稿集合"].tap()
        app.buttons["正文末尾"].tap()
        XCTAssertTrue(app.webViews.switches["表格"].waitForExistence(timeout: 8))
        XCTAssertEqual(buttons.matching(identifier: "视图设置").count, 1)
        XCTAssertFalse(app.webViews.switches["Workflow"].exists)
        XCTAssertTrue(app.webViews.staticTexts["Original text"].exists)
    }
}
