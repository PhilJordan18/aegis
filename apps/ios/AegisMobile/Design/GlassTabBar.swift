import SwiftUI

/// The floating glass tab bar of the V3 identity: a capsule above the home
/// indicator whose pill slides to the chosen tab. It is exposed as a tab bar
/// with one selectable button per tab. Its labels stop growing at the
/// largest standard size, like the system tab bar, and the large content
/// viewer shows them at accessibility sizes.
struct GlassTabBar<Tab: Hashable>: View {
    struct Item {
        let tab: Tab
        /// Stable across languages: the tab's identifier is `tab.<id>`.
        let id: String
        let title: LocalizedStringKey
        let symbol: String
    }

    @Binding var selection: Tab
    let items: [Item]

    @Namespace private var pill
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        HStack(spacing: 0) {
            ForEach(items.indices, id: \.self) { index in
                let item = items[index]
                let selected = item.tab == selection
                VStack(spacing: 3) {
                    Image(systemName: item.symbol)
                        .font(.system(size: 20, weight: .regular))
                        .frame(height: 24)
                    Text(item.title)
                        .font(.system(size: 11.5, weight: selected ? .semibold : .medium))
                        .lineLimit(1)
                }
                // Both states in the text colour: whatever scrolls under the glass, the
                // labels keep their contrast; the pill and the weight mark the tab.
                .foregroundStyle(Color.brandText)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background {
                    if selected {
                        Capsule().fill(Glass.selected).matchedGeometryEffect(id: "pill", in: pill)
                    }
                }
                .contentShape(Capsule())
                .onTapGesture { select(item.tab) }
                // One element per tab, read as its title. Inside a `Button`,
                // even hidden or combined, its symbol and text were exposed
                // to UI automation as two more buttons of the same name (#267).
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(item.title))
                .accessibilityIdentifier("tab.\(item.id)")
                .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
                .accessibilityAction { select(item.tab) }
                .accessibilityShowsLargeContentViewer {
                    Label(item.title, systemImage: item.symbol)
                }
            }
        }
        .padding(6)
        .background {
            let shape = Capsule()
            let solid = reduceTransparency || contrast == .increased
            ZStack {
                if solid {
                    shape.fill(Color.brandPanel)
                } else {
                    shape.fill(.ultraThinMaterial)
                    shape.fill(Glass.bar)
                    shape.strokeBorder(Glass.highlight, lineWidth: 1)
                        .mask(alignment: .top) { Rectangle().frame(height: 2) }
                }
                shape.strokeBorder(solid ? Color.brandBorder : Glass.panelEdge, lineWidth: 1)
            }
            .shadow(color: Glass.shadow, radius: 14, y: 10)
            .accessibilityHidden(true)
        }
        // The system tab bar's labels do not grow past this size either.
        .dynamicTypeSize(...DynamicTypeSize.large)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isTabBar)
        .accessibilityIdentifier("tabbar")
    }

    private func select(_ tab: Tab) {
        guard tab != selection else { return }
        withAnimation(reduceMotion ? nil : .spring(response: 0.38, dampingFraction: 0.82)) {
            selection = tab
        }
    }
}
