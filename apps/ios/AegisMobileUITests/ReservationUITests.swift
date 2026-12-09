import XCTest

/// Reservation sheet and « Mon activité » of the real app (#37, #38). API
/// answers come from the Debug `AEGIS_UI_SCENARIO` hook and its FICTIONAL
/// fixtures, never from a backend. Screenshots are attached as fixture renders.
final class ReservationUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() async throws {
        await MainActor.run { XCUIDevice.shared.appearance = .light }
    }

    struct Language {
        let code: String
        let locale: String
        let texts: [String: String]

        subscript(_ key: String) -> String { texts[key]! }

        static let french = Language(code: "fr", locale: "fr_CA", texts: [
            "activity": "Mon activité", "reservedForYou": "Réservé pour vous",
            "hoursUnavailable": "Heures d’ouverture indisponibles.", "confirmed": "Réservation confirmée jusqu’à",
            "cancelled": "Réservation annulée.", "loanUnknown": "Le prêt en cours n’a pas pu être vérifié.",
            "noReservation": "Vous n’avez pas de réservation active.",
            "notPresent": "Réservation impossible : présence non confirmée par le casier.",
            "unreachable": "Connexion au service impossible.", "closed": "Le casier est fermé. Réouverture à",
            "notCancellable": "Cette réservation ne peut plus être annulée.", "overdue": "En retard de", "due": "dû le",
            "refresh": "Actualiser l’activité", "readAt": "État lu à", "keep": "Garder la réservation",
        ])
        static let english = Language(code: "en", locale: "en_CA", texts: [
            "activity": "My activity", "reservedForYou": "Reserved for you",
            "hoursUnavailable": "Opening hours unavailable.", "confirmed": "Reservation confirmed until",
            "cancelled": "Reservation cancelled.", "loanUnknown": "Your current loan couldn’t be checked.",
            "noReservation": "You have no active reservation.",
            "notPresent": "Can’t reserve: presence not confirmed by the locker.",
            "unreachable": "Can’t connect to the service.", "closed": "The locker is closed. Reopens at",
            "notCancellable": "This reservation can no longer be cancelled.", "overdue": "Overdue by", "due": "due",
            "refresh": "Refresh activity", "readAt": "Status read at", "keep": "Keep reservation",
        ])
    }

    // MARK: Reserve, follow, cancel

    /// The whole path on fixtures: the hours route is missing as on `dev`,
    /// `GET /me/loan` answers 404 RESOURCE_NOT_FOUND, a read failure and not
    /// « no loan ». Its notice stays below the confirmation and the
    /// reservation, or below the empty state once cancelled (#38).
    @MainActor
    func testReserveThenCancelInBothLanguagesAndAppearances() throws {
        for (language, appearance) in [(Language.french, XCUIDevice.Appearance.light), (.english, .dark)] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"
            let app = launch(language, scenario: "reservation")
            openReservation(app)

            XCTAssertTrue(element(app, "reservation.until").waitForExistence(timeout: 15))
            XCTAssertTrue(element(app, "reservation.hours").label.hasPrefix(language["hoursUnavailable"]))
            XCTAssertTrue(element(app, "reservation.noDoor").exists)
            try audit(app)
            attach(app, "\(language.code)-reservation-sheet-\(theme)")

            app.buttons["reservation.confirm"].tap()
            let reservation = element(app, "activity.reservation")
            XCTAssertTrue(reservation.waitForExistence(timeout: 15))
            XCTAssertTrue(app.aegisTab(language["activity"]).isSelected)
            XCTAssertTrue(element(app, "activity.feedback").label.contains(language["confirmed"]))
            XCTAssertTrue(app.staticTexts[language["reservedForYou"]].exists)
            XCTAssertTrue(element(app, "activity.reservation.until").exists)
            assertTopToBottom(app, [element(app, "activity.feedback"), reservation, loanNotice(app, language)])
            try audit(app)
            attach(app, "\(language.code)-activity-reserved-\(theme)")

            app.buttons["activity.cancel"].tap()
            let confirm = app.buttons["activity.cancel.confirm"].firstMatch
            XCTAssertTrue(confirm.waitForExistence(timeout: 5))
            confirm.tap()
            XCTAssertTrue(reservation.waitForNonExistence(timeout: 15))
            XCTAssertTrue(element(app, "activity.feedback").label.contains(language["cancelled"]))
            // The loan stays unknown: only the reservation is known to be absent.
            XCTAssertEqual(element(app, "activity.empty").label, language["noReservation"])
            assertTopToBottom(app, [element(app, "activity.feedback"), element(app, "activity.empty"),
                                    loanNotice(app, language)])
            try audit(app)
            attach(app, "\(language.code)-activity-cancelled-\(theme)")
            app.terminate()
        }
    }

    // MARK: History (#233)

    /// « Historique », reached from Mon activité: both lists, a loan record
    /// and its read-only detail, in French light and English dark, then the
    /// list at the largest text size. No record offers an action.
    @MainActor
    func testHistoryFromMyActivity() throws {
        let words = [
            "fr": ["loans": "Prêts", "pickedUp": "Retirée", "cancelled": "Annulée", "returned": "Rendu",
                   "readOnly": "Consultation seulement.", "reference": "Référence du prêt"],
            "en": ["loans": "Loans", "pickedUp": "Picked up", "cancelled": "Cancelled", "returned": "Returned",
                   "readOnly": "View only.", "reference": "Loan reference"],
        ]
        for (language, appearance) in [(Language.french, XCUIDevice.Appearance.light), (.english, .dark)] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"
            let text = words[language.code]!
            let app = launch(language, scenario: "history", tab: "activity")
            openHistory(app)

            let fulfilled = element(app, "history.row.MM-001")
            XCTAssertTrue(fulfilled.waitForExistence(timeout: 15))
            XCTAssertTrue(fulfilled.label.hasPrefix(text["pickedUp"]!), fulfilled.label)
            XCTAssertTrue(element(app, "history.row.MM-002").label.hasPrefix(text["cancelled"]!))
            XCTAssertTrue(element(app, "history.row.PA-004").exists)
            try audit(app)
            attach(app, "\(language.code)-history-reservations-\(theme)")

            app.segmentedControls.buttons[text["loans"]!].tap()
            let returned = element(app, "history.row.TI-002")
            XCTAssertTrue(returned.waitForExistence(timeout: 15))
            XCTAssertTrue(returned.label.hasPrefix(text["returned"]!), returned.label)
            XCTAssertFalse(element(app, "history.row.PA-004").exists)
            try audit(app)
            attach(app, "\(language.code)-history-loans-\(theme)")

            returned.tap()
            let readOnly = element(app, "history.record.readOnly")
            XCTAssertTrue(readOnly.waitForExistence(timeout: 10))
            XCTAssertTrue(readOnly.label.hasPrefix(text["readOnly"]!))
            // The id a manager looks up under §17, as the service wrote it.
            let reference = element(app, "history.record.reference")
            XCTAssertTrue(reference.exists)
            XCTAssertTrue(reference.label.hasPrefix(text["reference"]!), reference.label)
            XCTAssertTrue(reference.label.contains("9b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d02"), reference.label)
            // A finished loan is never `overdue` (doc 03), even when returned late.
            XCTAssertFalse(element(app, "history.record.overdue").exists)
            for action in ["activity.return", "activity.cancel", "activity.checkout", "activity.resume"] {
                XCTAssertFalse(element(app, action).exists, "\(action) offered on a history record")
            }
            try audit(app)
            attach(app, "\(language.code)-history-loan-record-\(theme)")
            app.terminate()
        }

        XCUIDevice.shared.appearance = .light
        let app = launch(.french, scenario: "history", tab: "activity",
                         arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        openHistory(app)
        XCTAssertTrue(element(app, "history.row.MM-001").waitForExistence(timeout: 15))
        try audit(app, atLargestSize: true)
        attach(app, "fr-history-reservations-ax5-light")
        app.terminate()
    }

    /// An empty history, then a first read offline whose Try again recovers.
    @MainActor
    func testHistoryEmptyAndOffline() throws {
        let empty = launch(.french, scenario: "history-empty", tab: "activity")
        openHistory(empty)
        XCTAssertTrue(element(empty, "history.empty").waitForExistence(timeout: 15))
        try audit(empty)
        attach(empty, "fr-history-empty-light")
        empty.terminate()

        let offline = launch(.english, scenario: "history-offline", tab: "activity")
        openHistory(offline)
        let notice = element(offline, "history.notice")
        XCTAssertTrue(notice.waitForExistence(timeout: 15))
        // The shared failure notice of the catalogue, not the reservation sheet's wording.
        XCTAssertTrue(notice.label.hasPrefix("Can't reach the service. Check your network."), notice.label)
        XCTAssertFalse(element(offline, "history.empty").exists, "An unread history is not an empty one")
        try audit(offline)
        attach(offline, "en-history-offline-light")
        element(offline, "history.retry").tap()
        XCTAssertTrue(element(offline, "history.row.MM-001").waitForExistence(timeout: 15))
        XCTAssertTrue(notice.waitForNonExistence(timeout: 5))
        offline.terminate()
    }

    /// The link sits below the activity; at large sizes it is scrolled to.
    @MainActor
    private func openHistory(_ app: XCUIApplication) {
        let link = element(app, "activity.history")
        XCTAssertTrue(link.waitForExistence(timeout: 30))
        var swipes = 0
        while !link.isHittable, swipes < 8 {
            app.swipeUp(velocity: .slow)
            swipes += 1
        }
        link.tap()
    }

    /// A loan read that fails while the reservation is read: the reservation
    /// comes first, the loan section carries the notice, its trace id and
    /// the retry, and the retry recovers without a false « no loan » before.
    @MainActor
    func testALoanReadFailureStaysInTheLoanSection() throws {
        let app = launch(.english, scenario: "activity-loan-unavailable", tab: "activity")
        let reservation = element(app, "activity.reservation")
        XCTAssertTrue(reservation.waitForExistence(timeout: 15))
        let notice = loanNotice(app, .english)
        XCTAssertTrue(notice.waitForExistence(timeout: 15))
        XCTAssertEqual(notice.identifier, "activity.loan.notice")
        XCTAssertTrue(notice.label.contains("5f4bc22e-66a4-48ef-8bf3-6e7184d71c30"))
        XCTAssertFalse(element(app, "activity.empty").exists)
        assertTopToBottom(app, [reservation, notice])
        let retry = app.buttons["activity.loan.retry"]
        assertTopToBottom(app, [notice, retry])
        try audit(app)
        attach(app, "en-activity-loan-unavailable")

        retry.tap()
        XCTAssertTrue(notice.waitForNonExistence(timeout: 15))
        XCTAssertTrue(reservation.exists)
        XCTAssertTrue(app.buttons["activity.cancel"].exists)
        XCTAssertFalse(element(app, "activity.empty").exists)
    }

    /// Production until PHY-02: 422 ASSET_NOT_READY with
    /// UNKNOWN_PHYSICAL_STATE is a refusal, never an outage to retry.
    @MainActor
    func testTheProductionRefusalReadsAsARefusal() throws {
        let app = launch(.english, scenario: "reservation-refused")
        openReservation(app)
        app.buttons["reservation.confirm"].tap()

        let problem = element(app, "reservation.problem")
        XCTAssertTrue(problem.waitForExistence(timeout: 15))
        XCTAssertTrue(problem.label.contains(Language.english["notPresent"]))
        XCTAssertFalse(app.buttons["reservation.retry"].exists)
        XCTAssertFalse(element(app, "activity.reservation").exists)
        try audit(app)
        attach(app, "en-reservation-refused-light")
    }

    /// The first answer is lost: Try again repeats the same intent with the
    /// same key. A new key would be refused 409 by the fixture server.
    @MainActor
    func testALostAnswerIsRetriedAsTheSameIntent() throws {
        let app = launch(.french, scenario: "reservation-offline")
        openReservation(app)
        app.buttons["reservation.confirm"].tap()

        let problem = element(app, "reservation.problem")
        XCTAssertTrue(problem.waitForExistence(timeout: 15))
        XCTAssertTrue(problem.label.contains(Language.french["unreachable"]))
        try audit(app)
        attach(app, "fr-reservation-offline-light")

        app.buttons["reservation.retry"].tap()
        XCTAssertTrue(element(app, "activity.reservation").waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "activity.feedback").label.contains(Language.french["confirmed"]))
    }

    @MainActor
    func testAClosedLockerCannotBeConfirmed() throws {
        let app = launch(.english, scenario: "reservation-closed")
        openReservation(app)

        let hours = element(app, "reservation.hours")
        XCTAssertTrue(hours.waitForExistence(timeout: 15))
        XCTAssertTrue(hours.label.hasPrefix(Language.english["closed"]))
        XCTAssertFalse(element(app, "reservation.until").exists)
        XCTAssertFalse(app.buttons["reservation.confirm"].isEnabled)
        try audit(app)
        attach(app, "en-reservation-closed-light")
    }

    /// Confirm stays reachable above the text at the largest size.
    @MainActor
    func testLargestTextKeepsConfirmReachable() throws {
        let app = launch(.french, scenario: "reservation",
                         arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        openReservation(app)
        let confirm = app.buttons["reservation.confirm"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 15))
        XCTAssertTrue(confirm.isHittable)
        try audit(app, atLargestSize: true)
        attach(app, "fr-reservation-sheet-ax5-light")
    }

    // MARK: Activity states

    @MainActor
    func testMyOwnReservationReplacesReserveOnTheSheet() throws {
        let app = launch(.english, scenario: "activity-reserved")
        let card = element(app, "asset.card.MM-001")
        XCTAssertTrue(card.waitForExistence(timeout: 30))
        card.tap()

        let status = element(app, "asset.status")
        XCTAssertTrue(status.waitForExistence(timeout: 15))
        XCTAssertTrue(element(app, "asset.viewActivity").waitForExistence(timeout: 15))
        XCTAssertTrue(status.label.contains(Language.english["reservedForYou"]))
        XCTAssertFalse(app.buttons["asset.reserve"].exists)
        try audit(app)
        attach(app, "en-sheet-reserved-for-you-light")

        app.buttons["asset.viewActivity"].tap()
        XCTAssertTrue(element(app, "activity.reservation").waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["activity.cancel"].exists)
    }

    /// §14.4: the refused cancel reads the reservation again, which no longer
    /// lists CANCEL.
    @MainActor
    func testARefusedCancelFollowsTheNewRead() throws {
        let app = launch(.french, scenario: "activity-not-cancellable", tab: "activity")
        let cancel = app.buttons["activity.cancel"]
        XCTAssertTrue(cancel.waitForExistence(timeout: 30))
        cancel.tap()
        let confirm = app.buttons["activity.cancel.confirm"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()

        let feedback = element(app, "activity.feedback")
        XCTAssertTrue(feedback.waitForExistence(timeout: 15))
        XCTAssertTrue(feedback.label.contains(Language.french["notCancellable"]))
        XCTAssertTrue(cancel.waitForNonExistence(timeout: 15))
        XCTAssertTrue(element(app, "activity.reservation").exists)
        try audit(app)
        attach(app, "fr-activity-not-cancellable-light")
    }

    /// The server says overdue; the app only shows it. Return equipment
    /// arrives with RET-01 (#50).
    @MainActor
    func testAnOverdueLoanInBothLanguages() throws {
        for (language, appearance) in [(Language.french, XCUIDevice.Appearance.dark), (.english, .light)] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"
            let app = launch(language, scenario: "activity-loan", tab: "activity")
            let due = element(app, "activity.loan.due")
            XCTAssertTrue(due.waitForExistence(timeout: 30))
            XCTAssertTrue(due.label.hasPrefix(language["due"]), due.label)
            // The overdue figure (artboard « 7 j 23 h de retard ») is one element, spoken in words.
            let overdue = element(app, "activity.loan.overdue")
            XCTAssertTrue(overdue.exists)
            XCTAssertTrue(overdue.label.hasPrefix(language["overdue"]), overdue.label)
            XCTAssertFalse(element(app, "activity.reservation").exists)
            // V3 artboard « Mon activité »: below the loan, the reservation
            // section states that there is none.
            XCTAssertEqual(element(app, "activity.empty").label, language["noReservation"])
            assertTopToBottom(app, [element(app, "activity.loan"), element(app, "activity.empty")])
            try audit(app)
            attach(app, "\(language.code)-activity-loan-\(theme)")
            app.terminate()
        }
    }

    /// « Mon activité » at the largest text size (#222): the reservation,
    /// the overdue loan and the empty state, in light and dark. Each state is
    /// audited at the top, then again with its last control scrolled into
    /// view. Each listed control, from the card's main button down to the
    /// last one of the state (« Historique » below the card, or the loan
    /// notice's retry below « Parcourir les équipements »), is scrolled
    /// into view and measured on its own pixels.
    @MainActor
    func testActivityAtTheLargestTextSize() throws {
        let largest = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        // Drawn as a capsule, measured inside their shape, text against
        // fill: outlined, « Parcourir les équipements » (ghost) and the
        // notice's retry (CompactButtonStyle), whose border is measured;
        // filled without a border, the lead cards' white buttons, whose fill
        // is measured against the card instead.
        let bordered: Set = ["activity.browse", "activity.loan.retry"]
        let filled: Set = ["activity.checkout", "activity.return"]
        // Top to bottom; the last one ends each state's content.
        let states = [("activity-reserved", "reserved", ["activity.checkout", "activity.cancel", "activity.history"]),
                      ("activity-loan", "loan", ["activity.return", "activity.history"]),
                      ("reservation", "empty", ["activity.browse", "activity.loan.retry"])]
        for appearance in [XCUIDevice.Appearance.light, .dark] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"
            for (scenario, name, controls) in states {
                let app = launch(.french, scenario: scenario, tab: "activity", arguments: largest)
                XCTAssertTrue(element(app, controls[0]).waitForExistence(timeout: 30), "\(name): \(controls[0]) missing")
                attach(app, "fr-activity-\(name)-ax5-\(theme)")
                try audit(app, atLargestSize: true)

                // Each control is measured on its own pixels, before the
                // audit scrolls the screen: at the end of the content it may
                // sit under the audit's fade allowance, where the audit
                // cannot judge it.
                for control in controls {
                    let target = element(app, control)
                    XCTAssertTrue(target.exists, "\(name): \(control) missing")
                    XCTAssertTrue(scrollIntoView(target, in: app), "\(name): \(control) never became reachable")
                    assertRenderedContrast(of: target, in: app, bordered: bordered.contains(control),
                                           filled: filled.contains(control))
                }
                // Captured before the audit, so a failing audit keeps its screen.
                attach(app, "fr-activity-\(name)-ax5-\(theme)-end")
                try audit(app, atLargestSize: true)
                app.terminate()
            }
        }
    }

    // MARK: Card controls (#231)

    /// The screen states when its state was read, in the locker's time
    /// (artboard « État lu à … »), under the cards; pull to refresh reads it
    /// again, and VoiceOver offers the same refresh as an action of that
    /// line. The cancel confirmation is a native alert naming the asset;
    /// keeping the reservation sends nothing and says nothing.
    @MainActor
    func testTheReadTimeRefreshAndTheCancelAlert() throws {
        for (language, appearance) in [(Language.french, XCUIDevice.Appearance.light), (.english, .dark)] {
            XCUIDevice.shared.appearance = appearance
            let theme = appearance == .dark ? "dark" : "light"
            let app = launch(language, scenario: "activity-reserved", tab: "activity")
            let card = element(app, "activity.reservation")
            XCTAssertTrue(card.waitForExistence(timeout: 30))
            let read = element(app, "activity.readAt")
            XCTAssertTrue(read.waitForExistence(timeout: 10))
            XCTAssertTrue(read.label.hasPrefix(language["readAt"]), read.label)
            XCTAssertGreaterThan(read.frame.minY, card.frame.maxY, "The read time follows the cards")
            XCTAssertEqual(app.descendants(matching: .any).matching(identifier: "activity.readAt").count, 1)
            XCTAssertGreaterThanOrEqual(read.frame.height, 44, "The read time is also a refresh control")

            XCTAssertTrue(app.waitForStillScreen())
            let start = card.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 320)))
            XCTAssertTrue(read.waitForExistence(timeout: 15))
            XCTAssertTrue(card.waitForExistence(timeout: 15))
            XCTAssertTrue(app.waitForStillScreen())
            XCTAssertTrue(read.label.hasPrefix(language["readAt"]), read.label)
            try audit(app)
            attach(app, "\(language.code)-activity-card-controls-\(theme)")

            let name = element(app, "activity.asset.name").label
            app.buttons["activity.cancel"].tap()
            let alert = app.alerts.firstMatch
            XCTAssertTrue(alert.waitForExistence(timeout: 5))
            XCTAssertTrue(alert.label.contains(name), "The alert names \(name): \(alert.label)")
            XCTAssertTrue(alert.buttons["activity.cancel.confirm"].exists)
            attach(app, "\(language.code)-activity-cancel-alert-\(theme)")
            alert.buttons["activity.cancel.keep"].firstMatch.tap()
            XCTAssertTrue(alert.waitForNonExistence(timeout: 5))
            XCTAssertTrue(card.exists)
            XCTAssertTrue(app.buttons["activity.cancel"].exists)
            XCTAssertFalse(element(app, "activity.feedback").exists, "Keeping the reservation announces nothing")
            app.terminate()
        }
    }

    // MARK: Helpers

    /// Swipes up until `target` is hittable and clear of the floating tab
    /// bar's fade, so the audit and the pixels see all of it. At the end of
    /// the content nothing scrolls under the bar and no fade is drawn: there
    /// a control that a swipe no longer moves is reached once it sits wholly
    /// above the bar (iOS 26.5, CI of #222 and #231).
    @MainActor
    private func scrollIntoView(_ target: XCUIElement, in app: XCUIApplication) -> Bool {
        var before = CGRect.null
        for _ in 0..<12 {
            if target.isHittable, visibleArea(app).contains(target.frame) { return app.waitForStillScreen() }
            if target.isHittable, target.frame == before, aboveTabBar(app).contains(target.frame) {
                return app.waitForStillScreen()
            }
            before = target.frame
            app.swipeUp(velocity: .slow)
            _ = app.waitForStillScreen()
        }
        return target.isHittable && visibleArea(app).contains(target.frame) && app.waitForStillScreen()
    }

    /// The window above the floating tab bar itself.
    @MainActor
    private func aboveTabBar(_ app: XCUIApplication) -> CGRect {
        var area = app.windows.firstMatch.frame
        let tabBar = app.aegisTabBar
        if tabBar.exists, tabBar.isHittable { area.size.height = max(0, tabBar.frame.minY - area.minY) }
        return area
    }

    /// The window above the floating tab bar and its scroll-edge fade.
    @MainActor
    private func visibleArea(_ app: XCUIApplication) -> CGRect {
        var visible = app.windows.firstMatch.frame
        let tabBar = app.aegisTabBar
        if tabBar.exists, tabBar.isHittable {
            visible.size.height = max(0, tabBar.frame.minY - fadeHeight - visible.minY)
        }
        return visible
    }

    /// The control's weakest ink against its own fill, read from the screen
    /// (#222): kept as evidence, and failed below 4.5:1. A bordered control
    /// is measured twice (2026-11-27): its text on a crop inside the border,
    /// at 4.5:1, and its border on a strip across its bottom edge, against
    /// the fill inside and the background outside, at 3:1, the WCAG 1.4.11
    /// minimum for a component's boundary (`BoundaryContrast`). A filled
    /// control without a border (V3 lead buttons, #267) is bounded by its
    /// fill: the same strip measures the fill against the outside.
    @MainActor
    private func assertRenderedContrast(of target: XCUIElement, in app: XCUIApplication, bordered: Bool = false,
                                        filled: Bool = false,
                                        file: StaticString = #filePath, line: UInt = #line) {
        let window = app.windows.firstMatch.frame
        let shot = app.screenshot()
        let frame = target.frame
        let conditions = measureConditions(in: app, window: window, shot: shot)
        func keep(_ image: UIImage, _ name: String, _ text: String) {
            let evidence = XCTAttachment(image: image)
            evidence.name = name
            evidence.lifetime = .keepAlways
            add(evidence)
            let measure = XCTAttachment(string: text)
            measure.name = "\(name)-ratio"
            measure.lifetime = .keepAlways
            add(measure)
        }
        // A capsule's ends curve within its radius: on the middle 40 % of its
        // height the 1 pt border stays within 6 pt of each side.
        let area = bordered || filled
            ? CGRect(x: frame.minX + 6, y: frame.minY + frame.height * 0.3,
                     width: max(0, frame.width - 12), height: frame.height * 0.4)
            : frame
        let name = "rendered-contrast-\(target.identifier)" + (bordered || filled ? "-text" : "")
        let image = Self.crop(shot, to: area, window: window)
        if let ratio = RenderedContrast.onSurfaces(of: image) {
            keep(image, name, "\(target.identifier)" + (bordered || filled ? " text" : "") + " at \(area), " + conditions
                 + String(format: ": rendered %.2f:1, threshold 4.5:1", ratio))
            XCTAssertGreaterThanOrEqual(ratio, 4.5, "\(name) contrast", file: file, line: line)
        } else {
            keep(image, name, "\(target.identifier) at \(area): no ink")
            XCTFail("No ink measured in \(name) at \(area)", file: file, line: line)
        }
        guard bordered || filled else { return }

        let strip = CGRect(x: frame.midX - 4, y: frame.maxY - 4, width: 8, height: 8)
        let edge = Self.crop(shot, to: strip, window: window)
        let boundary = "rendered-contrast-\(target.identifier)-boundary"
        if filled {
            guard let fill = BoundaryContrast.fillEdge(edge) else {
                keep(edge, boundary, "\(target.identifier) boundary at \(strip): no edge found")
                return XCTFail("No fill edge found across \(strip) for \(target.identifier)", file: file, line: line)
            }
            keep(edge, boundary, "\(target.identifier) boundary at \(strip), " + conditions
                 + String(format: ": fill #%06X against #%06X outside, %.2f:1, threshold 3.0:1",
                          Self.rgb(fill.fill), Self.rgb(fill.outside), fill.ratio))
            XCTAssertGreaterThanOrEqual(fill.ratio, 3.0, "\(boundary) contrast", file: file, line: line)
            return
        }
        guard let border = BoundaryContrast.measure(edge) else {
            keep(edge, boundary, "\(target.identifier) boundary at \(strip): no border found")
            return XCTFail("No border found across \(strip) for \(target.identifier)", file: file, line: line)
        }
        keep(edge, boundary, "\(target.identifier) boundary at \(strip), " + conditions
             + String(format: ": border #%06X, %.2f:1 inside, %.2f:1 outside, threshold 3.0:1",
                      Self.rgb(border.border), border.inside, border.outside))
        XCTAssertGreaterThanOrEqual(border.weakest, 3.0, "\(boundary) contrast", file: file, line: line)
    }

    /// A colour read little-endian, red in the low byte, as written #RRGGBB.
    private static func rgb(_ pixel: UInt32) -> UInt32 {
        ((pixel & 0xFF) << 16) | (pixel & 0xFF00) | ((pixel >> 16) & 0xFF)
    }

    /// The loan read failure, found by its words so the order is checked
    /// wherever the notice sits.
    @MainActor
    private func loanNotice(_ app: XCUIApplication, _ language: Language) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", language["loanUnknown"])).firstMatch
    }

    /// Reading order, which VoiceOver follows in this single column.
    @MainActor
    private func assertTopToBottom(_ app: XCUIApplication, _ elements: [XCUIElement],
                                   file: StaticString = #filePath, line: UInt = #line) {
        let frames = elements.map(\.frame)
        for (element, frame) in zip(elements, frames) {
            XCTAssertTrue(element.exists, "missing \(element)", file: file, line: line)
            XCTAssertFalse(frame.isEmpty, "no frame for \(element)", file: file, line: line)
        }
        for (upper, lower) in zip(frames, frames.dropFirst()) {
            XCTAssertLessThanOrEqual(upper.maxY, lower.minY, "\(upper) is not above \(lower)", file: file, line: line)
        }
    }

    @MainActor
    private func openReservation(_ app: XCUIApplication) {
        let card = element(app, "asset.card.MM-001")
        XCTAssertTrue(card.waitForExistence(timeout: 30))
        card.tap()
        let reserve = app.buttons["asset.reserve"]
        XCTAssertTrue(reserve.waitForExistence(timeout: 15))
        XCTAssertTrue(waitUntilEnabled(reserve))
        if !reserve.isHittable { app.swipeUp() }
        reserve.tap()
        XCTAssertTrue(app.buttons["reservation.confirm"].waitForExistence(timeout: 15))
    }

    @MainActor
    private func waitUntilEnabled(_ element: XCUIElement, timeout: TimeInterval = 15) -> Bool {
        let deadline = Date.now + timeout
        while Date.now < deadline {
            if element.isEnabled { return true }
            Thread.sleep(forTimeInterval: 0.3)
        }
        return false
    }

    @MainActor
    private func element(_ app: XCUIApplication, _ identifier: String) -> XCUIElement {
        app.descendants(matching: .any)[identifier].firstMatch
    }

    @MainActor
    private func launch(_ language: Language, scenario: String, tab: String? = nil,
                        arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-AppleLanguages", "(\(language.code))", "-AppleLocale", language.locale]
            + Self.textSize(arguments) + arguments
        app.launchEnvironment["AEGIS_UI_SCENARIO"] = scenario
        if let tab { app.launchEnvironment["AEGIS_START_TAB"] = tab }
        app.launch()
        return app
    }

    /// Height above the tab bar covered by a scroll-edge fade. The V3 tab
    /// bar (#267) is drawn by the app in a safe-area inset and draws none:
    /// what lies above it is measured whole, what lies under it on its
    /// visible part. The system bar's 120 pt allowance no longer applies.
    private let fadeHeight: CGFloat = 0

    /// Top padding of the reservation sheet's confirm bar above its button
    /// (`ReservationSheetView.confirmBar`).
    private let confirmBarTop: CGFloat = 10

    /// The catalogue policy: every issue fails, except reports on system
    /// rendering, each limited to where it occurs:
    /// - Dynamic Type of an element only partly visible, cut by the screen
    ///   edge, under the iOS 26 floating tab bar's fade, or under the
    ///   sheet's opaque confirm bar, which grows at accessibility sizes;
    /// - the contrast of such an element when nothing of it is visible, or
    ///   its visible part holds no ink. Otherwise its visible part is measured
    ///   on the pixels and fails below 4.5:1 (#211).
    /// - the non-wrapping system large title at accessibility sizes;
    /// - Dynamic Type of navigation bar items, which the system caps;
    /// - the contrast of an entirely visible element, the status chips
    ///   included, when its render measures 4.5:1 or more on the still screen.
    /// `atLargestSize` skips the Dynamic Type check: the text cannot grow.
    @MainActor
    private func audit(_ app: XCUIApplication, atLargestSize: Bool = false) throws {
        XCTAssertTrue(app.waitForStillScreen(), "The screen kept changing; the audit needs a still screen.")
        let tabBar = app.aegisTabBar
        let window = app.windows.firstMatch.frame
        var visible = window
        if tabBar.exists, tabBar.isHittable {
            visible.size.height = max(0, tabBar.frame.minY - fadeHeight - window.minY)
        }
        // What scrolls under the sheet's confirm bar is hidden by it; the
        // bar's own elements are judged on the whole visible area.
        let confirm = app.buttons["reservation.confirm"]
        let confirmBar = confirm.exists && confirm.isHittable
            ? CGRect(x: window.minX, y: confirm.frame.minY - confirmBarTop,
                     width: window.width, height: window.maxY - confirm.frame.minY + confirmBarTop)
            : .null
        var content = visible
        if !confirmBar.isNull {
            content.size.height = max(0, min(visible.maxY, confirmBar.minY) - visible.minY)
        }
        let bar = app.navigationBars.firstMatch
        let largeTitle = bar.exists ? bar.frame : .null
        let bars = app.navigationBars.allElementsBoundByIndex.map(\.frame)
        var types = XCUIAccessibilityAuditType.all
        if atLargestSize { types.remove(.dynamicType) }
        let findings = AuditRecord()
        try app.performMeasuredAccessibilityAudit(for: types) { issue in
            var note = ""
            let tolerated: Bool
            if let target = issue.element {
                let center = CGPoint(x: target.frame.midX, y: target.frame.midY)
                let area = confirmBar.contains(target.frame) ? visible : content
                switch issue.auditType {
                case .textClipped:
                    tolerated = largeTitle.contains(center)
                case .dynamicType:
                    // System bar items (Close) do not grow by design; UIKit
                    // shows them in the Large Content Viewer instead.
                    tolerated = !area.contains(target.frame) || bars.contains { $0.contains(center) }
                case .contrast:
                    let partly = self.visiblePartContrast(of: target, visible: area, window: window, in: app)
                    // The audit scrolls the screen while it runs (#222): an
                    // entirely visible element, the status chips included
                    // (2026-11-26), is measured on the still screen, never
                    // trusted nor excluded.
                    if let judged = findings.tolerates(partly, note: &note) {
                        tolerated = judged
                    } else {
                        let entire = self.entireContrast(of: target, window: window, in: app)
                        tolerated = findings.tolerates(entire, note: &note) ?? false
                    }
                default:
                    tolerated = false
                }
            } else {
                tolerated = false
            }
            findings.record(issue, tolerated: tolerated, note: note)
            return true
        }
        findings.report(to: self, areas: ["visible=\(content)", "confirmBar=\(confirmBar)"], acceptedName: "audit-visible-part-contrast")
    }

    @MainActor
    private func attach(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
