#if DEBUG
import XCTest

final class ChatGPTPanelTests: XCTestCase {
    @MainActor func testGuestPanel() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launchArguments = ["-AppleLanguages", "(en)"]
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
        app.buttons["sidebarAccount"].tap()
        app.scrollViews.containing(.button, identifier: "generalSettings").firstMatch.swipeUp()
        let connect = app.buttons["connectChatGPT"]
        XCTAssertTrue(connect.waitForExistence(timeout: 6))
        XCTAssertFalse(app.buttons["sendTranslation"].exists)
        XCTAssertFalse(app.staticTexts["The early train leaves at nine."].exists)
        XCTAssertFalse(app.buttons["Connect another account"].exists)
        XCTAssertEqual(app.buttons.matching(identifier: "connectChatGPT").count, 1)
        connect.tap()
        let promptButton = app.alerts.buttons["Continue with ChatGPT"]
        XCTAssertTrue(promptButton.waitForExistence(timeout: 5))
        guard ProcessInfo.processInfo.environment["NOMI_CHECK_CHATGPT_CONSENT"] == "1" else {
            app.alerts.buttons["Cancel"].tap()
            app.buttons["generalSettings"].tap()
            XCTAssertTrue(app.buttons["appearancePicker"].waitForExistence(timeout: 5))
            XCTAssertFalse(app.buttons["chatGPTSettings"].exists)
            XCTAssertFalse(connect.exists)
            return
        }
        promptButton.tap()
        let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let consent = spring.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["Continue", "继续"])).firstMatch
        if consent.waitForExistence(timeout: 6) { consent.tap() }
        let prompt = app.webViews.descendants(matching: .any).matching(NSPredicate(
            format: "label MATCHES[c] %@", ".*(Email address|Email or phone|Continue with Google|Log in or sign up|电子邮件地址|登录或注册|使用 Google 继续).*")).firstMatch
        XCTAssertTrue(prompt.waitForExistence(timeout: 30))
    }

    @MainActor func testStandaloneTranslationStartsEmpty() {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Travel\nTrain")
        app.buttons["finishEditing"].tap()
        XCTAssertTrue(app.textViews["manuscriptReader"].waitForExistence(timeout: 6))
        app.buttons["更多操作"].tap()
        app.buttons["translateText"].tap()
        let source = app.descendants(matching: .any)["translationSource"].firstMatch
        XCTAssertTrue(source.waitForExistence(timeout: 6))
        XCTAssertTrue(["", "输入或粘贴原文"].contains(source.value as? String ?? ""))
        source.tap()
        source.typeText("Morning")
        XCTAssertEqual(source.value as? String, "Morning")
        XCTAssertFalse(app.buttons["sendTranslation"].exists)
    }

    @MainActor func testTableSelectionPreview() {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Trip")
        app.buttons["format-table"].tap()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.descendants(matching: .any)["列操作"].waitForExistence(timeout: 10))
        app.typeText("Coffee")
        let cell = web.textViews["正文"]
        XCTAssertEqual(cell.value as? String, "Coffee")
        cell.doubleTap()
        let action = app.buttons["translateSelection"]
        XCTAssertTrue(action.waitForExistence(timeout: 5))
        action.tap()
        XCTAssertTrue(app.buttons["connectChatGPT"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.descendants(matching: .any)["translationSource"].firstMatch.value as? String, "Coffee")
    }

    @MainActor func testSelectionPreviewDoesNotSendOrChangeNote() {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launchArguments = ["-AppleLanguages", "(en)"]
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Travel\nTrain")
        editor.doubleTap()
        let action = app.buttons["translateSelection"]
        XCTAssertTrue(action.waitForExistence(timeout: 5))
        action.tap()
        XCTAssertTrue(app.buttons["connectChatGPT"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.descendants(matching: .any)["translationSource"].firstMatch.value as? String, "Train")
        app.buttons["Close"].firstMatch.tap()
        XCTAssertEqual(editor.value as? String, "Travel\nTrain")
    }
}
#endif
