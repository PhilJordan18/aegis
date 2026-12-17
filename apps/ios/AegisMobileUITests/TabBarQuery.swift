import XCTest

extension XCUIApplication {
    /// The app's floating glass tab bar (V3, #267). It is drawn by the app,
    /// not by `UITabBar`, so XCTest does not list it among `tabBars`: it is
    /// found by its identifier, with one selectable button per tab.
    var aegisTabBar: XCUIElement {
        descendants(matching: .any).matching(identifier: "tabbar").firstMatch
    }

    /// One tab of the bar, by its title. Its symbol and text are drawn
    /// inside it, and UI automation lists them too under the same name:
    /// the tab is the one with a `tab.` identifier.
    func aegisTab(_ title: String) -> XCUIElement {
        aegisTabBar.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'tab.' AND label == %@", title))
            .firstMatch
    }

    /// A Dynamic Type or clipped-text issue on the bar's own labels. The bar
    /// stands for the system tab bar, whose labels the audit never reports:
    /// like them, its labels stop growing at the large size and the large
    /// content viewer shows them enlarged at accessibility sizes, where a
    /// growing bar would cover the content. Only an element inside the bar
    /// qualifies; the content above it is judged as before.
    func isTabBarLabelIssue(_ issue: XCUIAccessibilityAuditIssue) -> Bool {
        guard issue.auditType == .dynamicType || issue.auditType == .textClipped,
              let element = issue.element, element.exists else { return false }
        // Only the bar's own tab labels: content scrolled under the bar is
        // audited like any other.
        let bar = aegisTabBar
        guard bar.exists, bar.frame.insetBy(dx: -1, dy: -1).contains(element.frame) else { return false }
        return bar.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'tab.'"))
            .allElementsBoundByIndex.contains { $0.frame.insetBy(dx: -1, dy: -1).contains(element.frame) }
    }
}
