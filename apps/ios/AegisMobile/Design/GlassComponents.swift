import SwiftUI

// MARK: Panels

/// A glass panel (`.pc` of the artboards): translucent fill, hairline edge,
/// inner top highlight and, in light, a soft blue shadow. With Reduce
/// Transparency or Increase Contrast it becomes an opaque panel with a
/// visible edge, so text never depends on what lies behind it.
struct GlassPanel: ViewModifier {
    var radius: CGFloat = 26

    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        let solid = reduceTransparency || contrast == .increased
        content
            .background {
                ZStack {
                    if solid {
                        shape.fill(Color.brandPanel)
                    } else {
                        shape.fill(LinearGradient(colors: [Glass.panelTop, Glass.panelMiddle, Glass.panelEnd],
                                                  startPoint: UnitPoint(x: 0.2, y: 0), endPoint: UnitPoint(x: 0.8, y: 1)))
                        shape.strokeBorder(Glass.highlight, lineWidth: 1)
                            .mask(alignment: .top) { Rectangle().frame(height: 2) }
                    }
                    shape.strokeBorder(solid ? Color.brandBorder : Glass.panelEdge, lineWidth: 1)
                }
                .shadow(color: solid ? .clear : Glass.shadow, radius: 14, y: 10)
                .accessibilityHidden(true)
            }
    }
}

extension View {
    func glassPanel(radius: CGFloat = 26) -> some View {
        modifier(GlassPanel(radius: radius))
    }
}

/// The 36 pt round well holding a card's symbol (`.ic`), or the filled
/// arrow badge (`.go`).
struct IconWell: View {
    enum Style { case well, badge }
    let symbol: String
    var style = Style.well

    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 36
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 15

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: glyph, weight: .semibold))
            .foregroundStyle(style == .badge ? Glass.onInk : Color.brandText)
            .frame(width: size, height: size)
            .background(style == .badge ? Glass.ink : Glass.iconWell, in: Circle())
            .accessibilityHidden(true)
    }
}

// MARK: Status chips

/// The shape that marks a status beside its text, so the status never
/// depends on colour alone: dot for ready, square for blocked, diamond for
/// a status to check, ring for an operation in progress, bar otherwise.
struct StatusMark: View {
    enum Shape { case dot, square, diamond, ring, bar }
    let shape: Shape
    let colour: Color

    var body: some View {
        Group {
            switch shape {
            case .dot: Circle().fill(colour).frame(width: 9, height: 9)
            case .square: RoundedRectangle(cornerRadius: 2).fill(colour).frame(width: 9, height: 9)
            case .diamond:
                RoundedRectangle(cornerRadius: 1).fill(colour).frame(width: 8, height: 8).rotationEffect(.degrees(45))
            case .ring: Circle().strokeBorder(colour, lineWidth: 2).frame(width: 9, height: 9)
            case .bar: RoundedRectangle(cornerRadius: 2).fill(colour).frame(width: 9, height: 3)
            }
        }
        .frame(width: 11, height: 11)
        .accessibilityHidden(true)
    }
}

/// A capsule chip of the V3 identity: mark, then 13 pt semibold text.
struct GlassChip: View {
    let text: String
    let mark: StatusMark.Shape
    let foreground: Color
    let fill: Color
    let markColour: Color

    var body: some View {
        HStack(spacing: 6) {
            StatusMark(shape: mark, colour: markColour)
            Text(text)
                .font(.footnote.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(foreground)
        .padding(.leading, 9)
        .padding(.trailing, 10)
        .frame(minHeight: 26)
        // A capsule while the text holds on one line; at the largest sizes,
        // where it may wrap, rounded corners that keep the text inside.
        .background(fill, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
        // One element, read as its text: the mark is drawn for sight only.
        .accessibilityElement(children: .combine)
    }
}

extension AssetStatus.Tone {
    var mark: StatusMark.Shape {
        switch self {
        case .ready: .dot
        case .blocked: .square
        case .unknown: .diamond
        case .neutral, .mine: .bar
        }
    }

    /// Colour of the shape: 3:1 at least on the chip's fill (non-text contrast).
    var markColour: Color {
        switch self {
        case .ready: .readyIcon
        case .blocked: .blockedIcon
        case .unknown: .unknownIcon
        case .neutral: .neutralIcon
        case .mine: .statusMineText
        }
    }
}

// MARK: Buttons

/// Buttons of the V3 identity. The label is never replaced: a running
/// request draws a sheen across it and a line under it, and the button
/// ignores further taps until the request ends.
struct GlassButtonStyle: ButtonStyle {
    enum Kind {
        /// White capsule on a lead card.
        case white
        /// The same button on a light-tinted lead (amber or soft red in light).
        case inverse
        /// Main action on a glass panel.
        case solid
        /// Outlined secondary action.
        case ghost
    }

    let kind: Kind
    var busy = false

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed && !busy
        configuration.label
            .font(kind == .ghost ? .callout.weight(.semibold) : .headline)
            .multilineTextAlignment(.center)
            .foregroundStyle(foreground)
            .padding(.horizontal, 20)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: kind == .ghost ? 48 : 52)
            // Unavailable: the shape fades as on the artboard (45 %), the
            // label does not. A faded label fell to 2.15:1 on the lead card,
            // and the technician must still read what is locked (#267).
            .background { background.opacity(isEnabled ? 1 : 0.45) }
            .overlay { if busy { BusySheen(reduceMotion: reduceMotion, colour: sheen) } }
            .clipShape(Capsule())
            .contentShape(Capsule())
            .scaleEffect(pressed && !reduceMotion ? 0.97 : 1)
            .brightness(pressed ? -0.08 : 0)
            .animation(.easeOut(duration: 0.09), value: pressed)
    }

    /// A filled dark capsule, faded, would leave its light label on a pale
    /// fill: unavailable, it is drawn outlined like the ghost button.
    private var outlined: Bool { kind == .ghost || (!isEnabled && (kind == .solid || kind == .inverse)) }

    private var foreground: Color {
        if outlined { return .brandText }
        switch kind {
        case .white: return Color(red: 0x12 / 255, green: 0x23 / 255, blue: 0x39 / 255)
        case .inverse, .solid, .ghost: return Glass.onInk
        }
    }

    @ViewBuilder
    private var background: some View {
        if outlined {
            Capsule().strokeBorder(Glass.control, lineWidth: 1)
        } else if kind == .white {
            Capsule().fill(Color.white)
        } else {
            Capsule().fill(Glass.ink)
        }
    }

    private var sheen: Color {
        kind == .white ? Color(red: 49 / 255, green: 94 / 255, blue: 232 / 255).opacity(0.28)
            : Color(red: 140 / 255, green: 174 / 255, blue: 1).opacity(0.30)
    }
}

/// The running-request treatment: a skewed sheen sweeping in a loop and a
/// line along the bottom edge. With Reduce Motion only the line remains.
private struct BusySheen: View {
    let reduceMotion: Bool
    let colour: Color
    @State private var sweep = false

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            ZStack(alignment: .bottomLeading) {
                if !reduceMotion {
                    LinearGradient(colors: [.clear, colour, .clear], startPoint: .leading, endPoint: .trailing)
                        .frame(width: width * 0.38)
                        .rotationEffect(.degrees(18))
                        .scaleEffect(y: 2)
                        .offset(x: sweep ? width : -width * 0.4)
                }
                Rectangle()
                    .fill(Color.brandAccent)
                    .frame(width: width * 0.58, height: 3)
                    .opacity(0.9)
            }
            .frame(width: width, height: proxy.size.height, alignment: .bottomLeading)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) { sweep = true }
        }
    }
}

/// A button that sends at most one request: while `busy` it keeps its label,
/// shows the running treatment, ignores taps and says so to VoiceOver.
struct GlassButton<Label: View>: View {
    let kind: GlassButtonStyle.Kind
    var busy = false
    let action: () -> Void
    @ViewBuilder let label: Label

    var body: some View {
        Button {
            guard !busy else { return }
            action()
        } label: {
            label
        }
        .buttonStyle(GlassButtonStyle(kind: kind, busy: busy))
        .accessibilityValue(busy ? Text("En cours") : Text(verbatim: ""))
    }
}

// MARK: Headings

/// The screen title of a V3 tab, in the content rather than a navigation
/// bar, so it wraps at every text size instead of being truncated.
struct ScreenTitle: View {
    let text: LocalizedStringKey

    var body: some View {
        Text(text)
            .font(.largeTitle.bold())
            .tracking(-0.6)
            .foregroundStyle(Color.brandText)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Small centred note at the foot of a V3 screen.
struct FootNote: View {
    let text: Text

    var body: some View {
        text
            .font(.footnote)
            .foregroundStyle(Glass.secondaryText)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
    }
}

extension String {
    /// An identifier set on one line where it can be: its hyphens become
    /// non-breaking, so « AEGIS-DEMO-01 » never ends a line on « AEGIS- ».
    var unbroken: String {
        replacingOccurrences(of: "-", with: "\u{2011}")
    }
}

/// Two parts on one line, the second at the trailing edge, stacked at the
/// accessibility sizes. One layout switched by the text size rather than
/// `ViewThatFits`: the parts keep their identity and grow with the text,
/// where `ViewThatFits` replaced them with a copy, which the accessibility
/// audit read as Dynamic Type partly unsupported (#267).
struct SplitRow<Leading: View, Trailing: View>: View {
    var alignment: VerticalAlignment = .center
    var spacing: CGFloat = 10
    var stackedSpacing: CGFloat = 6
    @ViewBuilder let leading: Leading
    @ViewBuilder let trailing: Trailing

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let stacked = typeSize.isAccessibilitySize
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: stackedSpacing))
            : AnyLayout(HStackLayout(alignment: alignment, spacing: spacing))
        layout {
            leading
                .fixedSize(horizontal: !stacked, vertical: stacked)
                .frame(maxWidth: stacked ? .infinity : nil, alignment: .leading)
            trailing
                .multilineTextAlignment(stacked ? .leading : .trailing)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: stacked ? .leading : .trailing)
        }
    }
}

// MARK: Entry, account and sheet surfaces

/// The fill of a row of a glass group (`.grp`): the panel's translucent
/// glass, opaque with Reduce Transparency or Increase Contrast. The list
/// clips it to the group's rounded shape and draws the hairlines.
struct GlassRowBackground: View {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        Group {
            if reduceTransparency || contrast == .increased {
                Color.brandPanel
            } else {
                Glass.panelMiddle
            }
        }
        .accessibilityHidden(true)
    }
}

extension View {
    /// A glass group row: glass fill and the group's own hairline.
    func glassRow() -> some View {
        listRowBackground(GlassRowBackground())
            .listRowSeparatorTint(Glass.panelEdge)
    }

    /// The ambient canvas behind a list or form whose rows are glass.
    func glassListCanvas() -> some View {
        scrollContentBackground(.hidden)
            .background { AmbientBackground() }
    }

    /// The error banner (`.banner`): soft red fill, its own tinted edge.
    /// Information uses the glass fill instead.
    func bannerSurface(isError: Bool = true) -> some View {
        let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)
        return padding(.horizontal, 14)
            .padding(.vertical, 13)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                if isError {
                    shape.fill(Color.errorFill)
                        .overlay(shape.strokeBorder(Color.blockedIcon.opacity(0.45), lineWidth: 1))
                        .accessibilityHidden(true)
                } else {
                    Color.clear.glassPanel(radius: 18)
                }
            }
    }

    /// A text field box (`.inp`): the well fill and the glass edge; the
    /// accent edge and ring while focused, the blocked edge on an error.
    func fieldSurface(focused: Bool = false, invalid: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        return padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
            .background {
                shape.fill(Glass.iconWell)
                    .overlay(shape.strokeBorder(invalid ? Color.blockedIcon
                                                : focused ? Color.brandAccent : Glass.panelEdge,
                                                lineWidth: focused || invalid ? 1.5 : 1))
                    .background { if focused { shape.inset(by: -3).fill(Glass.selected) } }
                    .accessibilityHidden(true)
            }
    }
}

/// The heading above a glass field (`.fl > span`).
struct FieldLabel: View {
    let text: LocalizedStringKey

    var body: some View {
        Text(text)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Color.brandText)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityHidden(true)
    }
}
