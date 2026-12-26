import SwiftUI

/// The gradient lead card (`.lead` of the artboards): blue for a guided
/// operation, amber for an overdue loan, green for a confirmed operation,
/// soft red for one that stopped. A change of tone cross-fades the fill.
struct LeadCard<Content: View>: View {
    let tone: LeadTone
    @ViewBuilder let content: Content

    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        let palette = LeadPalette(tone: tone, scheme: scheme,
                                  opaque: reduceTransparency || contrast == .increased)
        let shape = RoundedRectangle(cornerRadius: 28, style: .continuous)
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .foregroundStyle(palette.text)
            .environment(\.leadPalette, palette)
            .background {
                ZStack {
                    shape.fill(LinearGradient(colors: palette.stops, startPoint: .topLeading, endPoint: .bottomTrailing))
                    shape.strokeBorder(palette.edge, lineWidth: 1)
                    shape.strokeBorder(Color.white.opacity(palette.highlight), lineWidth: 1)
                        .mask(alignment: .top) { Rectangle().frame(height: 2) }
                }
                .shadow(color: palette.shadow, radius: 15, y: 12)
                .accessibilityHidden(true)
            }
    }
}

enum LeadTone: Equatable {
    case operation, overdue, success, failure
}

/// Colours of a lead card and of what it holds, per tone and theme. The
/// amber and soft-red leads are light-tinted in light theme and carry dark
/// text; every other lead carries white text.
struct LeadPalette: Equatable {
    var stops: [Color]
    var edge: Color
    var highlight: Double
    var shadow: Color
    var text: Color
    var secondary: Color
    var chipFill: Color
    var chipText: Color
    var button: GlassButtonStyle.Kind
    var markFill: Color
    var markEdge: Color
    var markInk: Color

    init(tone: LeadTone, scheme: ColorScheme, opaque: Bool = false) {
        let dark = scheme == .dark
        func rgb(_ value: UInt32, _ alpha: Double = 1) -> Color {
            Color(uiColor: UIColor(rgb: value, alpha: opaque ? 1 : alpha))
        }
        let white = Color.white
        let ink = Color(uiColor: UIColor(rgb: 0x122339))
        text = white
        secondary = white.opacity(0.92)
        chipFill = Color(uiColor: UIColor(rgb: 0x080E1E, alpha: 0.45))
        chipText = white
        button = .white
        markFill = white.opacity(0.16)
        markEdge = white.opacity(0.35)
        markInk = white
        shadow = .clear
        highlight = dark ? 0.18 : 0.28
        switch (tone, dark) {
        case (.operation, true):
            stops = [rgb(0x315EE8, 0.85), rgb(0x315EE8, 0.45), rgb(0x7A92BA, 0.22)]
            edge = rgb(0xA0BEFF, 0.35)
        case (.operation, false):
            // Opaque in light theme: the artboard's translucent end let the
            // canvas lighten it under white text below 4.5:1 (#267).
            stops = [rgb(0x2F5BE0), rgb(0x2A55D2), rgb(0x2F55BC)]
            edge = white.opacity(0.55)
            shadow = Color(uiColor: UIColor(rgb: 0x234BCE, alpha: 0.24))
        case (.overdue, true):
            stops = [rgb(0xC48412, 0.70), rgb(0xA06E28, 0.36), rgb(0x7A92BA, 0.20)]
            edge = rgb(0xFFD27A, 0.35)
        case (.overdue, false):
            stops = [rgb(0xFFD68C, 0.95), rgb(0xFFECC8, 0.75), rgb(0xFFFFFF, 0.55)]
            edge = rgb(0xA86400, 0.28)
            text = ink
            secondary = Color(uiColor: UIColor(rgb: 0x5A4320))
            chipFill = white.opacity(0.7)
            chipText = Color(uiColor: UIColor(rgb: 0x7A4B00))
            button = .inverse
        case (.success, true):
            stops = [rgb(0x12824D, 0.88), rgb(0x12824D, 0.50), rgb(0x7A92BA, 0.22)]
            edge = rgb(0x78E6AA, 0.35)
        case (.success, false):
            stops = [rgb(0x0F7A48), rgb(0x0E7445), rgb(0x1A6E58)]
            edge = white.opacity(0.55)
            shadow = Color(uiColor: UIColor(rgb: 0x0F7A48, alpha: 0.24))
        case (.failure, true):
            stops = [rgb(0xC4343C, 0.66), rgb(0x96304E, 0.36), rgb(0x7A92BA, 0.18)]
            edge = rgb(0xFF9696, 0.32)
        case (.failure, false):
            stops = [rgb(0xF6B0AE, 0.95), rgb(0xFAD6D8, 0.78), rgb(0xFFFFFF, 0.55)]
            edge = rgb(0xC8262B, 0.25)
            highlight = 0.5
            text = ink
            secondary = Color(uiColor: UIColor(rgb: 0x4A3038))
            chipFill = white.opacity(0.7)
            chipText = Color(uiColor: UIColor(rgb: 0x7A1216))
            button = .inverse
            markFill = Color(uiColor: UIColor(rgb: 0xA3161A, alpha: 0.10))
            markEdge = Color(uiColor: UIColor(rgb: 0xA3161A, alpha: 0.28))
            markInk = Color(uiColor: UIColor(rgb: 0xA3161A))
        }
    }

    /// Mark colour of a chip on this lead.
    var chipMark: Color {
        chipText == .white ? .white : chipText
    }
}

private struct LeadPaletteKey: EnvironmentKey {
    static let defaultValue: LeadPalette? = nil
}

extension EnvironmentValues {
    /// The palette of the lead card a view sits on, nil on a glass panel.
    var leadPalette: LeadPalette? {
        get { self[LeadPaletteKey.self] }
        set { self[LeadPaletteKey.self] = newValue }
    }
}

/// A chip on a lead card: dark translucent capsule, white text, or the
/// tinted variant on a light-tinted lead.
struct LeadChip: View {
    let text: String
    var mark = StatusMark.Shape.bar

    @Environment(\.leadPalette) private var palette

    var body: some View {
        let palette = palette ?? LeadPalette(tone: .operation, scheme: .dark)
        GlassChip(text: text, mark: mark, foreground: palette.chipText, fill: palette.chipFill,
                  markColour: palette.chipMark)
    }
}

/// Secondary text on a lead card.
struct LeadSecondary: ViewModifier {
    @Environment(\.leadPalette) private var palette

    func body(content: Content) -> some View {
        content.foregroundStyle(palette?.secondary ?? Glass.secondaryText)
    }
}

extension View {
    func leadSecondary() -> some View { modifier(LeadSecondary()) }
}

/// The main button of a lead card: white, or ink on a light-tinted lead.
struct LeadButton<Label: View>: View {
    var busy = false
    let action: () -> Void
    @ViewBuilder let label: Label

    @Environment(\.leadPalette) private var palette

    var body: some View {
        GlassButton(kind: palette?.button ?? .solid, busy: busy, action: action) { label }
    }
}
