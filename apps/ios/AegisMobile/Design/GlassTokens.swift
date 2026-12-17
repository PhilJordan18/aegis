import SwiftUI
import UIKit

/// Tokens of the approved V3 mobile identity (canvas « D · V3 Mobile (iOS) »,
/// 2026-12-09): glass panels over a static ambient canvas, gradient lead
/// cards, light and dark. Opaque values come from the asset catalogue; the
/// translucent glass values are defined here, where their alpha is explicit.
enum Glass {
    // MARK: Canvas

    /// The light canvas is tinted, so white glass reads as glass rather than
    /// as a flat white page.
    static let canvas = Color(light: 0xDCE5F3, dark: 0x070C13)
    static let ambientA = Color(light: 0x5686F0, lightAlpha: 0.62, dark: 0x315EE8, darkAlpha: 0.42)
    static let ambientB = Color(light: 0x607CAA, lightAlpha: 0.50, dark: 0x6F86A8, darkAlpha: 0.26)
    static let ambientC = Color(light: 0x48C8E2, lightAlpha: 0.42, dark: 0x64D8EB, darkAlpha: 0.10)

    // MARK: Glass

    /// The light glass is a gradient, white at its leading top edge.
    static let panelTop = Color(light: 0xFFFFFF, lightAlpha: 0.74, dark: 0x7A92BA, darkAlpha: 0.14)
    static let panelMiddle = Color(light: 0xFFFFFF, lightAlpha: 0.46, dark: 0x7A92BA, darkAlpha: 0.14)
    // Light end raised from .34 to .52: over the strong light ambient, the
    // artboard value let secondary text fall below 4.5:1 (measured, #267).
    static let panelEnd = Color(light: 0xD6E3F8, lightAlpha: 0.52, dark: 0x7A92BA, darkAlpha: 0.14)
    static let panelEdge = Color(light: 0xFFFFFF, lightAlpha: 0.90, dark: 0xBED2F0, darkAlpha: 0.18)
    static let highlight = Color(light: 0xFFFFFF, lightAlpha: 0.95, dark: 0xFFFFFF, darkAlpha: 0.07)
    static let iconWell = Color(light: 0x122339, lightAlpha: 0.07, dark: 0xFFFFFF, darkAlpha: 0.09)
    static let bar = Color(light: 0xFFFFFF, lightAlpha: 0.62, dark: 0x101A28, darkAlpha: 0.72)
    static let shadow = Color(light: 0x26468A, lightAlpha: 0.13, dark: 0x000000, darkAlpha: 0)
    /// The selected tab's pill.
    static let selected = Color(light: 0xE8EEFC, dark: 0x13213A)
    /// Filled controls on glass: the selected filter and the arrow badge.
    static let ink = Color(light: 0x122339, dark: 0xF1F5FC)
    static let onInk = Color(light: 0xFFFFFF, dark: 0x070C13)
    /// Outline of the ghost button: 3:1 against the glass in both themes.
    /// Secondary text on glass and on the canvas: darker than the opaque
    /// panels' muted text in light theme, so it keeps 4.5:1 at a glow's
    /// densest point (4.87:1), not only where a screen rests.
    static let secondaryText = Color(light: 0x2F3B52, dark: 0xB4C2D6)
    static let control = Color(light: 0x6F8199, dark: 0x5B6F88)
}

extension Color {
    /// A colour resolved by the interface style, with its own alpha per style.
    init(light: UInt32, lightAlpha: Double = 1, dark: UInt32, darkAlpha: Double = 1) {
        self.init(uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(rgb: dark, alpha: darkAlpha) : UIColor(rgb: light, alpha: lightAlpha)
        })
    }
}

extension UIColor {
    convenience init(rgb: UInt32, alpha: Double = 1) {
        self.init(red: CGFloat((rgb >> 16) & 0xFF) / 255, green: CGFloat((rgb >> 8) & 0xFF) / 255,
                  blue: CGFloat(rgb & 0xFF) / 255, alpha: alpha)
    }
}

/// The three static glows behind every V3 screen. They never move: the
/// identity has no permanent ambient motion.
struct AmbientBackground: View {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    var body: some View {
        GeometryReader { proxy in
            let size = proxy.size
            ZStack {
                Glass.canvas
                if !reduceTransparency {
                    glow(Glass.ambientA, at: UnitPoint(x: 0.20, y: 0.06), radius: 330, in: size)
                    glow(Glass.ambientB, at: UnitPoint(x: 0.95, y: 0.55), radius: 350, in: size)
                    glow(Glass.ambientC, at: UnitPoint(x: 0.10, y: 0.96), radius: 290, in: size)
                }
            }
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    private func glow(_ colour: Color, at point: UnitPoint, radius: CGFloat, in size: CGSize) -> some View {
        RadialGradient(colors: [colour, colour.opacity(0)], center: point, startRadius: 0, endRadius: radius * 0.7)
            .frame(width: size.width, height: size.height)
    }
}
