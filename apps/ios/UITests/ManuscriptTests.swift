import Vision
import XCTest

final class ManuscriptTests: XCTestCase {
    @MainActor func testDocumentLifecycle() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        XCTAssertFalse(app.staticTexts["还没有文稿"].exists)
        app.buttons["emptyManuscript"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("River walk\nA morning by the river.")
        app.buttons["finishEditing"].tap()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        XCTAssertEqual(reader.value as? String, "River walk\nA morning by the river.")
        // The title can sit below the toolbar or beside the Duo rail.
        let recognize = VNRecognizeTextRequest()
        // A landscape screenshot can carry its rotation in UIImage metadata.
        // Vision coordinates and the tap must use the same displayed orientation.
        let readerImage = reader.screenshot().image
        let upright = UIGraphicsImageRenderer(size: readerImage.size).image { _ in readerImage.draw(at: .zero) }
        try VNImageRequestHandler(cgImage: XCTUnwrap(upright.cgImage)).perform([recognize])
        let title = try XCTUnwrap(recognize.results?.first { $0.topCandidates(1).first?.string == "River walk" })
        reader.coordinate(withNormalizedOffset: CGVector(dx: title.boundingBox.maxX, dy: 1 - title.boundingBox.midY)).tap()
        editor.typeText(" notes")
        app.buttons["finishEditing"].tap()
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        XCTAssertEqual(reader.value as? String, "River walk notes\nA morning by the river.")
        app.terminate()
        app.launch()
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        XCTAssertEqual(reader.value as? String, "River walk notes\nA morning by the river.")
        let pinned = app.buttons["收起目录"].exists
        if pinned { app.buttons["收起目录"].tap() }
        app.buttons["打开目录"].tap()
        XCTAssertFalse(app.textFields["searchField"].exists)
        app.buttons["openSearch"].tap()
        let search = app.textFields["searchField"]
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.typeText("missing")
        XCTAssertTrue(app.staticTexts["没有匹配的文稿"].waitForExistence(timeout: 5))
        app.buttons["清空搜索"].tap()
        search.typeText("morning")
        let result = app.buttons["searchResult"].firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 5))
        capture("duo-search-typing")
        app.buttons["标题"].tap()
        XCTAssertTrue(app.staticTexts["没有匹配的文稿"].exists)
        app.buttons["正文"].tap()
        search.tap()
        search.typeText("\n")
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        XCTAssertTrue(result.exists)
        capture("duo-search-submitted")
        result.tap()
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        XCTAssertEqual(reader.value as? String, "River walk notes\nA morning by the river.")
        XCTAssertTrue(app.buttons[pinned ? "收起目录" : "打开目录"].exists)
        func deleteFromMenu() {
            if app.buttons["更多操作"].isHittable { app.buttons["更多操作"].tap() }
            else {
                if !app.buttons["noteRow"].firstMatch.isHittable { app.buttons["打开目录"].tap() }
                app.buttons["noteRow"].firstMatch.press(forDuration: 0.8)
            }
            app.buttons["删除文稿"].tap()
        }
        deleteFromMenu()
        app.alerts.buttons["取消"].tap()
        if !pinned && app.buttons["收起目录"].exists { app.buttons["收起目录"].tap() }
        XCTAssertEqual(reader.value as? String, "River walk notes\nA morning by the river.")
        deleteFromMenu()
        app.alerts.buttons["删除"].tap()
        if !pinned && app.buttons["收起目录"].exists { app.buttons["收起目录"].tap() }
        XCTAssertTrue(app.buttons["emptyManuscript"].waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["emptyManuscript"].exists)
    }

    @MainActor func testManuscriptActions() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let reader = app.textViews["manuscriptReader"]
        let editor = app.textViews["manuscriptText"]
        let menu = app.buttons["更多操作"]
        let done = app.buttons["finishEditing"]
        func create(_ text: String) {
            app.buttons["newRoot"].tap()
            XCTAssertTrue(editor.waitForExistence(timeout: 5))
            editor.typeText(text)
            done.tap()
            XCTAssertTrue(reader.waitForExistence(timeout: 5))
        }
        create("Destination")
        create("Field notes\nNeedle in this note.")
        menu.tap()
        app.buttons["锁定编辑"].tap()
        app.terminate()
        app.launch()
        reader.tap()
        XCTAssertFalse(editor.exists)
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        menu.tap()
        XCTAssertTrue(app.buttons["解除编辑锁定"].exists)
        app.buttons["文内查找"].tap()
        XCTAssertTrue(app.textViews["findManuscriptText"].waitForExistence(timeout: 5))
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText("Needle")
        XCTAssertTrue((field.value as? String)?.contains("Needle") == true)
        app.navigationBars.buttons["关闭"].tap()
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        menu.tap()
        app.buttons["移动文稿"].tap()
        app.buttons["Destination"].tap()
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        menu.tap()
        app.buttons["解除编辑锁定"].tap()
        reader.tap()
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        done.tap()
        let child = app.buttons.matching(identifier: "noteRow").matching(NSPredicate(format: "label == %@", "Field notes")).firstMatch
        if !child.isHittable { app.buttons["打开目录"].tap() }
        XCTAssertEqual(child.value as? String, "第2层")
        child.tap()
        app.buttons["分享文稿"].tap()
        XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 5))
    }

    @MainActor func testSidebarNoteMenu() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launchArguments += ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        continueAfterFailure = false
        func write(_ title: String) {
            let editor = app.textViews["manuscriptText"]
            XCTAssertTrue(editor.waitForExistence(timeout: 5))
            editor.typeText(title)
            app.buttons["finishEditing"].tap()
            XCTAssertTrue(editor.waitForNonExistence(timeout: 5))
        }
        func row(_ title: String) -> XCUIElement {
            app.buttons.matching(identifier: "noteRow").matching(NSPredicate(format: "label == %@", title)).firstMatch
        }
        func showSidebar() {
            if app.buttons["打开目录"].exists { app.buttons["打开目录"].tap() }
            XCTAssertTrue(app.buttons["noteRow"].firstMatch.waitForExistence(timeout: 5))
        }
        func menu(_ title: String) {
            row(title).press(forDuration: 0.9)
            XCTAssertTrue(app.buttons["New subnote"].waitForExistence(timeout: 3))
            XCTAssertTrue(app.buttons["Move to…"].isHittable)
            XCTAssertTrue(app.buttons["Delete note"].isHittable)
            XCTAssertFalse(app.buttons["Show in Finder"].exists)
            XCTAssertFalse(app.buttons["Open subnotes folder"].exists)
        }

        app.buttons["newRoot"].tap()
        write("Research")
        showSidebar()
        menu("Research")
        app.buttons["New subnote"].tap()
        write("Reading")
        showSidebar()
        XCTAssertEqual(row("Reading").value as? String, "Level 2")
        menu("Reading")
        app.buttons["Move to…"].tap()
        app.buttons["Root"].tap()
        XCTAssertEqual(row("Reading").value as? String, "Root note")
        // Hold a different row from the open note, as in the portrait drawer.
        let target = row("Research")
        XCTAssertFalse(target.isSelected)
        let before = target.frame
        menu("Research")
        capture("sidebar-menu")
        app.buttons["Delete note"].tap()
        let message = app.alerts.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Research'")).firstMatch
        XCTAssertTrue(message.waitForExistence(timeout: 4))
        app.alerts.buttons["Cancel"].tap()
        XCTAssertTrue(target.isHittable)
        XCTAssertEqual(target.frame.minY, before.minY, accuracy: 1)
        XCTAssertTrue(row("Reading").isSelected)
        menu("Research")
        app.buttons["Delete note"].tap()
        app.alerts.buttons["Delete"].tap()
        XCTAssertTrue(row("Research").waitForNonExistence(timeout: 5))
        XCTAssertTrue(row("Reading").isSelected)

        menu("Reading")
        app.buttons["New subnote"].tap()
        write("Child")
        showSidebar()
        menu("Reading")
        app.buttons["Delete note"].tap()
        let scope = app.alerts.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Reading' AND label CONTAINS 'subnotes (1)'")).firstMatch
        XCTAssertTrue(scope.waitForExistence(timeout: 5))
        capture("sidebar-delete-branch")
        app.alerts.buttons["Cancel"].tap()
        XCTAssertTrue(row("Child").isSelected)
        menu("Reading")
        app.buttons["Delete note"].tap()
        app.alerts.buttons["Delete"].tap()
        XCTAssertTrue(row("Reading").waitForNonExistence(timeout: 5))
        XCTAssertFalse(row("Child").exists)
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["emptyManuscript"].waitForExistence(timeout: 5))
    }

    @MainActor func testRootAndChildAfterRotation() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .landscapeLeft
        app.launch()
        let compose = app.buttons["newRoot"]
        func title(_ name: String) {
            let field = app.textViews["manuscriptText"]
            XCTAssertTrue(field.waitForExistence(timeout: 5))
            XCTAssertFalse(app.sheets.firstMatch.exists)
            field.tap()
            field.typeText(name)
            app.buttons["finishEditing"].tap()
            XCTAssertTrue(field.waitForNonExistence(timeout: 5))
        }
        func row(_ name: String) -> XCUIElement {
            app.buttons.matching(identifier: "noteRow").matching(NSPredicate(format: "label == %@", name)).firstMatch
        }
        func showDirectory() {
            if !app.buttons["noteRow"].firstMatch.isHittable && app.buttons["打开目录"].isHittable {
                app.buttons["打开目录"].tap()
                XCTAssertTrue(app.buttons["noteRow"].firstMatch.waitForExistence(timeout: 5))
            }
        }
        func checkCorner() {
            XCTAssertTrue(compose.isHittable)
            let window = app.windows.firstMatch.frame
            let nearestEdge = min(compose.frame.minX - window.minX, window.maxX - compose.frame.maxX)
            XCTAssertEqual(nearestEdge, 24, accuracy: 3)
            checkComposeInset(compose, in: window)
            print("Duo compose", compose.frame, "window", window)
        }

        checkCorner()
        compose.tap()
        title("Research")
        showDirectory()
        XCTAssertTrue(row("Research").exists)
        row("Research").press(forDuration: 0.9)
        let addChild = app.buttons["新建子文稿"]
        XCTAssertTrue(addChild.waitForExistence(timeout: 5))
        capture("duo-child-menu")
        addChild.tap()
        title("Reading")
        showDirectory()
        XCTAssertEqual(row("Reading").value as? String, "第2层")
        row("Reading").tap()
        compose.tap()
        title("Inbox")
        showDirectory()
        XCTAssertEqual(row("Inbox").value as? String, "根文稿")
        capture("duo-compose-landscape")
        let parent = row("Research")
        let child = row("Reading")
        parent.tap()
        XCTAssertTrue(parent.isSelected)
        XCTAssertTrue(child.isHittable)
        XCTAssertEqual(parent.frame.minX, child.frame.minX, accuracy: 1)
        XCTAssertEqual(parent.frame.minX, row("Inbox").frame.minX, accuracy: 1)
        parent.tap()
        XCTAssertTrue(child.waitForNonExistence(timeout: 5))
        XCTAssertTrue(parent.isSelected)
        row("Inbox").tap()
        showDirectory()
        parent.tap()
        XCTAssertTrue(child.isHittable)
        XCTAssertFalse(app.buttons["childDocument"].exists)
        child.tap()
        XCTAssertTrue((app.textViews["manuscriptReader"].value as? String)?.hasPrefix("Reading") == true)
        showDirectory()
        XCTAssertTrue(child.isSelected)
        app.terminate()
        app.launch()
        showDirectory()
        XCTAssertEqual(row("Reading").value as? String, "第2层")
        XCUIDevice.shared.orientation = .portrait
        if !compose.isHittable && app.buttons["收起目录"].isHittable { app.buttons["收起目录"].tap() }
        checkCorner()
        capture("duo-compose-portrait")
    }

    @MainActor func testWideSidebarControls() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let window = app.windows.firstMatch.frame
        guard window.width >= 700, window.width > window.height else {
            throw XCTSkip("需要展开的横屏窗口")
        }
        let close = app.buttons["收起目录"]
        let open = app.buttons["打开目录"]
        let search = app.buttons["openSearch"]
        let account = app.buttons["sidebarAccount"]
        let logo = app.images["Nomi"]
        XCTAssertTrue(close.isHittable)
        XCTAssertTrue(logo.exists)
        XCTAssertGreaterThanOrEqual(logo.frame.minX - window.minX, 28)
        XCTAssertEqual(logo.frame.minY - window.minY, 40, accuracy: 0.5)
        let list = app.scrollViews["sidebarResults"].frame
        XCTAssertEqual(list.maxY, window.maxY, accuracy: 1)
        if close.frame.midX < window.midX {
            XCTAssertLessThanOrEqual(close.frame.maxX, list.minX)
        } else {
            XCTAssertGreaterThanOrEqual(close.frame.minX, list.maxX)
        }
        XCTAssertLessThan(search.frame.midX, account.frame.midX)
        XCTAssertEqual(search.frame.midY, account.frame.midY, accuracy: 2)
        XCTAssertLessThan(account.frame.maxX, list.maxX)
        let share = app.buttons["分享文稿"]
        let more = app.buttons["更多操作"]
        let shareFrame = share.frame
        let moreFrame = more.frame
        XCTAssertLessThan(close.frame.midY, shareFrame.midY)
        XCTAssertLessThan(shareFrame.midY, moreFrame.midY)
        let compose = app.buttons["newRoot"]
        XCTAssertTrue(compose.isHittable)
        XCTAssertEqual(compose.frame.midX, close.frame.midX, accuracy: 2)
        XCTAssertEqual(compose.frame.midY, search.frame.midY, accuracy: 2)
        let composeFrame = compose.frame
        XCTAssertLessThan(moreFrame.midY, composeFrame.midY)
        let railX = close.frame.midX
        let toggleSize = close.frame.size
        capture("duo-wide-sidebar-open")
        close.tap()
        XCTAssertTrue(open.waitForExistence(timeout: 5))
        XCTAssertEqual(open.frame.midX, railX, accuracy: 2)
        XCTAssertEqual(open.frame.size, toggleSize)
        XCTAssertTrue(open.isHittable)
        XCTAssertFalse(search.exists)
        XCTAssertFalse(account.exists)
        XCTAssertEqual(share.frame, shareFrame)
        XCTAssertEqual(more.frame, moreFrame)
        XCTAssertEqual(compose.frame, composeFrame)
        capture("duo-wide-sidebar-closed")
        open.tap()
        search.tap()
        XCTAssertTrue(app.textFields["searchField"].waitForExistence(timeout: 5))
        app.buttons["关闭搜索"].tap()
        account.tap()
        XCTAssertTrue(app.textFields["loginEmail"].waitForExistence(timeout: 5))
    }

    // Run in each tall inner-display pose selected in Device Hub.
    @MainActor func testUnfoldedPortraitControls() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let window = app.windows.firstMatch.frame
        guard window.width >= 600, window.height > window.width else {
            throw XCTSkip("需要竖长的 Duo 展开内屏")
        }
        let close = app.buttons["收起目录"]
        let open = app.buttons["打开目录"]
        let search = app.buttons["openSearch"]
        let account = app.buttons["sidebarAccount"]
        let create = app.buttons["newRoot"]
        XCTAssertTrue(open.isHittable)
        XCTAssertLessThan(open.frame.midY, window.minY + window.height / 4)
        XCTAssertGreaterThan(create.frame.midY, window.midY)
        XCTAssertGreaterThan(create.frame.midX, window.midX)
        let headerY = open.frame.midY
        let more = app.buttons["更多操作"]
        let origin = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
        func point(_ button: XCUIElement) -> XCUICoordinate {
            origin.withOffset(CGVector(dx: button.frame.midX - window.minX, dy: button.frame.midY - window.minY))
        }
        let morePoint = point(more)
        let createPoint = point(create)
        XCTAssertTrue(app.buttons["分享文稿"].exists)
        open.tap()
        XCTAssertTrue(close.isHittable)
        XCTAssertEqual(close.frame.midY, headerY, accuracy: 6)
        let logo = app.images["Nomi"].frame
        let list = app.scrollViews["sidebarResults"].frame
        XCTAssertEqual(logo.minY - window.minY, 40, accuracy: 0.5)
        XCTAssertEqual(logo.minX - list.minX, 32, accuracy: 0.5)
        XCTAssertEqual(close.frame.midY, logo.midY, accuracy: 1)
        XCTAssertEqual(list.maxY, window.maxY, accuracy: 1)
        XCTAssertTrue(search.isHittable)
        XCTAssertLessThan(search.frame.midX, account.frame.midX)
        XCTAssertEqual(search.frame.midY, account.frame.midY, accuracy: 2)
        point(search).tap()
        XCTAssertTrue(app.textFields["searchField"].waitForExistence(timeout: 3))
        app.buttons["关闭搜索"].tap()
        morePoint.tap()
        XCTAssertTrue(open.isHittable)
        XCTAssertFalse(app.buttons["删除文稿"].exists)
        open.tap()
        createPoint.tap()
        XCTAssertTrue(open.isHittable)
        XCTAssertTrue(search.waitForNonExistence(timeout: 3))
        XCTAssertTrue(app.buttons["emptyManuscript"].exists)
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        create.tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        let done = app.buttons["finishEditing"]
        XCTAssertEqual(done.frame.midY, open.frame.midY, accuracy: 4)
        XCTAssertGreaterThan(done.frame.midX, open.frame.midX)
        done.tap()
        XCTAssertTrue(app.textViews["manuscriptReader"].waitForExistence(timeout: 5))
        XCTAssertFalse(done.exists)
        let sharePoint = point(app.buttons["分享文稿"])
        open.tap()
        capture("duo-portrait-drawer")
        sharePoint.tap()
        XCTAssertTrue(open.isHittable)
        XCTAssertFalse(app.otherElements["ActivityListView"].exists)
        more.tap()
        XCTAssertTrue(app.buttons["移动文稿"].isHittable)
    }

    @MainActor private func checkComposeInset(_ compose: XCUIElement, in window: CGRect) {
        let cameraBelow = window.size == CGSize(width: 678, height: 466) && compose.frame.midX > window.midX
        let inset = window.maxY - compose.frame.maxY
        if cameraBelow {
            XCTAssertEqual(inset, 84, accuracy: 3)
        } else {
            XCTAssertTrue((17...45).contains(inset))
        }
    }

    // Derive placement from the visible buttons before scrolling. Both screens
    // can rotate, so the window aspect ratio alone cannot identify the rail.
    @MainActor private func checkReadingScroll(_ app: XCUIApplication, surface: XCUIElement,
                                               velocity: XCUIGestureVelocity = .default) {
        let compose = app.buttons["newRoot"]
        let share = app.buttons["shareManuscript"]
        let directory = app.buttons["收起目录"].exists ? app.buttons["收起目录"] : app.buttons["打开目录"]
        let more = app.buttons["更多操作"]
        let side = share.exists && abs(directory.frame.midX - share.frame.midX) < 44
        surface.swipeUp(velocity: velocity)
        if side {
            for button in [directory, share, more, compose] {
                XCTAssertTrue(button.isHittable, "Side action disappeared: \(button)")
            }
            checkComposeInset(compose, in: app.windows.firstMatch.frame)
        } else {
            XCTAssertTrue(compose.waitForNonExistence(timeout: 4))
            XCTAssertFalse(share.exists)
            XCTAssertFalse(directory.exists)
            XCTAssertFalse(more.exists)
        }
    }

    @MainActor func testImmersiveReadingInCurrentPose() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let compose = app.buttons["newRoot"]
        let finish = app.buttons["finishEditing"]
        let window = app.windows.firstMatch
        func check(_ surface: XCUIElement, name: String) {
            XCTAssertTrue(surface.waitForExistence(timeout: 8))
            XCTAssertTrue(compose.waitForExistence(timeout: 4))
            let frame = surface.frame
            func checkFrame() {
                let current = surface.frame
                XCTAssertEqual(current.minX, frame.minX, accuracy: 0.5)
                XCTAssertEqual(current.minY, frame.minY, accuracy: 0.5)
                XCTAssertEqual(current.width, frame.width, accuracy: 0.5)
                XCTAssertEqual(current.height, frame.height, accuracy: 0.5)
            }
            surface.swipeDown(velocity: .fast)
            checkReadingScroll(app, surface: surface, velocity: .slow)
            checkFrame()
            print("Reading position", name, window.frame)
            capture(name)
            surface.swipeDown(velocity: .slow)
            XCTAssertTrue(compose.waitForExistence(timeout: 4))
            XCTAssertTrue(compose.isHittable)
            checkFrame()
        }
        let editor = app.textViews["manuscriptText"]
        for rich in [false, true] {
            compose.tap()
            XCTAssertTrue(editor.waitForExistence(timeout: 6))
            let text = "Reading\n" + String(repeating: "## 车窗与海\nA train.\n\n", count: 18)
            let section = "## 车窗与海\nA train.\n\n沿海岸线向北，窗外是一片深蓝。\n\n1. 看海 The sea\n2. 听风 The wind\n\n"
            editor.typeText(rich ? "Reading\n" + String(repeating: section, count: 7) : text + "End")
            finish.tap()
            if !rich {
                check(app.textViews["manuscriptReader"], name: "native")
                continue
            }
            let web = app.webViews.firstMatch
            XCTAssertTrue(web.staticTexts["A train."].firstMatch.waitForExistence(timeout: 10))
            let poses = Int(ProcessInfo.processInfo.environment["NOMI_READING_POSES"] ?? "") ?? 1
            for index in 0..<poses {
                if index > 0 {
                    print("Ready for reading pose", index)
                    Thread.sleep(forTimeInterval: 5)
                }
                check(web, name: "rich-\(index)")
            }
        }
    }

    @MainActor func testDocumentScrollsBehindFloatingButtons() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let window = app.windows.firstMatch.frame
        let compose = app.buttons["newRoot"]
        compose.tap()
        let field = app.textViews["manuscriptText"]
        field.typeText("Reading layout\nA paragraph")
        app.buttons["finishEditing"].tap()
        let usesFloatingToolbar = app.buttons["shareManuscript"].exists
        func checkViewport(_ surface: XCUIElement) {
            XCTAssertTrue(surface.waitForExistence(timeout: 5))
            if usesFloatingToolbar {
                XCTAssertEqual(surface.frame.minY, window.minY, accuracy: 1)
            }
            XCTAssertGreaterThanOrEqual(surface.frame.maxY, compose.frame.maxY)
            XCTAssertFalse(app.buttons["paragraphStyles"].exists)
        }
        checkViewport(app.textViews["manuscriptReader"])
        compose.tap()
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        if usesFloatingToolbar {
            XCTAssertEqual(field.frame.minY, window.minY, accuracy: 1)
        }
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        if keyboard.frame.width >= window.width - 1 && keyboard.frame.minY < window.maxY && keyboard.frame.maxY >= window.maxY - 1 {
            XCTAssertEqual(field.frame.maxY, keyboard.frame.minY, accuracy: 2)
            let styles = app.buttons["paragraphStyles"]
            XCTAssertTrue(styles.isHittable)
            XCTAssertGreaterThan(field.frame.maxY, styles.frame.maxY)
        }
        field.typeText("Checklist\n" + String(repeating: "- [ ] Read\n", count: 48))
        app.buttons["finishEditing"].tap()
        let web = app.webViews.firstMatch
        checkViewport(web)
        XCTAssertTrue(web.staticTexts["Checklist"].firstMatch.waitForExistence(timeout: 8))
        checkReadingScroll(app, surface: web)
        capture("document-after-reading-scroll")
        web.swipeDown()
        XCTAssertTrue(compose.waitForExistence(timeout: 4))
        checkViewport(web)
        XCTAssertTrue(compose.isHittable)
    }

    @MainActor func testWideSidebarFooterDuringEditing() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let window = app.windows.firstMatch
        guard window.frame.width >= 700, window.frame.width > window.frame.height else {
            throw XCTSkip("需要展开的横屏窗口")
        }
        let editor = app.textViews["manuscriptText"]
        let reader = app.textViews["manuscriptReader"]
        let search = app.buttons["openSearch"]
        let account = app.buttons["sidebarAccount"]
        let searchY = search.frame.midY
        let accountY = account.frame.midY
        let railX = app.buttons["收起目录"].frame.midX
        XCTAssertLessThan(search.frame.midX, account.frame.midX)
        XCTAssertEqual(accountY, searchY, accuracy: 2)
        app.buttons["newRoot"].tap()
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        XCTAssertTrue(editor.exists)
        let done = app.buttons["finishEditing"]
        let editingAction = done.exists ? done : app.buttons["BottomOverflowBarButtonItem"]
        XCTAssertTrue(editingAction.exists)
        XCTAssertEqual(editingAction.frame.midX, railX, accuracy: 2)
        let keyboardFrame = keyboard.frame
        let docked = keyboardFrame.maxY >= window.frame.maxY - 1
            && keyboardFrame.width >= window.frame.width - 1
        if docked {
            XCTAssertLessThanOrEqual(editor.frame.maxY, keyboardFrame.minY + 1)
        }
        XCTAssertEqual(search.frame.midY, searchY, accuracy: 1)
        XCTAssertEqual(account.frame.midY, accountY, accuracy: 1)

        app.buttons["noteRow"].firstMatch.tap()
        XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
        XCTAssertTrue(reader.exists)
        XCTAssertEqual(search.frame.midY, searchY, accuracy: 1)
        XCTAssertEqual(account.frame.midY, accountY, accuracy: 1)
    }

    @MainActor func testWideSidebarEdgeDrag() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .landscapeLeft
        app.launch()
        let close = app.buttons["收起目录"]
        let open = app.buttons["打开目录"]
        let sidebar = app.scrollViews["sidebarResults"]
        guard close.waitForExistence(timeout: 8), app.windows.firstMatch.frame.width >= 700 else {
            throw XCTSkip("需要展开的横屏窗口")
        }
        let width = sidebar.frame.width
        let origin = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
        func drag(_ start: CGFloat, _ end: CGFloat) {
            origin.withOffset(CGVector(dx: start, dy: 180))
                .press(forDuration: 0.08, thenDragTo: origin.withOffset(CGVector(dx: end, dy: 180)),
                       withVelocity: .slow, thenHoldForDuration: 0.3)
        }

        drag(width + 110, width - 70)
        XCTAssertTrue(close.isHittable)
        drag(width - 12, width - 48)
        XCTAssertTrue(close.isHittable)
        drag(width - 12, 30)
        XCTAssertTrue(open.waitForExistence(timeout: 3))
        XCTAssertFalse(app.buttons["openSearch"].exists)
        drag(80, width - 12)
        XCTAssertTrue(open.isHittable)
        drag(12, 48)
        XCTAssertTrue(open.isHittable)
        drag(12, width - 12)
        XCTAssertTrue(close.waitForExistence(timeout: 3))
        XCTAssertTrue(close.isHittable)
        XCTAssertEqual(sidebar.frame.minX, app.windows.firstMatch.frame.minX, accuracy: 1)
        XCTAssertTrue(app.buttons["openSearch"].exists)
    }

    @MainActor func testDrawerStopsAtLeadingEdge() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let open = app.buttons["打开目录"]
        let close = app.buttons["收起目录"]
        let list = app.scrollViews["sidebarResults"]
        let window = app.windows.firstMatch
        let origin = window.coordinate(withNormalizedOffset: .zero)
        func drag(_ from: CGFloat, _ to: CGFloat) {
            let y = window.frame.height * 0.45
            origin.withOffset(CGVector(dx: from, dy: y)).press(forDuration: 0.15,
                thenDragTo: origin.withOffset(CGVector(dx: to, dy: y)),
                withVelocity: .slow, thenHoldForDuration: 0.25)
        }

        if !open.exists { close.tap() }
        open.tap()
        XCTAssertTrue(list.waitForExistence(timeout: 3))
        let frame = list.frame
        let left = frame.minX - window.frame.minX
        drag(left + 20, left + frame.width * 0.9)
        XCTAssertTrue(close.isHittable)
        XCTAssertEqual(list.frame.minX, frame.minX, accuracy: 1)
        drag(left + frame.width * 0.85, left + 20)
        XCTAssertTrue(open.waitForExistence(timeout: 3))
        drag(12, frame.width * 0.9)
        XCTAssertTrue(close.waitForExistence(timeout: 3))
        XCTAssertEqual(list.frame.minX, frame.minX, accuracy: 1)
    }

    @MainActor func testFoldedSidebarActions() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        let window = app.windows.firstMatch.frame
        guard window.size == CGSize(width: 466, height: 678) else {
            throw XCTSkip("需要折叠的 Duo 外屏，当前窗口为 \(window)")
        }
        let open = app.buttons["打开目录"]
        let close = app.buttons["收起目录"]
        let compose = app.buttons["newRoot"]
        let account = app.buttons["sidebarAccount"]
        let toggleFrame = open.frame
        let actionFrame = compose.frame
        XCTAssertEqual(toggleFrame.midX, window.maxX - 48, accuracy: 2)
        if ProcessInfo.processInfo.environment["NOMI_CHECK_PLAYBACK_RAIL"] == "1" {
            // With Now Playing expanded, the Wi-Fi indicator extends to y = 222 pt.
            XCTAssertGreaterThan(toggleFrame.minY, window.minY + 222)
        } else {
            XCTAssertGreaterThanOrEqual(toggleFrame.midY, window.minY + 196)
        }
        XCTAssertTrue(open.isHittable)
        XCTAssertEqual(actionFrame.midX, toggleFrame.midX, accuracy: 2)
        XCTAssertEqual(actionFrame.midY, window.maxY - 48, accuracy: 2)
        XCTAssertFalse(account.exists)
        let share = app.buttons["分享文稿"]
        let more = app.buttons["更多操作"]
        XCTAssertLessThan(toggleFrame.midY, share.frame.midY)
        XCTAssertLessThan(share.frame.midY, more.frame.midY)
        XCTAssertLessThan(more.frame.midY, actionFrame.midY)
        capture("duo-cover-closed")
        func drag(from start: CGFloat, to end: CGFloat) {
            let window = app.windows.firstMatch
            window.coordinate(withNormalizedOffset: CGVector(dx: start, dy: 0.45))
                .press(forDuration: 0.08, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: end, dy: 0.45)))
        }
        drag(from: 0.035, to: 0.67)
        XCTAssertTrue(close.waitForExistence(timeout: 5))
        XCTAssertEqual(app.images["Nomi"].frame.minY - window.minY, 40, accuracy: 0.5)
        XCTAssertFalse(app.textFields["searchField"].exists)
        XCTAssertEqual(close.frame.midX, toggleFrame.midX, accuracy: 2)
        XCTAssertEqual(close.frame.midY, toggleFrame.midY, accuracy: 2)
        let searchButton = app.buttons["openSearch"]
        XCTAssertEqual(compose.frame.midX, close.frame.midX, accuracy: 2)
        XCTAssertEqual(compose.frame.midY, close.frame.midY + 60, accuracy: 2)
        XCTAssertTrue(compose.isHittable)
        XCTAssertLessThan(compose.frame.maxY, account.frame.minY)
        XCTAssertEqual(searchButton.frame.midX, actionFrame.midX, accuracy: 2)
        XCTAssertEqual(searchButton.frame.midY, actionFrame.midY, accuracy: 2)
        XCTAssertLessThan(account.frame.maxY, searchButton.frame.minY)
        XCTAssertFalse(app.buttons["分享文稿"].exists)
        XCTAssertFalse(app.buttons["更多操作"].exists)
        let list = app.scrollViews["sidebarResults"]
        XCTAssertEqual(window.maxX - list.frame.maxX, 96, accuracy: 1)
        capture("duo-cover-open")
        let gap = (compose.frame.maxY + account.frame.minY) / 2
        app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: close.frame.midX - window.minX, dy: gap - window.minY)).tap()
        XCTAssertTrue(open.waitForExistence(timeout: 4))
        XCTAssertFalse(app.textViews["manuscriptText"].exists)
        XCTAssertEqual(compose.frame, actionFrame)
        open.tap()
        XCTAssertTrue(close.waitForExistence(timeout: 4))
        drag(from: 0.18, to: 0.72)
        XCTAssertTrue(close.isHittable)
        drag(from: 0.68, to: 0.1)
        XCTAssertTrue(open.waitForExistence(timeout: 5))
        open.tap()
        searchButton.tap()
        XCTAssertTrue(app.textFields["searchField"].waitForExistence(timeout: 5))
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        capture("duo-search-empty")
        app.buttons["关闭搜索"].tap()
        XCTAssertTrue(account.waitForExistence(timeout: 5))
        account.tap()
        XCTAssertTrue(app.textFields["loginEmail"].waitForExistence(timeout: 5))
        app.buttons["关闭"].tap()
        XCTAssertTrue(close.waitForExistence(timeout: 5))
        compose.tap()
        XCTAssertTrue(app.textViews["manuscriptText"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["保存"].exists)
        XCTAssertFalse(app.buttons["取消"].exists)
        XCTAssertFalse(app.staticTexts["文稿"].exists)
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Drafx\na")
        editor.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3))
        editor.typeText("t\nWritten on Duo.")
        XCTAssertEqual(editor.value as? String, "Draft\nWritten on Duo.")
        let done = app.buttons["finishEditing"]
        XCTAssertEqual(done.frame.midX, toggleFrame.midX, accuracy: 2)
        XCTAssertEqual(done.frame.midY, open.frame.midY + 60, accuracy: 2)
        capture("duo-edit-keyboard")
        done.tap()
        XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
        let reader = app.textViews["manuscriptReader"]
        XCTAssertEqual(reader.value as? String, "Draft\nWritten on Duo.")
        XCTAssertFalse(app.buttons["编辑文稿"].exists)
        XCTAssertTrue(app.buttons["更多操作"].isHittable)
        XCTAssertTrue(app.buttons["分享文稿"].isHittable)
        capture("duo-reading")
        reader.coordinate(withNormalizedOffset: CGVector(dx: 0.40, dy: 0.70)).tap()
        XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
        editor.typeText(" More.")
        done.tap()
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        XCTAssertEqual(reader.value as? String, "Draft\nWritten on Duo. More.")
        // On the 466 × 678 cover display the first body line is centered at y=97.
        app.windows.firstMatch.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 24, dy: 97)).tap()
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
        editor.typeText("Still ")
        XCTAssertEqual(editor.value as? String, "Draft\nStill Written on Duo. More.")
    }

    @MainActor func testRotationFinishesManuscriptEditing() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        defer { XCUIDevice.shared.orientation = .portrait }
        app.launch()
        app.buttons["newRoot"].tap()
        let keyboard = app.keyboards.firstMatch
        let editor = app.textViews["manuscriptText"]
        let reader = app.textViews["manuscriptReader"]
        let done = app.buttons["finishEditing"]
        var title = ""
        for orientation in [UIDeviceOrientation.landscapeLeft, .landscapeRight, .portrait] {
            XCTAssertTrue(editor.waitForExistence(timeout: 5))
            editor.typeText("a")
            title = try XCTUnwrap(editor.value as? String).trimmingCharacters(in: .newlines)
            XCTAssertTrue(done.exists)
            XCUIDevice.shared.orientation = orientation
            let rotated = NSPredicate { _, _ in
                let frame = app.windows.firstMatch.frame
                return (frame.width > frame.height) == orientation.isLandscape
            }
            let result = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: rotated, object: nil)], timeout: 6)
            if result != .completed && app.windows.firstMatch.frame.size == CGSize(width: 466, height: 678) {
                throw XCTSkip("模拟设备旋转了未启用的内屏，折叠外屏仍为竖屏")
            }
            XCTAssertEqual(result, .completed)
            XCTAssertTrue(reader.waitForExistence(timeout: 5))
            XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
            XCTAssertFalse(done.exists)
            XCTAssertEqual(reader.value as? String, title + "\n")
            if orientation.isLandscape {
                reader.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 4, dy: 10)).tap()
            }
        }
        app.terminate()
        app.launch()
        XCTAssertEqual(reader.value as? String, title + "\n")
    }

    @MainActor func testDragDownToDismissManuscriptKeyboard() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.tap()
        let keyboard = app.keyboards.firstMatch
        let key = keyboard.keys.matching(NSPredicate(format: "label ==[c] %@", "a")).firstMatch
        XCTAssertTrue(key.waitForExistence(timeout: 5))
        key.tap()
        let draft = try XCTUnwrap(editor.value as? String)
        XCTAssertEqual(draft.lowercased(), "a")

        // Cross the keyboard edge from inside the editor, even on a one-line draft.
        let start = editor.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.60))
        start.press(forDuration: 0.08,
            thenDragTo: keyboard.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.92)))
        XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
        let done = app.buttons["finishEditing"]
        XCTAssertTrue(done.waitForNonExistence(timeout: 5))
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        XCTAssertEqual(reader.value as? String, draft + "\n")
        app.terminate()
        app.launch()
        XCTAssertEqual(reader.value as? String, draft + "\n")
        reader.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 100, dy: 8)).tap()
        XCTAssertTrue(key.waitForExistence(timeout: 5))
        key.tap()
        XCTAssertTrue(done.waitForExistence(timeout: 5))
        done.tap()
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        XCTAssertEqual((reader.value as? String)?.lowercased(), "aa\n")
    }

    @MainActor func testFoldedEditingOverflow() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        guard app.windows.firstMatch.frame.size == CGSize(width: 466, height: 678) else {
            throw XCTSkip("需要折叠的 Duo 外屏")
        }
        guard app.buttons["打开目录"].frame.minY > 222 else {
            throw XCTSkip("需要播放音乐，使外屏状态区展开")
        }
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        editor.tap()
        // Tapping the software keyboard keeps it on screen. typeText can switch to a hardware keyboard.
        let key = app.keyboards.keys.matching(NSPredicate(format: "label ==[c] %@", "a")).firstMatch
        XCTAssertTrue(key.isHittable)
        key.tap()
        let draft = try XCTUnwrap(editor.value as? String)
        XCTAssertEqual(draft.lowercased(), "a")
        let more = app.buttons["BottomOverflowBarButtonItem"]
        XCTAssertTrue(more.waitForExistence(timeout: 5))
        more.tap()
        let done = app.buttons["完成编辑"]
        XCTAssertTrue(done.waitForExistence(timeout: 3))
        let undo = app.buttons["撤销"]
        XCTAssertTrue(undo.isEnabled)
        capture("duo-edit-overflow")
        undo.tap()
        XCTAssertEqual(editor.value as? String, "")
        key.tap()
        more.tap()
        done.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        let reader = app.textViews["manuscriptReader"]
        XCTAssertEqual(reader.value as? String, draft + "\n")
        app.terminate()
        app.launch()
        XCTAssertEqual(reader.value as? String, draft + "\n")
    }

    @MainActor func testFoldedManuscriptScrollsBehindRightRail() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        let window = app.windows.firstMatch.frame
        let directory = app.buttons["打开目录"]
        guard window.width == 466, directory.frame.midX > window.midX else {
            throw XCTSkip("需要操作栏在右侧的 Duo 折叠竖屏")
        }
        app.buttons["newRoot"].tap()
        let native = app.textViews["manuscriptText"]
        XCTAssertEqual(native.frame.maxX, window.maxX, accuracy: 2)
        native.typeText("文稿")
        app.buttons["format-table"].tap()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 8))
        XCTAssertEqual(web.frame.maxX, window.maxX, accuracy: 2)
        app.buttons["finishEditing"].tap()
        XCTAssertGreaterThan(web.frame.maxX, directory.frame.maxX)
        XCTAssertTrue(directory.isHittable)
    }

    @MainActor func testTextKitListTapAfterWord() throws {
        try checkListTapAfterWord(legacy: false)
    }

    @MainActor func testReaderListTapAfterWord() throws {
        try checkListTapAfterWord(legacy: true)
    }

    @MainActor private func checkListTapAfterWord(legacy: Bool) throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"] + (legacy ? ["-NomiLegacyReader"] : [])
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let native = app.textViews["manuscriptText"]
        native.typeText("Untitled note\n123\n456\n1. ABC\n3332\nThree\n\n3322")
        let reader = app.textViews["manuscriptReader"]
        let web = app.webViews.firstMatch
        func reopen() {
            app.buttons["finishEditing"].tap()
            app.terminate()
            app.launch()
            XCTAssertTrue((legacy ? web.staticTexts["3322"].firstMatch : reader).waitForExistence(timeout: 8))
        }
        reopen()
        let screen = app.windows.firstMatch
        let image = screen.screenshot().image
        let request = VNRecognizeTextRequest()
        try VNImageRequestHandler(cgImage: XCTUnwrap(image.cgImage)).perform([request])
        func point(_ word: String, _ after: Bool) throws -> XCUICoordinate {
            let box = try XCTUnwrap(request.results?.first {
                $0.topCandidates(1).first?.string.contains(word) == true
            }?.boundingBox)
            return screen.coordinate(withNormalizedOffset: CGVector(dx: after ? box.maxX + 0.08 : box.minX,
                                                                      dy: 1 - box.midY))
        }
        let start = try point("ABC", false)
        let end = try point("ABC", true)
        let third = try point("Three", true)
        start.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        end.tap()
        app.typeText("Z")
        third.tap()
        app.typeText("X")
        end.tap()
        app.typeText("Y")
        reopen()
        if legacy {
            for word in ["ABCZY", "ThreeX"] {
                XCTAssertTrue(web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", word)).firstMatch.exists, word)
            }
        } else {
            XCTAssertEqual(reader.value as? String,"Untitled note\n123\n456\n1. ABCZY\n2. 3332\n3. ThreeX\n\n3322")
        }
    }

    @MainActor func testTextKitListToolbarAndReopen() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Shopping\n1. Beans\nMilk\n\n")
        app.buttons["moreFormats"].tap()
        let bullets = app.buttons["Bulleted list"]
        XCTAssertTrue(bullets.wait(for: \.isHittable, toEqual: true, timeout: 5))
        bullets.tap()
        XCTAssertTrue(editor.exists)
        XCTAssertFalse(app.webViews.firstMatch.exists)
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText("Tea\nWater\n" + XCUIKeyboardKey.delete.rawValue + "Done")
        let value = try XCTUnwrap(editor.value as? String)
        XCTAssertTrue(value.contains("1. Beans\n2. Milk"), value)
        XCTAssertTrue(value.contains("- Tea\n- Water\n\nDone"), value)
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        XCTAssertEqual(reader.value as? String, value)
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }

    @MainActor func testTextKitSpacebarAcrossList() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Shopping\n1. Beans\nMilk\n\nCoffee")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        // Target the last visible line. The text view also includes bottom
        // clearance, which changes with the simulator's keyboard and safe area.
        let window = app.windows.firstMatch
        let request = VNRecognizeTextRequest()
        try VNImageRequestHandler(cgImage: XCTUnwrap(window.screenshot().image.cgImage)).perform([request])
        let coffee = try XCTUnwrap(request.results?.first {
            $0.topCandidates(1).first?.string.contains("Coffee") == true
        }?.boundingBox)
        window.coordinate(withNormalizedOffset: CGVector(dx: coffee.midX, dy: 1 - coffee.midY)).tap()
        let space = app.keyboards.firstMatch.keys["space"]
        XCTAssertTrue(space.waitForExistence(timeout: 5))
        guard app.windows.firstMatch.frame.contains(CGPoint(x: space.frame.midX, y: space.frame.midY)) else {
            throw XCTSkip("The simulator reports an offscreen software keyboard")
        }
        var saved = try XCTUnwrap(editor.value as? String)
        for (delta, row) in [(-135.0, 0), (28, 1), (26, 2), (27, 4), (-135, 0), (28, 1)] {
            let start = space.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.85, thenDragTo: start.withOffset(CGVector(dx: -30, dy: delta)),
                        withVelocity: .slow, thenHoldForDuration: 0.3)
            app.typeText("x")
            let value = try XCTUnwrap(editor.value as? String)
            let before = saved.components(separatedBy: "\n")
            let after = value.components(separatedBy: "\n")
            XCTAssertEqual(after.count, before.count)
            XCTAssertEqual(after.indices.filter { $0 >= before.count || before[$0] != after[$0] }, [row], value)
            XCTAssertEqual(value.replacingOccurrences(of: "x", with: ""), "Shopping\n1. Beans\n2. Milk\n\nCoffee")
            saved = value
        }
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        XCTAssertEqual(reader.value as? String, saved)
    }

    @MainActor func testTextKitReopenedListBackspace() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Shopping\n1. Beans\nMilk\nBread\n\nCoffee")
        let reader = app.textViews["manuscriptReader"]
        func reopen(_ expected: String) {
            app.buttons["finishEditing"].tap()
            app.terminate()
            app.launch()
            XCTAssertTrue(reader.waitForExistence(timeout: 8))
            XCTAssertEqual(reader.value as? String, expected)
        }
        func tap(_ word: String, atStart: Bool) throws {
            let image = reader.screenshot().image
            let upright = UIGraphicsImageRenderer(size: image.size).image { _ in image.draw(at: .zero) }
            let request = VNRecognizeTextRequest()
            try VNImageRequestHandler(cgImage: XCTUnwrap(upright.cgImage)).perform([request])
            let box = try XCTUnwrap(request.results?.first {
                $0.topCandidates(1).first?.string.contains(word) == true
            }?.boundingBox)
            reader.coordinate(withNormalizedOffset: CGVector(dx: atStart ? box.minX : box.maxX + 0.02,
                                                              dy: 1 - box.midY)).tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        }
        let backspace = XCUIKeyboardKey.delete.rawValue
        reopen("Shopping\n1. Beans\n2. Milk\n3. Bread\n\nCoffee")
        try tap("Milk", atStart: false)
        app.typeText(String(repeating: backspace, count: 5) + "Tea")
        reopen("Shopping\n1. Beans\n\nTea\n\n3. Bread\n\nCoffee")
        try tap("Bread", atStart: true)
        app.typeText(backspace)
        reopen("Shopping\n1. Beans\n\nTea\nBread\nCoffee")
    }

    // The compatibility reader still edits lists in mixed-content documents.
    @MainActor func testListTypingAndToolbarKeepKeyboard() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchArguments.append("-NomiLegacyReader")
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Shopping\n1. " + XCUIKeyboardKey.delete.rawValue)
        func checkText(_ expected: String) {
            let typed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", expected), object: editor)
            XCTAssertEqual(XCTWaiter.wait(for: [typed], timeout: 5), .completed, expected)
        }
        checkText("Shopping\n")
        editor.typeText("1. Beans\nMilk")
        checkText("Shopping\n1. Beans\n2. Milk")
        app.typeText("\n\n")
        checkText("Shopping\n1. Beans\n2. Milk\n")
        // QuickType can move the accessory bar after Return even when
        // the text view already reports the new value.
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        app.buttons["moreFormats"].tap()
        let bullets = app.buttons["项目列表"]
        XCTAssertTrue(bullets.wait(for: \.isHittable, toEqual: true, timeout: 5))
        bullets.tap()
        let web = app.webViews.firstMatch
        let field = web.textViews["正文"].firstMatch
        func item(_ text: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        }
        XCTAssertTrue(field.waitForExistence(timeout: 8))
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        app.typeText("Tea\nWater")
        // VoiceOver may include the rendered list marker in a nested text view.
        let typed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value CONTAINS %@", "Water"), object: field)
        XCTAssertEqual(XCTWaiter.wait(for: [typed], timeout: 3), .completed)
        let itemText = try XCTUnwrap(field.value as? String).trimmingCharacters(in: .newlines)
        XCTAssertTrue(["Water", "• Water"].contains(itemText), itemText)
        XCTAssertTrue(item("Tea").exists)
        app.typeText("\n" + XCUIKeyboardKey.delete.rawValue)
        XCTAssertTrue(field.waitForExistence(timeout: 3))
        app.typeText("Done shopping")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(item("Water").waitForExistence(timeout: 8))
        XCTAssertTrue(item("Milk").exists)
        XCTAssertTrue(item("Done shopping").exists)
        // The list item's StaticText includes its number. The enclosing
        // accessibility element starts at the first letter of the item.
        let milk = item("Milk")
        let indented = milk.frame.minX
        let bodyX = web.staticTexts["Done shopping"].firstMatch.frame.minX
        milk.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.5)).tap()
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        app.typeText(XCUIKeyboardKey.delete.rawValue)
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        app.typeText("Cold ")
        app.buttons["finishEditing"].tap()
        let paragraph = web.staticTexts["Cold Milk"].firstMatch
        XCTAssertTrue(paragraph.waitForExistence(timeout: 5))
        XCTAssertEqual(paragraph.frame.minX, bodyX, accuracy: 1)
        XCTAssertLessThan(paragraph.frame.minX, indented)
        XCTAssertTrue(item("Beans").exists)
        XCTAssertTrue(item("Tea").exists)
    }

    @MainActor func testSpacebarMovesBetweenListAndProse() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchArguments.append("-NomiLegacyReader")
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        XCTAssertTrue(editor.waitForExistence(timeout: 8))
        editor.typeText("Shopping\n1. Beans\nMilk\n\nCoffee")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let web = app.webViews.firstMatch
        let coffee = web.staticTexts["Coffee"].firstMatch
        XCTAssertTrue(coffee.waitForExistence(timeout: 8))
        coffee.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)).tap()
        let keyboard = app.keyboards.firstMatch
        let space = keyboard.keys["space"]
        XCTAssertTrue(space.waitForExistence(timeout: 5))
        guard app.windows.firstMatch.frame.contains(CGPoint(x: space.frame.midX, y: space.frame.midY)) else {
            throw XCTSkip("The simulator reports an offscreen software keyboard")
        }
        // Cross the title twice without dismissing the keyboard.
        for (delta, expected) in [(-135.0, "xShopping"), (28, "xBeans"), (26, "xMilk"), (27, "xCoffee"),
                                  (-135, "xxShopping"), (28, "xxBeans")] {
            let start = space.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.85, thenDragTo: start.withOffset(CGVector(dx: -55, dy: delta)),
                        withVelocity: .slow, thenHoldForDuration: 0.3)
            app.typeText("x")
            let value = try XCTUnwrap(web.textViews.firstMatch.value as? String)
            XCTAssertTrue(value.contains(expected), value)
        }
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(web.staticTexts["xCoffee"].firstMatch.waitForExistence(timeout: 8))
        for word in ["xxShopping", "xxBeans", "xMilk"] {
            XCTAssertTrue(web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", word)).firstMatch.exists)
        }
    }

    @MainActor func testMiddleListItemExitsToEditableParagraph() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchArguments.append("-NomiLegacyReader")
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Shopping\n1. Beans\nX\nMilk\n\nCoffee")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let web = app.webViews.firstMatch
        func item(_ text: String) -> XCUIElement {
            web.descendants(matching: .other).matching(NSPredicate(format: "label == %@", text)).firstMatch
        }
        let middle = item("X")
        XCTAssertTrue(middle.waitForExistence(timeout: 8))
        let bodyX = web.staticTexts["Coffee"].firstMatch.frame.minX
        middle.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
        let field = web.textViews["正文"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        app.typeText(XCUIKeyboardKey.delete.rawValue + XCUIKeyboardKey.delete.rawValue)
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(field.frame.minX, bodyX, accuracy: 1)
        app.typeText("Tea")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let tea = web.staticTexts["Tea"].firstMatch
        XCTAssertTrue(tea.waitForExistence(timeout: 8))
        XCTAssertEqual(tea.frame.minX, bodyX, accuracy: 1)
        XCTAssertGreaterThan(item("Beans").frame.minX, bodyX)
        XCTAssertGreaterThan(item("Milk").frame.minX, bodyX)
    }

    @MainActor func testListBackspaceKeepsFollowingProseOnNextLine() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchArguments.append("-NomiLegacyReader")
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Shopping\n1. Beans\nMilk\n\nCoffee")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let web = app.webViews.firstMatch
        let milk = web.descendants(matching: .other).matching(NSPredicate(format: "label == %@", "Milk")).firstMatch
        XCTAssertTrue(milk.waitForExistence(timeout: 8))
        let coffee = web.staticTexts["Coffee"].firstMatch
        XCTAssertTrue(coffee.waitForExistence(timeout: 5))
        let bodyX = coffee.frame.minX
        milk.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.5)).tap()
        let field = web.textViews["正文"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText(XCUIKeyboardKey.delete.rawValue)
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(field.frame.minX, bodyX, accuracy: 1)
        app.buttons["finishEditing"].tap()
        for reopen in [false, true] {
            if reopen {
                app.terminate()
                app.launch()
            }
            let paragraph = web.staticTexts["Milk"].firstMatch
            XCTAssertTrue(paragraph.waitForExistence(timeout: 8))
            XCTAssertEqual(paragraph.frame.minX, bodyX, accuracy: 1)
            XCTAssertEqual(coffee.frame.minY - paragraph.frame.minY, 44, accuracy: 1)
        }
    }

    @MainActor func testTableShortcutFocusesFirstCellAndSaves() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Coffee")
        app.buttons["format-table"].tap()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.descendants(matching: .any)["列操作"].waitForExistence(timeout: 10))
        app.typeText("Dose")
        // WebKit can publish its first accessibility value before the last
        // queued keystroke. Wait for the complete value, then check the save.
        let typed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "Dose"),
                                              object: web.textViews["正文"])
        XCTAssertEqual(XCTWaiter.wait(for: [typed], timeout: 4), .completed)
        web.descendants(matching: .any)["列操作"].tap()
        capture("duo-table-actions")
        app.menuItems["右侧插入列"].tap()
        let nextCell = web.textViews["正文"]
        XCTAssertTrue(nextCell.waitForExistence(timeout: 5))
        app.typeText("Water")
        XCTAssertEqual(nextCell.value as? String, "Water")
        let copyTable = app.descendants(matching: .any).matching(identifier: "拷贝表格").firstMatch
        XCTAssertTrue(copyTable.waitForExistence(timeout: 5))
        copyTable.tap()
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(web.staticTexts["Dose"].waitForExistence(timeout: 8))
        XCTAssertTrue(web.staticTexts["Water"].exists)
        XCTAssertLessThan(web.staticTexts["Dose"].frame.midX, web.staticTexts["Water"].frame.midX)
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.75)).tap()
        app.buttons["moreFormats"].tap()
        app.buttons["format-numbers"].tap()
        app.typeText("Weigh beans")
        app.buttons["finishEditing"].tap()
        let listItem = web.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "Weigh beans")).firstMatch
        XCTAssertTrue(listItem.waitForExistence(timeout: 5))
    }

    @MainActor func testTableHeaderMenuKeepsCellAndSettings() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Coffee\n| Item | Cost |\n| --- | --- |\n| Tea | One |\n| Coffee | Two |")
        app.buttons["finishEditing"].tap()
        let web = app.webViews.firstMatch
        let menu = app.buttons["format-table"]
        let row = app.descendants(matching: .any).matching(identifier: "表头行").firstMatch
        let column = app.descendants(matching: .any).matching(identifier: "表头列").firstMatch
        func openMenu() {
            let cell = web.staticTexts["Tea"]
            XCTAssertTrue(cell.waitForExistence(timeout: 8))
            cell.tap()
            XCTAssertTrue(menu.waitForExistence(timeout: 5))
            menu.tap()
            XCTAssertTrue(column.waitForExistence(timeout: 5))
        }
        openMenu()
        XCTAssertTrue(row.isSelected)
        XCTAssertFalse(column.isSelected)
        capture("table-header-default")
        column.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 3))
        XCTAssertTrue(row.isSelected && column.isSelected)
        capture("table-header-both")
        row.tap()
        capture("table-header-column")
        app.descendants(matching: .any).matching(identifier: "拷贝表格").firstMatch.tap()
        XCTAssertEqual(web.textViews["正文"].value as? String, "Tea")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        openMenu()
        capture("table-header-reopen")
        XCTAssertTrue(column.isSelected)
        XCTAssertFalse(row.isSelected)
    }

    @MainActor func testLongPressTableGripsReordersRenderedCells() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Table drag\n| Item | Cost |\n| --- | --- |\n| Tea | One |\n| Coffee | Two |")
        app.buttons["finishEditing"].tap()
        let web = app.webViews.firstMatch
        func label(_ text: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", text)).firstMatch
        }
        func drag(_ axis: String, from cell: String, toward target: String) {
            XCTAssertTrue(label(cell).waitForExistence(timeout: 8), app.debugDescription)
            label(cell).tap()
            let grip = label(axis + " actions")
            XCTAssertTrue(grip.waitForExistence(timeout: 5))
            let start = grip.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            let end = label(target).frame
            let offset = CGVector(dx: end.midX - grip.frame.midX, dy: end.midY - grip.frame.midY)
            start.press(forDuration: 0.8, thenDragTo: start.withOffset(offset), withVelocity: .slow,
                        thenHoldForDuration: 0.5)
            app.buttons["finishEditing"].tap()
        }
        drag("Row", from: "Coffee", toward: "Tea")
        drag("Column", from: "Cost", toward: "Item")
        app.terminate()
        app.launch()
        XCTAssertTrue(label("Two").waitForExistence(timeout: 8))
        XCTAssertLessThan(label("Two").frame.midX, label("Coffee").frame.midX)
        XCTAssertLessThan(label("Coffee").frame.midY, label("Tea").frame.midY)
        XCTAssertLessThan(label("Cost").frame.midX, label("Item").frame.midX)
    }

    @MainActor func testBackspaceThroughSavedManuscriptLines() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Backspace\n- Header\n\nOriginal\n")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.staticTexts["Original"].waitForExistence(timeout: 8))
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.75)).tap()
        app.typeText("Z")
        app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3))
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(web.staticTexts["Origina"].waitForExistence(timeout: 8))
    }

    @MainActor func testRichBodyToolbarAndPreview() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.tap()
        func waitForText(_ text: String) {
            let typed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", text), object: editor)
            XCTAssertEqual(XCTWaiter.wait(for: [typed], timeout: 5), .completed)
            XCTAssertEqual(editor.value as? String, text)
        }
        let initial = "Field guide\nOne task"
        editor.typeText(initial)
        waitForText(initial)
        app.buttons["format-task"].tap()
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        waitForText("Field guide\n- [ ] One task")
        editor.typeText(" ")
        app.buttons["paragraphStyles"].tap()
        let panel = app.descendants(matching: .any)["manuscriptFormatPanel"]
        XCTAssertTrue(panel.waitForExistence(timeout: 5))
        XCTAssertTrue(panel.staticTexts["格式"].exists)
        for level in 1...6 {
            XCTAssertEqual(panel.buttons["format-heading\(level)"].label, "标题 \(level)")
        }
        let window = app.windows.firstMatch.frame
        let docked = NSPredicate { _, _ in
            let frame = panel.frame
            return abs(frame.minX - window.minX - 8) <= 1 &&
                abs(window.maxX - frame.maxX - 8) <= 1 &&
                abs(window.maxY - frame.maxY - 8) <= 1
        }
        expectation(for: docked, evaluatedWith: panel)
        waitForExpectations(timeout: 5)
        capture("duo-format-palette")
        app.buttons["format-bold"].tap()
        XCTAssertTrue(app.buttons["closeFormatPanel"].exists)
        app.buttons["closeFormatPanel"].tap()
        editor.typeText("today")
        waitForText("Field guide\n- [ ] One task **today**")
        capture("duo-body-formatting")
        app.buttons["finishEditing"].tap()
        let task = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "待办事项")).firstMatch
        XCTAssertTrue(task.waitForExistence(timeout: 8))
        app.terminate()
        app.launch()
        XCTAssertTrue(task.waitForExistence(timeout: 8))
        task.tap()
        capture("duo-body-preview")
        app.webViews.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.65)).tap()
        XCTAssertTrue(app.buttons["finishEditing"].waitForExistence(timeout: 5))
        XCTAssertTrue(task.exists)
        app.typeText("!")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let savedText = app.webViews.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "!")).firstMatch
        XCTAssertTrue(savedText.waitForExistence(timeout: 8))
        XCTAssertTrue(task.exists)
    }

    @MainActor func testTapRenderedFormulaAndReopen() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Observe\nBefore formula\n\n$x+1$\n\nAfter formula")
        app.buttons["finishEditing"].tap()
        let web = app.webViews.firstMatch
        let formula = web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "编辑公式 ")).firstMatch
        func tapFormula() {
            XCTAssertTrue(formula.waitForExistence(timeout: 20))
            formula.tap()
        }
        let anchor = web.staticTexts["Before formula"]
        XCTAssertTrue(anchor.waitForExistence(timeout: 15))
        let readingY = anchor.frame.midY
        tapFormula()
        let source = app.descendants(matching: .any).matching(identifier: "equationSource").firstMatch
        XCTAssertTrue(source.waitForExistence(timeout: 5))
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        XCTAssertTrue(formula.exists)
        let preview = app.descendants(matching: .any).matching(identifier: "equationPreview").firstMatch
        XCTAssertTrue(preview.waitForExistence(timeout: 5))
        XCTAssertEqual(anchor.frame.midY, readingY, accuracy: 1)
        XCTAssertLessThanOrEqual(preview.frame.maxY, source.frame.minY + 1)
        XCTAssertLessThanOrEqual(source.frame.maxY, keyboard.frame.minY + 2)
        capture("duo-equation-keyboard")
        app.typeText("y")
        app.buttons["finishEditing"].tap()
        XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
        XCTAssertEqual(anchor.frame.midY, readingY, accuracy: 1)
        app.terminate()
        app.launch()
        tapFormula()
        XCTAssertTrue(source.waitForExistence(timeout: 5))
        XCTAssertTrue((source.value as? String)?.contains("y") == true)
        app.buttons["finishEditing"].tap()
    }

    @MainActor private func visibleRows(in app: XCUIApplication, above limit: CGFloat? = nil) throws -> [(String, CGPoint)] {
        let shot = app.windows.firstMatch.screenshot()
        let image = shot.image
        let request = VNRecognizeTextRequest()
        request.minimumTextHeight = 0.008
        // Use the same unobstructed crop on both sides of dismissal. Vision
        // changes its text boxes when the keyboard/toolbar enters the image.
        var pixels = try XCTUnwrap(image.cgImage)
        if let limit {
            let crop = CGRect(x: 0, y: 0, width: CGFloat(pixels.width), height: floor(limit * image.scale))
            pixels = try XCTUnwrap(pixels.cropping(to: crop))
        }
        let height = CGFloat(pixels.height) / image.scale
        try VNImageRequestHandler(cgImage: pixels).perform([request])
        return (request.results ?? []).compactMap { row in
            guard let text = row.topCandidates(1).first?.string,
                  text.hasPrefix("River ") else { return nil }
            return (text, CGPoint(x: row.boundingBox.midX * image.size.width,
                                  y: (1 - row.boundingBox.midY) * height))
        }
    }

    private func verticalShift(from before: [(String, CGPoint)], to after: [(String, CGPoint)],
                               excluding label: String? = nil) throws -> CGFloat {
        let shifts = before.compactMap { old in
            after.first(where: { $0.0 == old.0 && old.0 != label }).map { $0.1.y - old.1.y }
        }.sorted()
        return try XCTUnwrap(shifts.dropFirst(shifts.count / 2).first, "Before \(before), after \(after)")
    }

    @MainActor func testKeyboardPreservesScrolledParagraphPosition() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        for (rich, parent) in [(false, false), (true, false), (true, true)] {
            app.buttons["newRoot"].tap()
            let body = (1...48).map { "River walk \($0)" }.joined(separator: "\n\n")
            let name = parent ? "Parent walks" : (rich ? "Rich walks" : "Plain walks")
            let title = name + (rich ? "\n- First\n\n" : "\n")
            app.textViews["manuscriptText"].typeText(title + body)
            app.buttons["finishEditing"].tap()
            if parent {
                let row = app.buttons.matching(identifier: "noteRow").matching(NSPredicate(format: "label == %@", name)).firstMatch
                if !row.isHittable { app.buttons["打开目录"].tap() }
                row.press(forDuration: 0.8)
                app.buttons["New subnote"].tap()
                app.textViews["manuscriptText"].typeText("Child")
                app.buttons["finishEditing"].tap()
                if !row.isHittable { app.buttons["打开目录"].tap() }
                row.tap()
            }
            app.terminate()
            app.launch()
            let surface = rich ? app.webViews.firstMatch : app.textViews["manuscriptReader"]
            XCTAssertTrue(surface.waitForExistence(timeout: 8))
            if rich { XCTAssertTrue(surface.staticTexts["River walk 1"].waitForExistence(timeout: 12)) }
            // The embedded web view is as tall as the whole document. Place
            // the swipe on the visible window so it reaches the outer scroll view.
            let window = app.windows.firstMatch
            let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.23, dy: 0.77))
            let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.23, dy: 0.45))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.15)
            let firstVisible = try XCTUnwrap(try visibleRows(in: app).compactMap { Int($0.0.split(separator: " ").last ?? "") }.min())
            XCTAssertGreaterThan(firstVisible, 1, "Scroll past the first paragraph before focusing")
            for (fraction, select) in [(0.28, false), (0.30, true), (0.79, false)] {
                let height = app.windows.firstMatch.frame.height
                let rows = try visibleRows(in: app)
                let (label, before) = try XCTUnwrap(rows.min {
                    abs($0.1.y - fraction * height) < abs($1.1.y - fraction * height)
                })
                let point = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: before.x, dy: before.y))
                if select { point.press(forDuration: 0.85) } else { point.tap() }
                XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
                let dock = app.descendants(matching: .any)["manuscriptToolPages"].firstMatch
                XCTAssertTrue(dock.waitForExistence(timeout: 5))
                XCTAssertLessThan(app.keyboards.firstMatch.frame.minY, height - 80, "Enable the onscreen keyboard for this test")
                let afterRows = try visibleRows(in: app)
                // The caret and selection handles can obscure a letter in the tapped row.
                let delta = try verticalShift(from: rows, to: afterRows, excluding: label)
                let afterY = before.y + delta
                let top = dock.frame.minY
                print("Focus geometry rich=\(rich) selection=\(select) row=\(label) before=\(before.y) after=\(afterY) toolbar=\(top)")
                if before.y < top {
                    XCTAssertEqual(afterY, before.y, accuracy: 2, label)
                } else {
                    let following = try XCTUnwrap(rows.filter { $0.1.y > before.y + 10 }.min { $0.1.y < $1.1.y })
                    let nextY = try XCTUnwrap(afterRows.first { $0.0 == following.0 }?.1.y, label)
                    XCTAssertLessThanOrEqual(nextY + 8, top, label)
                    XCTAssertGreaterThan(nextY, top - 28, label)
                    XCTAssertEqual(nextY - afterY, following.1.y - before.y, accuracy: 2, label)
                }
                var beforeHide = afterRows
                if fraction > 0.7 {
                    // Start away from the newly revealed caret. Dragging the caret
                    // handle moves the insertion point instead of scrolling the page.
                    let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.56, dy: 0.39))
                    let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.56, dy: 0.19))
                    start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
                    beforeHide = try visibleRows(in: app)
                    let moved = beforeHide.contains { row in
                        afterRows.contains { $0.0 == row.0 && abs($0.1.y - row.1.y) > 20 }
                    }
                    XCTAssertTrue(moved, "Manual scroll with keyboard open: \(afterRows) → \(beforeHide)")
                }
                app.buttons["finishEditing"].tap()
                XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
                let closed = try visibleRows(in: app)
                XCTAssertEqual(try verticalShift(from: beforeHide, to: closed), 0, accuracy: 2, label)
            }
        }
    }

    @MainActor func testKeyboardPreservesFormattedRows() throws {
        let samples = [
            ("Code sample", "```js\nalpha\nCode sample\nomega\n```"),
            ("Numbered item", "1. One\n2. Numbered item"),
            ("Bullet item", "- First\n- Bullet item"),
            ("Open task", "- [ ] Open task"),
            ("Done task", "- [x] Done task"),
            ("Nested item", "1. Parent\n   - Nested item"),
            ("Quoted text", "> Quoted text"),
            ("Section heading", "## Section heading"),
            ("Bold text", "**Bold text**"),
            ("Italic text", "*Italic text*"),
            ("Underlined text", "<u>Underlined text</u>"),
            ("Deleted text", "~~Deleted text~~"),
            ("Inline code", "`Inline code`"),
            ("Table cell", "| Name | Value |\n| --- | --- |\n| Table cell | Five |")
        ]
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let source = samples.enumerated().map { index, sample in
            let rows = (1...5).map { "River walk \(index * 5 + $0)" }
            return (rows + [sample.1]).joined(separator: "\n\n")
        }.joined(separator: "\n\n")
        app.textViews["manuscriptText"].typeText("Formats\n" + String(repeating: "Introduction.\n\n", count: 10)
            + source + String(repeating: "\n\nConclusion.", count: 18))
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let web = app.webViews.firstMatch
        let window = app.windows.firstMatch
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(web.staticTexts["River walk 1"].waitForExistence(timeout: 12))
        let height = window.frame.height
        func drag(_ start: CGFloat, _ end: CGFloat, tracking row: XCUIElement) {
            let from = window.coordinate(withNormalizedOffset: CGVector(dx: 0.26, dy: start))
            let to = window.coordinate(withNormalizedOffset: CGVector(dx: 0.26, dy: end))
            from.press(forDuration: 0.05, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.2)
            // WebKit can still be decelerating when XCTest reports the app idle.
            // Take the baseline only after two consecutive stationary samples.
            var previous = row.frame.midY
            var stable = 0
            for _ in 0..<16 {
                Thread.sleep(forTimeInterval: 0.1)
                let y = row.frame.midY
                stable = y == previous ? stable + 1 : 0
                if stable == 2 { return }
                previous = y
            }
            XCTFail("Scroll did not settle before measuring the keyboard transition")
        }
        for (index, sample) in samples.enumerated() {
            let (label, _) = sample
            let target = web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
            // Strike the middle line of the code block. AX exposes it as a single string.
            let anchor = web.staticTexts["River walk \(index * 5 + 2)"]
            for _ in 0..<5 {
                let distance = target.frame.midY / height - 0.71
                if abs(distance) < 0.055 { break }
                if distance > 0 {
                    drag(0.8, 0.8 - min(distance, 0.55), tracking: target)
                } else {
                    drag(0.25, 0.25 - max(distance, -0.50), tracking: target)
                }
            }
            let before = target.frame
            // WebKit reports different absolute accessibility frames when it
            // creates an editing element. Measure the rendered text on screen.
            let reading = try visibleRows(in: app)
            let relativeY = before.midY - anchor.frame.midY
            XCTAssertLessThan(before.midY, height * 0.8, label)
            window.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: before.midX, dy: before.midY)).tap()
            XCTAssertTrue(keyboard.waitForExistence(timeout: 5), label)
            XCTAssertLessThan(keyboard.frame.minY, before.midY, "The keyboard must cover \(label)")
            let field = web.textViews["Body"]
            XCTAssertTrue(field.waitForExistence(timeout: 5), label)
            XCTAssertEqual(field.value as? String, label)
            let opened = try visibleRows(in: app)
            let openShift = try verticalShift(from: reading, to: opened)
            let top = app.descendants(matching: .any)["manuscriptToolPages"].firstMatch.frame.minY
            let focusedY = before.midY + openShift
            XCTAssertLessThan(focusedY, top - 25, label)
            XCTAssertGreaterThan(focusedY, top - 90, label)
            if index > 0, index + 1 < samples.count {
                let next = try XCTUnwrap(opened.first { $0.0 == "River walk \(index * 5 + 6)" }, label)
                XCTAssertLessThanOrEqual(next.1.y + 8, top, label)
                XCTAssertGreaterThan(next.1.y, top - 28, label)
            }
            XCTAssertEqual(field.frame.midY - anchor.frame.midY, relativeY, accuracy: 2, label)
            drag(0.29, 0.16, tracking: anchor)
            let manual = try visibleRows(in: app, above: top)
            let scrollShift = try verticalShift(from: opened, to: manual)
            XCTAssertLessThan(scrollShift, -20, label)
            app.buttons["finishEditing"].tap()
            XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
            let closeShift = try verticalShift(from: manual, to: visibleRows(in: app, above: top))
            XCTAssertEqual(closeShift, 0, accuracy: 1, label)
            XCTAssertEqual(target.frame.midY - anchor.frame.midY, relativeY, accuracy: 1, label)
            print("Keyboard \(label) open=\(openShift) manual=\(scrollShift) close=\(closeShift)")
        }
    }

    @MainActor func testCodeBlockControlsPersistAcrossLaunches() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Code sample\n```js\nconst number = 42;\n```")
        app.buttons["finishEditing"].tap()
        let web = app.webViews.firstMatch
        func control(_ text: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", text)).firstMatch
        }
        let name = control("Code block name")
        XCTAssertTrue(name.waitForExistence(timeout: 10))
        let language = control("Code language")
        XCTAssertTrue(language.isHittable)
        language.tap()
        let go = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Go")).firstMatch
        XCTAssertTrue(go.waitForExistence(timeout: 5))
        capture("code-language-picker")
        go.tap()
        XCTAssertEqual(language.value as? String, "Go")
        XCTAssertEqual(name.placeholderValue, "Code block")
        name.tap()
        XCTAssertEqual(name.placeholderValue, "Please enter the code block name")
        capture("code-empty-caption-focus")
        name.typeText("Example")
        let options = control("Code block options")
        func menuItem(_ title: String) -> XCUIElement {
            app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", title)).firstMatch
        }
        let wrap = menuItem("Wrap code")
        let numbers = menuItem("Line numbers")
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 3))
        options.tap()
        XCTAssertTrue(numbers.waitForExistence(timeout: 3))
        capture("code-options-keyboard")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.04, dy: 0.12)).tap()
        XCTAssertTrue(numbers.waitForNonExistence(timeout: 3))
        app.buttons["finishEditing"].tap()
        options.tap()
        XCTAssertTrue(wrap.waitForExistence(timeout: 3))
        XCTAssertFalse(control("Wrap code").exists)
        XCTAssertTrue(numbers.isSelected)
        XCTAssertFalse(wrap.isSelected)
        capture("code-options")
        wrap.tap()
        options.tap()
        numbers.tap()
        // The small triangle still has a full-width touch target.
        control("Collapse code").coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.5)).tap()
        XCTAssertTrue(control("Expand code").waitForExistence(timeout: 5))
        control("Copy code").tap()
        XCTAssertTrue(control("Copied").waitForExistence(timeout: 2))
        app.terminate()
        app.launch()
        XCTAssertTrue(control("Expand code").waitForExistence(timeout: 10))
        XCTAssertEqual(name.value as? String, "Example")
        XCTAssertEqual(language.value as? String, "Go")
        options.tap()
        XCTAssertTrue(numbers.waitForExistence(timeout: 3))
        capture("code-options-reopened")
        XCTAssertTrue(wrap.isSelected)
        XCTAssertFalse(numbers.isSelected)
        numbers.tap()
        control("Expand code").tap()
        XCTAssertTrue(web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "number = 42")).firstMatch.waitForExistence(timeout: 5))
    }

    @MainActor func testKeyboardKeepsVisibleCodeLineAtReadingPosition() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Code focus\nBody anchor\n\n```js\nalpha\nbravo\ncharlie\n```\n\n" +
            String(repeating: "Following paragraph.\n\n", count: 14))
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let web = app.webViews.firstMatch
        let anchor = web.staticTexts["Body anchor"]
        XCTAssertTrue(anchor.waitForExistence(timeout: 10))
        let line = web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "bravo")).firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 5))
        let before = line.frame
        let originalY = anchor.frame.midY
        line.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.5)).tap()
        let field = web.textViews["Body"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["format-table"].waitForExistence(timeout: 5))
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5))
        XCTAssertGreaterThan(keyboard.frame.height, 100)
        XCTAssertEqual(field.value as? String, "bravo")
        XCTAssertEqual(field.frame.midY, before.midY, accuracy: 3)
        XCTAssertEqual(anchor.frame.midY, originalY, accuracy: 3)
        app.typeText("Z")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let edited = web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Z")).firstMatch
        XCTAssertTrue(edited.waitForExistence(timeout: 8))
        XCTAssertEqual(edited.label.replacingOccurrences(of: "Z", with: "").trimmingCharacters(in: .newlines), "alpha\nbravo\ncharlie")
    }

    @MainActor func testPinnedKeyboardDismissal() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Field guide\nSaved paragraph")
        let keyboard = app.keyboards.firstMatch
        let pages = app.descendants(matching: .any)["manuscriptToolPages"].firstMatch
        XCTAssertTrue(pages.waitForExistence(timeout: 5))
        let dismiss = app.buttons["dismissManuscriptKeyboard"]
        let finish = app.buttons["finishBlockSelection"]
        // Wait for the launch and new-note transitions to expose the actual bar.
        let menu = app.buttons["paragraphAlignment"]
        let ready = NSPredicate { _, _ in menu.exists && menu.isHittable && menu.frame.width >= 44 }
        expectation(for: ready, evaluatedWith: menu)
        waitForExpectations(timeout: 15)
        // With hardware input, XCTest may still expose an offscreen keyboard.
        let window = app.windows.firstMatch.frame
        let software = keyboard.exists && window.intersection(keyboard.frame).height > 80
        let trailing = software ? dismiss : finish
        XCTAssertTrue(trailing.waitForExistence(timeout: 5))
        let start = trailing.frame
        XCTAssertEqual(start.maxX, pages.frame.maxX, accuracy: 1)
        XCTAssertGreaterThanOrEqual(start.width, 44)
        XCTAssertGreaterThanOrEqual(start.height, 44)
        XCTAssertLessThanOrEqual(start.maxY, (software ? keyboard.frame.minY : window.maxY) + 1)
        XCTAssertTrue(trailing.isHittable)
        capture("dismiss-insert")
        XCTAssertTrue(app.buttons["paragraphAlignment"].isHittable)
        if software {
            dismiss.tap()
            XCTAssertTrue(dismiss.waitForNonExistence(timeout: 5))
        }
        XCTAssertTrue(finish.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["paragraphAlignment"].isHittable)
        finish.tap()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        XCTAssertEqual(reader.value as? String, "Field guide\nSaved paragraph")
    }

    @MainActor func testParagraphAlignmentPersists() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Guide\nFirst\nCenter me")
        let menu = app.buttons["paragraphAlignment"]
        XCTAssertTrue(menu.waitForExistence(timeout: 5))
        menu.tap()
        let center = app.descendants(matching: .any).matching(NSPredicate(format:"label == 'Center'")).firstMatch
        XCTAssertTrue(center.waitForExistence(timeout: 5))
        center.tap()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 8))
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let first = web.staticTexts["First"]
        let aligned = web.staticTexts["Center me"]
        XCTAssertTrue(aligned.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(aligned.frame.minX, first.frame.minX + 20)
        capture("paragraph-centered")
    }

    @MainActor func testTappingBodyAndTableKeepsReadingScale() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Reading scale\nTap this paragraph.\n\n| Cell one | Cell two |\n| --- | --- |\n| First | Second |")
        app.buttons["finishEditing"].tap()
        let web = app.webViews.firstMatch
        let title = web.staticTexts["Reading scale"]
        XCTAssertTrue(title.waitForExistence(timeout: 8))
        let readingWidth = title.frame.width
        XCTAssertGreaterThan(readingWidth, 0)
        for label in ["Tap this paragraph.", "First"] {
            web.staticTexts[label].tap()
            let field = web.textViews["Body"]
            XCTAssertTrue(field.waitForExistence(timeout: 5))
            app.typeText("!")
            XCTAssertTrue((field.value as? String)?.contains("!") == true)
            XCTAssertEqual(title.frame.width, readingWidth, accuracy: 1, "Focus changed page scale for \(label)")
            app.buttons["finishEditing"].tap()
        }
        web.pinch(withScale: 1.6, velocity: 1)
        XCTAssertEqual(title.frame.width, readingWidth, accuracy: 1)
        web.pinch(withScale: 0.6, velocity: -1)
        XCTAssertEqual(title.frame.width, readingWidth, accuracy: 1)
        app.terminate()
        app.launch()
        XCTAssertTrue(web.staticTexts["Reading scale"].waitForExistence(timeout: 8))
        XCTAssertEqual(web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "!")).count, 2)
    }

    @MainActor func testReturnTwiceAndBackspaceBetweenSavedLines() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        func checkBodyRowSpacing(_ expected: [CGFloat]) throws {
            let screenshot = app.screenshot()
            let request = VNRecognizeTextRequest()
            let image = try XCTUnwrap(screenshot.image.cgImage)
            try VNImageRequestHandler(cgImage: image).perform([request])
            // The blinking caret can change recognition of the middle word.
            // Locate the two stable labels, then count ink bands between them
            // in a strip that excludes both the left and right caret positions.
            func box(_ word: String) throws -> CGRect {
                try XCTUnwrap(request.results?.first { $0.topCandidates(1).first?.string == word }, word).boundingBox
            }
            let scale = CGFloat(image.height) / screenshot.image.size.height
            let upper = try box("Upper"), lower = try box("Lower")
            let rect = CGRect(x: upper.minX * CGFloat(image.width) + 5 * scale,
                              y: (1 - upper.midY) * CGFloat(image.height) - 13 * scale,
                              width: 24 * scale,
                              height: (upper.midY - lower.midY) * CGFloat(image.height) + 26 * scale).integral
            let crop = try XCTUnwrap(image.cropping(to: rect))
            let context = try XCTUnwrap(CGContext(data: nil, width: crop.width, height: crop.height,
                bitsPerComponent: 8, bytesPerRow: crop.width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0))
            context.draw(crop, in: CGRect(x: 0, y: 0, width: crop.width, height: crop.height))
            let gray = try XCTUnwrap(context.data).assumingMemoryBound(to: UInt8.self)
            var tops: [CGFloat] = [], previous = -crop.height
            for y in 0..<crop.height {
                guard (0..<crop.width).contains(where: { abs(Int(gray[y * crop.width + $0]) - Int(gray[0])) > 120 }) else { continue }
                if CGFloat(y - previous) > 6 * scale { tops.append(CGFloat(y) / scale) }
                previous = y
            }
            XCTAssertEqual(tops.count, expected.count + 1, "Ink bands at \(tops)")
            for ((a, b), pitch) in zip(zip(tops, tops.dropFirst()), expected) {
                XCTAssertEqual(b - a, pitch, accuracy: 2)
            }
        }
        for rich in [false, true] {
            app.buttons["newRoot"].tap()
            let source = rich ? "Rich document\n- [ ] Task\n\nUpper\nLower" : "Plain document\nUpper\nLower"
            app.textViews["manuscriptText"].typeText(source)
            app.buttons["finishEditing"].tap()
            if !rich {
                let parent = app.buttons.matching(identifier: "noteRow").matching(
                    NSPredicate(format: "label == %@", "Plain document")).firstMatch
                if !parent.isHittable { app.buttons["打开目录"].tap() }
                parent.press(forDuration: 0.8)
                app.buttons["新建子文稿"].tap()
                app.textViews["manuscriptText"].typeText("Child")
                app.buttons["finishEditing"].tap()
                if !parent.isHittable { app.buttons["打开目录"].tap() }
                parent.tap()
                if app.buttons["收起目录"].isHittable { app.buttons["收起目录"].tap() }
                XCTAssertFalse(app.buttons["childDocument"].exists)
            }
            let surface = rich ? app.webViews.firstMatch : app.textViews["manuscriptReader"]
            XCTAssertTrue(surface.waitForExistence(timeout: 8))
            if rich {
                let line = surface.staticTexts["Upper"]
                XCTAssertTrue(line.waitForExistence(timeout: 10))
                line.coordinate(withNormalizedOffset: CGVector(dx: 0.99, dy: 0.5)).tap()
            } else {
                let recognize = VNRecognizeTextRequest()
                try VNImageRequestHandler(cgImage: XCTUnwrap(app.screenshot().image.cgImage)).perform([recognize])
                let upper = try XCTUnwrap(recognize.results?.first { $0.topCandidates(1).first?.string == "Upper" })
                app.coordinate(withNormalizedOffset: CGVector(dx: upper.boundingBox.maxX + 0.003,
                                                             dy: 1 - upper.boundingBox.midY)).tap()
            }
            app.typeText("\n")
            try checkBodyRowSpacing([88])
            app.typeText("\n")
            try checkBodyRowSpacing([132])
            app.typeText(XCUIKeyboardKey.delete.rawValue + "Mark")
            try checkBodyRowSpacing([44, 44])
            app.buttons["finishEditing"].tap()
            app.terminate()
            app.launch()
            XCTAssertTrue(surface.waitForExistence(timeout: 8))
            if rich {
                for line in ["Upper", "Mark", "Lower"] {
                    XCTAssertTrue(surface.staticTexts[line].waitForExistence(timeout: 8), "Missing saved line \(line)")
                }
            } else {
                XCTAssertEqual(surface.value as? String, "Plain document\nUpper\nMark\nLower")
            }
            try checkBodyRowSpacing([44, 44])
        }
    }

    @MainActor func testTypingAfterTappingParagraphGapKeepsTheTextOnAnExistingLine() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["emptyManuscript"].tap()
        // A blank between prose paragraphs is editable. Use actual heading spacing.
        let source = "Field notes\nUpper\n# Lower\nBottom"
        app.textViews["manuscriptText"].typeText(source)
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        for (fraction, letter) in [(0.34, "Q"), (0.66, "Z")] {
            let recognize = VNRecognizeTextRequest()
            try VNImageRequestHandler(cgImage: XCTUnwrap(app.screenshot().image.cgImage)).perform([recognize])
            func box(_ word: String) throws -> CGRect {
                try XCTUnwrap(recognize.results?.first { $0.topCandidates(1).first?.string.lowercased().contains(word) == true }).boundingBox
            }
            let upper = try box("upper"), lower = try box("lower")
            let y = upper.midY + (lower.midY - upper.midY) * fraction
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.44, dy: 1 - y)).tap()
            XCTAssertTrue(app.buttons["attachmentMenu"].waitForExistence(timeout: 10))
            app.typeText(letter)
        }
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        XCTAssertEqual(reader.value as? String, "Field notes\nUpperQ\n# LowerZ\nBottom")
    }

    @MainActor func testBackspaceBoldBodyIntoTitleAndSplitAgain() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Format reset\n**Bold line**\n\nPlain after Enter")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        let ocr = VNRecognizeTextRequest()
        try VNImageRequestHandler(cgImage: XCTUnwrap(app.screenshot().image.cgImage)).perform([ocr])
        let line = try XCTUnwrap(ocr.results?.first { $0.topCandidates(1).first?.string.lowercased().contains("bold line") == true })
        app.coordinate(withNormalizedOffset: CGVector(dx: line.boundingBox.minX, dy: 1 - line.boundingBox.midY)).tap()
        app.typeText(XCUIKeyboardKey.delete.rawValue)
        XCTAssertEqual(editor.value as? String, "Format resetBold line\nPlain after Enter")
        app.typeText("\n")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        let saved = try XCTUnwrap(reader.value as? String)
        XCTAssertTrue(["Format reset\nBold line\nPlain after Enter",
                       "Format reset\nBold line\n\nPlain after Enter"].contains(saved), saved)
    }

    @MainActor func testBackspaceAtFirstItalicGlyphPreservesStyleAfterReopen() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("Editing check\nPrior\n\n*Italic words*\n\nAfter")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        let ocr = VNRecognizeTextRequest()
        try VNImageRequestHandler(cgImage: XCTUnwrap(app.screenshot().image.cgImage)).perform([ocr])
        let line = try XCTUnwrap(ocr.results?.first { $0.topCandidates(1).first?.string.lowercased().contains("words") == true })
        app.coordinate(withNormalizedOffset: CGVector(dx: line.boundingBox.minX, dy: 1 - line.boundingBox.midY)).tap()
        app.typeText(XCUIKeyboardKey.delete.rawValue)
        app.typeText("Z")
        app.buttons["finishEditing"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(reader.waitForExistence(timeout: 8))
        let saved = try XCTUnwrap(reader.value as? String)
        XCTAssertEqual(saved.replacingOccurrences(of: "Z", with: ""), "Editing check\nPrior*Italic words*\n\nAfter")
        XCTAssertTrue(saved.contains("PriorZ*Italic") || saved.contains("Prior*ZItalic"), saved)
    }

    @MainActor func testTypographyOnFocus() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        editor.typeText("On typography\n## A heading\nPlain, **bold** and *italic*.\nSecond paragraph.\nTap below to continue.")
        app.buttons["finishEditing"].tap()
        let reader = app.textViews["manuscriptReader"]
        XCTAssertTrue(reader.waitForExistence(timeout: 5))
        // Crop upstream of the insertion point, excluding the system rail and keyboard.
        func glyphs(_ field: XCUIElement) throws -> Data {
            let screenshot = field.screenshot().image
            let bounds = CGRect(x: 0, y: 0, width: min(270, field.frame.width), height: 94)
            let format = UIGraphicsImageRendererFormat()
            format.scale = screenshot.scale
            let crop = UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in
                screenshot.draw(at: .zero)
            }
            return try XCTUnwrap(crop.pngData())
        }
        let before = try glyphs(reader)
        let origin = reader.frame.origin
        capture("duo-type-reading")
        reader.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.65)).tap()
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        XCTAssertEqual(editor.frame.origin, origin)
        let after = try glyphs(editor)
        capture("duo-type-focused")
        XCTAssertTrue(before == after, "标题、正文与 Markdown 排版应逐像素相同")
        app.buttons["finishEditing"].tap()
        if app.buttons["打开目录"].isHittable { app.buttons["打开目录"].tap() }
        capture("duo-sidebar-type")
    }

    @MainActor private func capture(_ name: String) {
        for (index, screen) in XCUIScreen.screens.enumerated() {
            let image = XCTAttachment(screenshot: screen.screenshot())
            image.name = "\(name)-display-\(index)"
            image.lifetime = .keepAlways
            add(image)
        }
    }

    @MainActor func testAppLanguageFallback() {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        for (preferences, signIn, language) in [
            ("(zh-Hans)", "登录", "简体中文"),
            ("(zh-Hant-TW,en)", "登录", "简体中文"),
            ("(ja,zh-Hans)", "Sign in", "English"),
            ("(en,zh-Hans)", "Sign in", "English")
        ] {
            app.launchArguments = ["-AppleLanguages", preferences]
            app.launch()
            if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
            app.buttons["sidebarAccount"].tap()
            XCTAssertEqual(app.buttons["passwordSignIn"].label, signIn, preferences)
            let general = app.buttons["generalSettings"]
            app.scrollViews.containing(.button, identifier: "generalSettings").firstMatch.swipeUp()
            XCTAssertTrue(general.isHittable)
            general.tap()
            XCTAssertTrue(app.buttons["appLanguage"].label.contains(language), preferences)
            app.terminate()
        }
    }

    @MainActor func testGeneralSettings() throws {
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launchArguments = ["-AppleLanguages", "(en)"]
        func openGeneral() {
            if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
            app.buttons["sidebarAccount"].tap()
            app.buttons["generalSettings"].tap()
        }
        app.launch()
        openGeneral()
        let picker = app.buttons["appearancePicker"]
        picker.tap()
        app.buttons["Dark"].tap()
        XCTAssertTrue(picker.label.contains("Dark") || (picker.value as? String) == "Dark")
        capture("duo-general-dark")
        app.terminate()
        app.launch()
        openGeneral()
        XCTAssertTrue(picker.label.contains("Dark") || (picker.value as? String) == "Dark")
        picker.tap()
        app.buttons["Light"].tap()
        capture("duo-general-light")
        picker.tap()
        app.buttons["System"].tap()
        app.buttons["appLanguage"].tap()
        XCTAssertTrue(XCUIApplication(bundleIdentifier: "com.apple.Preferences")
            .wait(for: .runningForeground, timeout: 8))
    }

    @MainActor func testDeleteDisposableAppleAccount() throws {
        let env = ProcessInfo.processInfo.environment
        guard let site = env["NOMI_SYNC_TEST_URL"], URL(string: site)?.host == "127.0.0.1",
              let email = env["NOMI_DISPOSABLE_APPLE_EMAIL"],
              let password = env["NOMI_SYNC_TEST_PASSWORD"] else { throw XCTSkip("需要可注销的本地 Apple 测试账号") }
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_TEST_SITE"] = site
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
        app.buttons["sidebarAccount"].tap()
        app.textFields["loginEmail"].tap()
        app.textFields["loginEmail"].typeText(email)
        app.secureTextFields["loginPassword"].tap()
        app.secureTextFields["loginPassword"].typeText(password + "\n")
        XCTAssertTrue(app.textFields["loginEmail"].waitForNonExistence(timeout: 15))
        app.buttons["sidebarAccount"].tap()
        app.buttons["dataControls"].tap()
        app.buttons["deleteAccount"].tap()
        app.alerts.buttons["永久注销"].tap()
        let confirmation = app.alerts["账号已注销"]
        XCTAssertTrue(confirmation.waitForExistence(timeout: 8))
        XCTAssertTrue(confirmation.buttons["查看 Apple 指引"].exists)
        confirmation.buttons["完成"].tap()
        XCTAssertTrue(confirmation.waitForNonExistence(timeout: 5))
        app.terminate()
        app.launch()
        if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
        app.buttons["sidebarAccount"].tap()
        XCTAssertTrue(app.textFields["loginEmail"].waitForExistence(timeout: 5))
    }

    @MainActor func testNativeAccount() throws {
        let env = ProcessInfo.processInfo.environment
        guard let url = env["NOMI_SYNC_TEST_URL"], URL(string: url)?.host == "127.0.0.1",
              let password = env["NOMI_SYNC_TEST_PASSWORD"] else { throw XCTSkip("需要隔离的同步服务") }
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(zh-Hans)"]
        app.launchEnvironment["NOMI_TEST_SITE"] = url
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].tap()
        app.textViews["manuscriptText"].typeText("Guest draft\nLocal body")
        app.buttons["finishEditing"].tap()
        func row(_ title: String) -> XCUIElement {
            app.buttons.matching(identifier: "noteRow").matching(NSPredicate(format: "label == %@", title)).firstMatch
        }
        func account() {
            if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
            app.buttons["sidebarAccount"].tap()
        }
        if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
        capture("duo-account-entry")
        account()
        XCTAssertTrue(app.textFields["loginEmail"].waitForExistence(timeout: 5))
        capture("duo-sign-in")
        XCTAssertTrue(app.buttons["googleSignIn"].exists)
        XCTAssertFalse(app.textFields["serverField"].exists)
        app.textFields["loginEmail"].tap()
        app.textFields["loginEmail"].typeText("test@example.invalid")
        let secret = app.secureTextFields["loginPassword"]
        secret.tap()
        secret.typeText(password + "\n")
        XCTAssertTrue(app.textFields["loginEmail"].waitForNonExistence(timeout: 15))
        XCTAssertTrue(app.buttons["sidebarAccount"].waitForExistence(timeout: 15))
        XCTAssertTrue(row("Guest draft").waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["云端文稿"].exists)
        XCTAssertFalse(app.staticTexts["本机文稿"].exists)
        row("Guest draft").press(forDuration: 0.8)
        app.buttons["新建子文稿"].tap()
        app.textViews["manuscriptText"].tap()
        app.textViews["manuscriptText"].typeText("Child of guest draft\nChild body")
        app.buttons["finishEditing"].tap()
        if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
        XCTAssertEqual(row("Child of guest draft").value as? String, "第2层")
        account()
        XCTAssertTrue(app.staticTexts["test@example.invalid"].waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["立即同步"].exists)
        XCTAssertFalse(app.descendants(matching: .any)["当前资料库"].exists)
        XCTAssertFalse(app.buttons["deleteAccount"].exists)
        func checkSettings(logoutLabel: String, linkedLabel: String) {
            let controls = app.buttons["dataControls"].frame
            let logout = app.buttons[logoutLabel]
            XCTAssertTrue(logout.isHittable)
            let spacing = logout.frame.minY - controls.maxY
            XCTAssertGreaterThanOrEqual(spacing, 0)
            XCTAssertLessThan(spacing, controls.height)
            for label in ["Apple", "Google", linkedLabel] {
                XCTAssertFalse(app.staticTexts[label].exists)
            }
        }
        checkSettings(logoutLabel: "退出登录", linkedLabel: "已关联")
        app.buttons["dataControls"].tap()
        XCTAssertGreaterThan(app.buttons["deleteAccount"].frame.midY, app.frame.midY)
        capture("duo-data-controls")
        app.buttons["deleteAccount"].tap()
        XCTAssertTrue(app.alerts["永久注销 Nomi 账号？"].exists)
        app.alerts.buttons["取消"].tap()
        app.buttons["BackButton"].tap()
        capture("duo-personal-settings")
        app.buttons["versionInfo"].tap()
        let version = app.buttons.matching(NSPredicate(format: "label MATCHES %@", #"Nomi v[0-9.]+ \([0-9]+\)"#)).firstMatch
        XCTAssertTrue(version.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["隐私政策"].exists)
        XCTAssertTrue(app.buttons["联系支持"].exists)
        capture("duo-version-info")
        version.tap()
        app.terminate()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launch()
        account()
        XCTAssertTrue(app.staticTexts["test@example.invalid"].waitForExistence(timeout: 8))
        checkSettings(logoutLabel: "Log out", linkedLabel: "Linked")
        app.buttons["Log out"].tap()
        XCTAssertTrue(app.buttons["sidebarAccount"].waitForExistence(timeout: 8))
        XCTAssertTrue(row("Guest draft").exists)
        XCTAssertTrue(row("Child of guest draft").exists)
        account()
        XCTAssertTrue(app.textFields["loginEmail"].waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        account()
        XCTAssertTrue(app.textFields["loginEmail"].waitForExistence(timeout: 5))
    }
}

final class GoogleConsentTests: XCTestCase {
    // Explicit live smoke against the official Nomi service and Google's account selector.
    @MainActor func testAuthorizationPage() throws {
        guard ProcessInfo.processInfo.environment["NOMI_CHECK_GOOGLE_CONSENT"] == "1" else { throw XCTSkip("需要在线 Google OAuth 验收") }
        let app = XCUIApplication()
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        if !app.buttons["sidebarAccount"].isHittable { app.buttons["打开目录"].tap() }
        app.buttons["sidebarAccount"].tap()
        XCTAssertTrue(app.buttons["googleSignIn"].waitForExistence(timeout: 10))
        app.buttons["googleSignIn"].tap()
        let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let consent = spring.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["Continue", "继续"])).firstMatch
        if consent.waitForExistence(timeout: 10) { consent.tap() }
        let prompt = app.webViews.descendants(matching: .any).matching(NSPredicate(
            format: "label MATCHES[c] %@", ".*(Email or phone|Choose an account|电子邮件地址或电话号码|选择帐号|選擇帳戶|Use your Google Account).*")).firstMatch
        XCTAssertTrue(prompt.waitForExistence(timeout: 35))
    }
}

extension ManuscriptTests {
    @MainActor func testReaderListDoubleTap() throws {
        try checkListDoubleTap(legacy: true)
    }

    @MainActor func testNativeListDoubleTap() throws {
        try checkListDoubleTap(legacy: false)
    }

    @MainActor private func checkListDoubleTap(legacy: Bool) throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"] + (legacy ? ["-NomiLegacyReader"] : [])
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        let editor = app.textViews["manuscriptText"]
        let head = "Word test\n- 这是用于检查自动折行和相邻条目的测试样稿。最后一句是思考"
        editor.typeText(head + "\nDecision Model 示例\nNext")
        let web = app.webViews.firstMatch
        let reader = app.textViews["manuscriptReader"]
        func reopen() {
            app.buttons["finishEditing"].tap()
            app.terminate()
            app.launch()
            XCTAssertTrue((legacy ? web.staticTexts["Next"].firstMatch : reader).waitForExistence(timeout: 8))
        }
        reopen()
        let screen = app.windows.firstMatch
        let request = VNRecognizeTextRequest()
        try VNImageRequestHandler(cgImage: XCTUnwrap(screen.screenshot().image.cgImage)).perform([request])
        let line = try XCTUnwrap(request.results?.compactMap { $0.topCandidates(1).first }.first { $0.string.contains("Decision") })
        let box = try XCTUnwrap(try line.boundingBox(for: XCTUnwrap(line.string.range(of: "Decision")))).boundingBox
        let word = screen.coordinate(withNormalizedOffset: CGVector(dx: box.midX, dy: 1 - box.midY))
        word.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        word.doubleTap()
        let snap = XCTAttachment(screenshot: screen.screenshot())
        snap.name = "selection"
        snap.lifetime = .keepAlways
        add(snap)
        app.typeText("Result")
        reopen()
        if legacy {
            for text in ["最后一句是思考", "Result Model"] {
                XCTAssertTrue(web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.exists, text)
            }
        } else {
            XCTAssertEqual(reader.value as? String, head + "\n- Result Model 示例\n- Next")
        }
    }
}

extension ManuscriptTests {
    @MainActor func testReaderBoldPreviousItem() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-NomiLegacyReader"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        app.launch()
        app.buttons["newRoot"].tap()
        app.textViews["manuscriptText"].typeText("Format\n- Overview 示例\nTraining 内容和其他文字\nModels 测试")
        let web = app.webViews.firstMatch
        func reopen() {
            app.buttons["finishEditing"].tap()
            app.terminate()
            app.launch()
            XCTAssertTrue(web.staticTexts["Overview"].firstMatch.waitForExistence(timeout: 8))
        }
        reopen()
        let screen = app.windows.firstMatch
        let request = VNRecognizeTextRequest()
        try VNImageRequestHandler(cgImage: XCTUnwrap(screen.screenshot().image.cgImage)).perform([request])
        func point(_ word: String) throws -> XCUICoordinate {
            let line = try XCTUnwrap(request.results?.compactMap { $0.topCandidates(1).first }.first { $0.string.contains(word) })
            let box = try XCTUnwrap(try line.boundingBox(for: XCTUnwrap(line.string.range(of: word)))).boundingBox
            return screen.coordinate(withNormalizedOffset: CGVector(dx: box.midX, dy: 1 - box.midY))
        }
        let models = try point("Models")
        let training = try point("Training")
        models.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        let bold = app.buttons["format-bold"]
        for word in [models, training] {
            word.doubleTap()
            XCTAssertTrue(bold.wait(for: \.isHittable, toEqual: true, timeout: 4))
            bold.tap()
            XCTAssertTrue(bold.wait(for: \.isSelected, toEqual: true, timeout: 4))
            let snap = XCTAttachment(screenshot: screen.screenshot())
            snap.name = "Bold"
            snap.lifetime = .keepAlways
            add(snap)
        }
        reopen()
        XCTAssertFalse(web.staticTexts.matching(NSPredicate(format: "label CONTAINS '****'")).firstMatch.exists)
        for word in ["Training", "Models"] {
            XCTAssertTrue(web.staticTexts[word].firstMatch.exists, word)
        }
    }
}

extension ManuscriptTests {
    @MainActor func testHeadingFoldTap() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)"]
        app.launchEnvironment["NOMI_UI_LIBRARY"] = UUID().uuidString
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        for rich in [false, true] {
            app.buttons["newRoot"].tap()
            let editor = app.textViews["manuscriptText"]
            editor.typeText("Coffee\n# Brewing\nWater\n# Notes\nResult" + (rich ? "\n> End" : ""))
            app.buttons["finishEditing"].tap()
            app.terminate()
            app.launch()
            let screen = app.windows.firstMatch
            let reader = rich ? app.webViews.firstMatch : app.textViews["manuscriptReader"]
            XCTAssertTrue(reader.waitForExistence(timeout: 8))
            func words() throws -> [VNRecognizedTextObservation] {
                let request = VNRecognizeTextRequest()
                try VNImageRequestHandler(cgImage: XCTUnwrap(screen.screenshot().image.cgImage)).perform([request])
                return request.results ?? []
            }
            if rich {
                XCTAssertTrue(reader.staticTexts["Water"].firstMatch.waitForExistence(timeout: 6))
            }
            let line = try XCTUnwrap(try words().first { $0.topCandidates(1).first?.string.contains("Brewing") == true })
            let box = line.boundingBox
            screen.coordinate(withNormalizedOffset: CGVector(dx: box.midX, dy: 1 - box.midY)).tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
            let name = rich ? "reader" : "native"
            capture(name + "-heading-open")
            let arrow = screen.coordinate(withNormalizedOffset: CGVector(dx: box.minX, dy: 1 - box.midY))
                .withOffset(CGVector(dx: -13, dy: 0))
            arrow.tap()
            capture(name + "-heading-closed")
            let folded = try words().compactMap { $0.topCandidates(1).first?.string }.joined()
            XCTAssertFalse(folded.contains("Water"), name)
            XCTAssertTrue(folded.contains("Notes"), name)
            XCTAssertTrue(app.keyboards.firstMatch.exists)
            arrow.tap()
            XCTAssertTrue(try words().contains { $0.topCandidates(1).first?.string.contains("Water") == true }, name)
            app.buttons["finishEditing"].tap()
        }
    }
}
