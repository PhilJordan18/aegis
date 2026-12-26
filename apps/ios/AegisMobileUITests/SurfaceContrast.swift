import Foundation

/// The WCAG contrast of the weakest ink of a capture, each ink judged against
/// the surface it is drawn on (#267). The V3 identity draws text on glass
/// and over ambient glows: gradients whose captured shades `RenderedContrast`
/// took for inks at 1.01:1, and on a small crop the text itself can be the
/// most common colour.
///
/// The frequent colours (each covering 0.5 % of the pixels, so anti-aliased
/// edges do not count) are grouped by luminance: a colour within 1.1:1 of
/// the previous one continues its group, so the shades of a gradient or of a
/// dithered panel form one surface. The largest group is the background;
/// as in `RenderedContrast`, only its fill is read on each row, so a page
/// outside a rounded panel is left out, and two points along the edges of
/// the crop, where a panel draws its border, are left out too.
///
/// Every other group is an ink, measured against the group it touches most
/// among those larger than itself (an arrow drawn on a white badge, not on
/// the glass around the badge), or against the background. The measure is
/// the worst pair: the ink's shade nearest the surface against the
/// surface's shade nearest the ink. Each pixel of an ink touches the first
/// other group met in each direction. A group whose contacts reach a
/// stronger ink on the same side of its surface (lighter, or darker) for at
/// least `rimShare` of them is that ink's edge and not measured: the
/// anti-aliased rim of a large glyph on a small crop, or the faint well
/// around a symbol. An ink within 1.1:1 of its surface is
/// part of it: no text is drawn that faint, and a crop without ink returns
/// nil, which the callers fail on an element they must measure.
enum SurfaceContrast {
    static let minimumShare = 0.005
    static let step = 1.1
    /// The share of an ink's contacts that must reach a stronger ink for it
    /// to count as that ink's rim.
    static let rimShare = 0.2
    /// The margin left out along the edges of a crop, in points: a glass
    /// panel's 1 pt border and its anti-aliasing.
    static let edgePoints: CGFloat = 2

    struct Group {
        var low: Double
        var high: Double
        var count: Int
        var colours: [UInt32]
    }

    /// `pixels` are 0xAABBGGRR words, red in the low byte, row by row;
    /// `edge` is the margin left out, in pixels.
    static func ratio(pixels: [UInt32], width: Int, height: Int, edge: Int) -> Double? {
        guard width > 2 * edge, height > 2 * edge, pixels.count == width * height else { return nil }
        var cache: [UInt32: Double] = [:]
        func lum(_ colour: UInt32) -> Double {
            if let known = cache[colour] { return known }
            let value = luminance(colour)
            cache[colour] = value
            return value
        }
        let rows = edge..<(height - edge), columns = edge..<(width - edge)

        var all: [UInt32: Int] = [:]
        for y in rows { for x in columns { all[pixels[y * width + x] & 0x00FF_FFFF, default: 0] += 1 } }
        let first = groups(all, lum)
        guard let background = first.max(by: { $0.count < $1.count }) else { return nil }
        func onBackground(_ colour: UInt32) -> Bool {
            let value = lum(colour)
            if value >= background.low, value <= background.high { return true }
            return min(contrast(value, background.low), contrast(value, background.high)) < step
        }

        var inside: [UInt32: Int] = [:]
        var spans: [(row: Int, from: Int, to: Int)] = []
        for y in rows {
            let line = y * width
            guard let from = columns.first(where: { onBackground(pixels[line + $0] & 0x00FF_FFFF) }),
                  let to = columns.last(where: { onBackground(pixels[line + $0] & 0x00FF_FFFF) }) else { continue }
            spans.append((y, from, to))
            for x in from...to { inside[pixels[line + x] & 0x00FF_FFFF, default: 0] += 1 }
        }
        let found = groups(inside, lum)
        guard let surfaceIndex = found.indices.max(by: { found[$0].count < found[$1].count }) else { return nil }
        if found.count == 1 {
            let span = contrast(found[0].high, found[0].low)
            return span >= 1.5 ? span : nil
        }

        var groupOf: [UInt32: Int] = [:]
        for (index, group) in found.enumerated() { for colour in group.colours { groupOf[colour] = index } }
        var touches = Array(repeating: [Int: Int](), count: found.count)
        let reach = 2 * edge
        for span in spans {
            for x in span.from...span.to {
                guard let own = groupOf[pixels[span.row * width + x] & 0x00FF_FFFF], own != surfaceIndex else { continue }
                // The first other group met within `reach` in each direction:
                // a rim meets its ink at once, a faint text set apart from a
                // strong one meets the surface between them first.
                for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                    var distance = 1
                    while distance <= reach {
                        let nx = x + dx * distance, ny = span.row + dy * distance
                        guard columns.contains(nx), rows.contains(ny) else { break }
                        if let other = groupOf[pixels[ny * width + nx] & 0x00FF_FFFF], other != own {
                            touches[own][other, default: 0] += 1
                            break
                        }
                        distance += 1
                    }
                }
            }
        }

        var worst = Double.infinity
        for index in found.indices where index != surfaceIndex {
            let ink = found[index]
            let base = touches[index]
                .filter { found[$0.key].count > ink.count }
                .max(by: { $0.value < $1.value })?.key ?? surfaceIndex
            let lighter = ink.low > found[base].high
            let stronger = touches[index].filter { other, _ in
                other != base && (lighter ? found[other].low > ink.high : found[other].high < ink.low)
            }.values.reduce(0, +)
            // A rim lies along its ink; a faint text set near a strong one
            // touches it only on its near side, and is measured.
            let onSurface = touches[index][base] ?? 0
            if stronger > 0, Double(stronger) >= rimShare * Double(stronger + onSurface) { continue }
            worst = min(worst, nearest(ink, found[base]))
        }
        return worst.isFinite ? worst : nil
    }

    /// Frequent colours chained by luminance, darkest first.
    static func groups(_ counts: [UInt32: Int], _ lum: (UInt32) -> Double) -> [Group] {
        let total = counts.values.reduce(0, +)
        let threshold = max(1, Int(Double(total) * minimumShare))
        let frequent = counts.filter { $0.value >= threshold }
            .map { (colour: $0.key, value: lum($0.key), count: $0.value) }
            .sorted { $0.value < $1.value }
        var result: [Group] = []
        for entry in frequent {
            if let last = result.last, contrast(entry.value, last.high) < step {
                result[result.count - 1].high = entry.value
                result[result.count - 1].count += entry.count
                result[result.count - 1].colours.append(entry.colour)
            } else {
                result.append(Group(low: entry.value, high: entry.value, count: entry.count, colours: [entry.colour]))
            }
        }
        return result
    }

    /// The contrast of the two groups' closest shades.
    static func nearest(_ a: Group, _ b: Group) -> Double {
        if a.low > b.high { return contrast(a.low, b.high) }
        if a.high < b.low { return contrast(b.low, a.high) }
        return 1
    }

    static func contrast(_ a: Double, _ b: Double) -> Double {
        (max(a, b) + 0.05) / (min(a, b) + 0.05)
    }

    static func luminance(_ rgb: UInt32) -> Double {
        0.2126 * linear(UInt8(rgb & 0xFF)) + 0.7152 * linear(UInt8((rgb >> 8) & 0xFF))
            + 0.0722 * linear(UInt8((rgb >> 16) & 0xFF))
    }

    private static func linear(_ component: UInt8) -> Double {
        let value = Double(component) / 255
        return value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
    }
}
