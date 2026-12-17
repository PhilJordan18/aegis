import UIKit
import XCTest

/// `SurfaceContrast` on drawn text of known colours over the V3 surfaces
/// (#267), without launching the app: gradients must not read as inks, and
/// a faint text must still fail.
final class SurfaceContrastTests: XCTestCase {
    private static let glowLight = UIColor(red: 0xDC / 255, green: 0xE5 / 255, blue: 0xF3 / 255, alpha: 1)
    private static let glowDeep = UIColor(red: 0xB9 / 255, green: 0xC7 / 255, blue: 0xDE / 255, alpha: 1)
    private static let secondary = UIColor(red: 0x3F / 255, green: 0x4E / 255, blue: 0x64 / 255, alpha: 1)

    func testAKnownPairOnAPlainFillIsMeasuredExactly() throws {
        // #767676 on white is 4.54:1.
        let grey = UIColor(red: 0x76 / 255, green: 0x76 / 255, blue: 0x76 / 255, alpha: 1)
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: Self.text(grey, on: [.white, .white])))
        XCTAssertEqual(ratio, 4.54, accuracy: 0.01)
    }

    /// The ambient glow behind « État lu à … », whose captured shades were
    /// inks at 1.01:1 for `RenderedContrast` (r2 of #267): the text is held
    /// against the gradient's shade nearest to it, the worst pair.
    func testATextOnAGradientIsMeasuredAgainstItsNearestShade() throws {
        let image = Self.text(Self.secondary, on: [Self.glowLight, Self.glowDeep])
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        let worst = Self.contrast(Self.secondary, Self.glowDeep)
        XCTAssertGreaterThanOrEqual(ratio, worst - 0.01)
        XCTAssertLessThan(ratio, worst * 1.1)
        XCTAssertGreaterThan(ratio, 4.5)
    }

    func testAFaintTextOnAGradientIsRejected() throws {
        let faint = UIColor(red: 0x7E / 255, green: 0x8C / 255, blue: 0xA4 / 255, alpha: 1)
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: Self.text(faint, on: [Self.glowLight, Self.glowDeep])))
        XCTAssertLessThan(ratio, 4.5)
    }

    /// The mutation of #208 on a gradient: a strong symbol cannot stand in
    /// for a faint text beside it.
    func testAFaintTextBesideAStrongIconOnAGradientIsRejected() throws {
        let faint = UIColor(red: 0x7E / 255, green: 0x8C / 255, blue: 0xA4 / 255, alpha: 1)
        let image = Self.text(faint, on: [Self.glowLight, Self.glowDeep], icon: .black)
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        XCTAssertLessThan(ratio, 4.5)
    }

    /// QA mutation of #267: a faint subtitle 2 pt under a strong title, and a
    /// faint run 2 pt after a strong one on the same line, are not taken for
    /// the strong ink's rim.
    func testAFaintTextNearAStrongOneIsRejected() throws {
        let faint = UIColor(red: 0x9A / 255, green: 0x9A / 255, blue: 0x9A / 255, alpha: 1)
        let stacked = Self.render(size: CGSize(width: 360, height: 66)) { context, size in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            Self.draw("Multimètre 1", colour: .black, at: CGPoint(x: 10, y: 4), size: 22)
            Self.draw("MM-001 · Fluke 117", colour: faint, at: CGPoint(x: 10, y: 4 + 22 * 1.2 + 2), size: 22)
        }
        XCTAssertLessThan(try XCTUnwrap(RenderedContrast.onSurfaces(of: stacked)), 4.5)
        let inline = Self.render(size: CGSize(width: 360, height: 44)) { context, size in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let strong = NSAttributedString(string: "Cellule", attributes: [.font: UIFont.systemFont(
                ofSize: 22, weight: .semibold)])
            Self.draw("Cellule", colour: .black, at: CGPoint(x: 10, y: 8), size: 22)
            Self.draw("A1 · AEGIS-DEMO-01", colour: faint, at: CGPoint(x: 10 + strong.size().width + 2, y: 8),
                      size: 22)
        }
        XCTAssertLessThan(try XCTUnwrap(RenderedContrast.onSurfaces(of: inline)), 4.5)
    }

    /// « de retard » on the overdue card: on a tight crop the text is the
    /// most common exact colour, the card a gradient of brown shades.
    func testATextCommonerThanEachShadeOfItsSurfaceIsMeasured() throws {
        let brown = UIColor(red: 0x3C / 255, green: 0x2F / 255, blue: 0x1F / 255, alpha: 1)
        let darker = UIColor(red: 0x30 / 255, green: 0x25 / 255, blue: 0x16 / 255, alpha: 1)
        let text = UIColor(red: 0xF0 / 255, green: 0xEF / 255, blue: 0xEE / 255, alpha: 1)
        let image = Self.text(text, on: [brown, darker], size: CGSize(width: 150, height: 40), fontSize: 34,
                              vertical: true)
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        XCTAssertGreaterThan(ratio, 10)
    }

    /// « Historique »: a dark arrow on a white badge on the dark glass. The
    /// arrow is read on the badge it sits on, the badge on the glass.
    func testASymbolIsJudgedOnTheBadgeItSitsOn() throws {
        let glass = UIColor(red: 0x17 / 255, green: 0x1F / 255, blue: 0x2A / 255, alpha: 1)
        let badge = UIColor(red: 0xF1 / 255, green: 0xF5 / 255, blue: 0xFC / 255, alpha: 1)
        let arrow = UIColor(red: 0x07 / 255, green: 0x0C / 255, blue: 0x13 / 255, alpha: 1)
        let image = Self.render(size: CGSize(width: 360, height: 60)) { context, size in
            glass.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            Self.draw("Historique", colour: badge, at: CGPoint(x: 18, y: 12), size: 26)
            badge.setFill()
            UIBezierPath(ovalIn: CGRect(x: 300, y: 12, width: 36, height: 36)).fill()
            let symbol = UIImage(systemName: "arrow.up.right", withConfiguration: UIImage.SymbolConfiguration(
                pointSize: 18, weight: .bold))?.withTintColor(arrow, renderingMode: .alwaysOriginal)
            symbol?.draw(at: CGPoint(x: 309, y: 20))
        }
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        XCTAssertGreaterThan(ratio, 10)
    }

    /// The glass panel's 1 pt border runs along the crop of an element that
    /// fills the panel: it is no ink of the text.
    func testAPanelBorderAlongTheEdgesIsLeftOut() throws {
        let panel = UIColor(red: 0xE7 / 255, green: 0xED / 255, blue: 0xFA / 255, alpha: 1)
        let image = Self.render(size: CGSize(width: 360, height: 60)) { context, size in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            panel.setFill()
            context.fill(CGRect(origin: .zero, size: size).insetBy(dx: 1, dy: 1))
            Self.draw("Historique", colour: Self.secondary, at: CGPoint(x: 18, y: 12), size: 26)
        }
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        XCTAssertEqual(ratio, Self.contrast(Self.secondary, panel), accuracy: 0.05)
    }

    /// A card's symbol: a strong glyph in a faint well. The well is the
    /// glyph's surround, not a text at 1.3:1; the glyph is measured.
    func testASymbolInAFaintWellIsMeasuredAsTheSymbol() throws {
        let card = UIColor(red: 0x1A / 255, green: 0x22 / 255, blue: 0x30 / 255, alpha: 1)
        let well = UIColor(red: 0x2A / 255, green: 0x33 / 255, blue: 0x42 / 255, alpha: 1)
        let image = Self.render(size: CGSize(width: 120, height: 60)) { context, size in
            card.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            well.setFill()
            UIBezierPath(ovalIn: CGRect(x: 12, y: 12, width: 36, height: 36)).fill()
            let symbol = UIImage(systemName: "shippingbox", withConfiguration: UIImage.SymbolConfiguration(
                pointSize: 18, weight: .semibold))?.withTintColor(.white, renderingMode: .alwaysOriginal)
            symbol?.draw(at: CGPoint(x: 20, y: 20))
        }
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        XCTAssertGreaterThan(ratio, 4.5)
    }

    /// A faint text set close beside the well is still measured.
    func testAFaintTextBesideAWellIsRejected() throws {
        let card = UIColor(red: 0x1A / 255, green: 0x22 / 255, blue: 0x30 / 255, alpha: 1)
        let faint = UIColor(red: 0x4A / 255, green: 0x55 / 255, blue: 0x66 / 255, alpha: 1)
        let image = Self.render(size: CGSize(width: 300, height: 60)) { context, size in
            card.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            Self.draw("Multimètre", colour: faint, at: CGPoint(x: 70, y: 14), size: 26)
            UIColor.white.setFill()
            UIBezierPath(ovalIn: CGRect(x: 12, y: 12, width: 36, height: 36)).fill()
        }
        let ratio = try XCTUnwrap(RenderedContrast.onSurfaces(of: image))
        XCTAssertLessThan(ratio, 4.5)
    }

    func testAGradientAloneHasNoInk() {
        let image = Self.render(size: CGSize(width: 360, height: 44)) { context, size in
            Self.fillGradient([Self.glowLight, Self.glowDeep], in: context, size: size, vertical: false)
        }
        XCTAssertNil(RenderedContrast.onSurfaces(of: image))
    }

    // MARK: - Drawing

    private static func text(_ colour: UIColor, on stops: [UIColor], icon: UIColor? = nil,
                             size: CGSize = CGSize(width: 360, height: 66), fontSize: CGFloat = 30,
                             vertical: Bool = false) -> UIImage {
        render(size: size) { context, size in
            fillGradient(stops, in: context, size: size, vertical: vertical)
            var x: CGFloat = 10
            if let icon {
                let symbol = UIImage(systemName: "timer", withConfiguration: UIImage.SymbolConfiguration(
                    pointSize: 34, weight: .semibold))?.withTintColor(icon, renderingMode: .alwaysOriginal)
                symbol?.draw(at: CGPoint(x: x, y: 12))
                x += 50
            }
            draw("Multimètre 1", colour: colour, at: CGPoint(x: x, y: (size.height - fontSize * 1.2) / 2),
                 size: fontSize)
        }
    }

    private static func draw(_ string: String, colour: UIColor, at point: CGPoint, size: CGFloat) {
        NSAttributedString(string: string, attributes: [
            .font: UIFont.systemFont(ofSize: size, weight: .semibold), .foregroundColor: colour,
        ]).draw(at: point)
    }

    private static func fillGradient(_ stops: [UIColor], in context: UIGraphicsImageRendererContext, size: CGSize,
                                     vertical: Bool) {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let gradient = CGGradient(colorsSpace: space, colors: stops.map(\.cgColor) as CFArray, locations: nil)!
        let end = vertical ? CGPoint(x: 0, y: size.height) : CGPoint(x: size.width, y: 0)
        context.cgContext.drawLinearGradient(gradient, start: .zero, end: end, options: [])
    }

    private static func render(size: CGSize,
                               _ body: (UIGraphicsImageRendererContext, CGSize) -> Void) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 3
        format.preferredRange = .standard
        return UIGraphicsImageRenderer(size: size, format: format).image { body($0, size) }
    }

    private static func contrast(_ a: UIColor, _ b: UIColor) -> Double {
        SurfaceContrast.contrast(luminance(a), luminance(b))
    }

    private static func luminance(_ colour: UIColor) -> Double {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        colour.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        let packed = UInt32((red * 255).rounded()) | UInt32((green * 255).rounded()) << 8
            | UInt32((blue * 255).rounded()) << 16
        return SurfaceContrast.luminance(packed)
    }
}
