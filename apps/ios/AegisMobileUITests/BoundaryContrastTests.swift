import UIKit
import XCTest

/// `BoundaryContrast` on strips of known rows, without launching the app.
final class BoundaryContrastTests: XCTestCase {
    /// The middle column of « Parcourir les équipements »'s boundary strip,
    /// light, AX5 (#271): its glass varies by a level per row, and its
    /// shade #D4E1F3 covers more rows than the 1 pt border #6F8199.
    private static let browseStrip: [UInt32] = [
        0xD2DFF0, 0xD4E1F2, 0xD6E2F3, 0xD4E1F2, 0xD6E1F3, 0xD5E1F3, 0xD4E1F3, 0xD2DEF0,
        0xD4E1F3, 0x6F8199, 0x6F8199, 0x6F8199, 0xD4E1F2, 0xD2DFF0, 0xD5E1F3, 0xD4E1F3,
        0xD4E1F3, 0xD4E1F2, 0xD4E1F3, 0xD4E1F2, 0xD4E1F2, 0xD5E1F3, 0xD3E0F1, 0xD4E1F2,
    ]

    func testTheBorderIsReadAcrossTheShadesOfAGlassSurface() throws {
        let measure = try XCTUnwrap(BoundaryContrast.measure(Self.strip(Self.browseStrip)))
        // #6F8199 against the first row, #D2DFF0, and the last, #D4E1F2; the
        // earlier rule read the shade #D4E1F3 as the border, 1.00:1.
        XCTAssertEqual(measure.inside, 2.95, accuracy: 0.01)
        XCTAssertEqual(measure.outside, 3.01, accuracy: 0.01)
    }

    func testAStripWithoutABorderHasNone() {
        let shades = Self.browseStrip.map { $0 == 0x6F8199 ? 0xD4E1F3 : $0 }
        XCTAssertNil(BoundaryContrast.measure(Self.strip(shades)))
    }

    func testAFaintBorderIsStillMeasuredAndFails() throws {
        // #B4C1D2 on the same glass: about 1.4:1, under the 3:1 of WCAG 1.4.11.
        let faint = Self.browseStrip.map { $0 == 0x6F8199 ? 0xB4C1D2 : $0 }
        let measure = try XCTUnwrap(BoundaryContrast.measure(Self.strip(faint)))
        XCTAssertLessThan(measure.weakest, 3.0)
        XCTAssertGreaterThan(measure.weakest, 1.2)
    }

    /// Each row filled with one #RRGGBB colour, 24 px wide, at scale 1.
    private static func strip(_ rows: [UInt32]) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: 24, height: rows.count), format: format).image { context in
            for (index, rgb) in rows.enumerated() {
                UIColor(red: CGFloat((rgb >> 16) & 0xFF) / 255, green: CGFloat((rgb >> 8) & 0xFF) / 255,
                        blue: CGFloat(rgb & 0xFF) / 255, alpha: 1).setFill()
                context.fill(CGRect(x: 0, y: index, width: 24, height: 1))
            }
        }
    }
}
