import SwiftUI

struct AssetRoute: Hashable {
    let id: UUID
}

/// Équipements tab (handoff `mobile-parcours` §3): search, readiness filters,
/// cards, evaluation footer, pull to refresh. The asset sheet is pushed on the
/// same native stack.
struct CatalogScreen: View {
    @Bindable var model: CatalogViewModel
    let makeSheet: (UUID) -> AssetSheetViewModel
    var reservations: ReservationContext?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        NavigationStack {
            ScrollView {
                CatalogStack {
                    ScreenTitle(text: "Équipements")
                    GlassSearchField(text: $model.searchText, prompt: String(localized: "Code ou modèle"),
                                     submit: model.submitSearch)
                    FilterBar(selection: model.filter, count: model.count) { filter in
                        withAnimation(reduceMotion ? nil : .smooth(duration: 0.35)) { model.select(filter) }
                    }
                    content
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 16)
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .background { AmbientBackground() }
            .overlay(alignment: .top) { StatusBarScrim() }
            .toolbar(.hidden, for: .navigationBar)
            .onChange(of: model.searchText) { model.searchTextChanged() }
            .refreshable {
                // An unstructured task: the refresh must not be cancelled by
                // the list updating under the indicator.
                await Task {
                    await model.reload()
                    await model.loadCounts()
                }.value
            }
            .task(id: model.criteria) { await model.loadIfNeeded() }
            .task(id: model.appliedSearch) { await model.loadCounts() }
            .navigationDestination(for: AssetRoute.self) { route in
                AssetSheetScreen(model: makeSheet(route.id), reservations: reservations)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.display {
        case .loading:
            VStack(spacing: 12) {
                ForEach(0..<3, id: \.self) { _ in SkeletonCard() }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Chargement des équipements"))
            .accessibilityIdentifier("catalog.loading")
        case let .failed(failure):
            FailureNotice(failure: failure, isRetrying: model.isLoading) {
                Task { await model.reload() }
            }
        case let .content(snapshot):
            if let failure = snapshot.refreshFailure {
                FailureNotice(failure: failure, receivedAt: snapshot.receivedAt, isRetrying: model.isLoading) {
                    Task { await model.reload() }
                }
            }
            if snapshot.items.isEmpty {
                EmptyCatalog(filtered: snapshot.criteria.isFiltered, clear: model.clearCriteria)
            } else {
                ForEach(Array(snapshot.items.enumerated()), id: \.element.id) { index, asset in
                    NavigationLink(value: AssetRoute(id: asset.id)) {
                        AssetCardView(asset: asset, stale: snapshot.isStale)
                    }
                    .buttonStyle(.plain)
                    .modifier(CascadeIn(index: index, key: snapshot.criteria))
                    // The stack is not lazy on iOS 26, where every card is
                    // created at once: the next page is read when the last
                    // card enters the visible part of the scroll view.
                    .onGeometryChange(for: Bool.self) { proxy in
                        proxy.bounds(of: .scrollView).map { $0.intersects(proxy.frame(in: .local)) } ?? false
                    } action: { visible in
                        if visible, asset.id == snapshot.items.last?.id { Task { await model.loadMore() } }
                    }
                }
                footer(snapshot)
            }
        }
    }

    @ViewBuilder
    private func footer(_ snapshot: CatalogSnapshot) -> some View {
        if model.isLoadingMore {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 44)
                .accessibilityLabel(Text("Chargement des équipements"))
        } else if let failure = model.loadMoreFailure {
            FailureNotice(failure: failure) { Task { await model.loadMore() } }
        }
        // A stale list has no current evaluation to state (handoff §3).
        if !snapshot.isStale, let evaluatedAt = AssetPresentation.oldestEvaluation(snapshot.items) {
            FootNote(text: Text("État évalué à \(AegisTime.laboratoryTime(evaluatedAt)), heure du casier."))
                .padding(.top, 4)
                .accessibilityIdentifier("catalog.footer")
        }
    }
}

/// Motion of the equipment cards, driven by what is on screen only: they
/// rise in cascade when a list arrives, and settle again each time they
/// re-enter the visible part while scrolling. With Reduce Motion they only
/// fade. They are moved, never scaled: a card scaled at the screen's edge
/// read to the accessibility audit as clipped text (#267).
private struct CascadeIn<Key: Hashable>: ViewModifier {
    let index: Int
    let key: Key

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || reduceMotion ? 0 : 18)
            .scrollTransition(.animated(.smooth(duration: 0.3)).threshold(.visible(0.25))) { view, phase in
                view
                    .offset(y: phase.isIdentity || reduceMotion ? 0 : (phase.value > 0 ? 14 : -8))
                    .opacity(phase.isIdentity ? 1 : 0.5)
            }
            .onAppear {
                guard !shown else { return }
                let delay = reduceMotion ? 0 : min(Double(index), 8) * 0.05
                withAnimation(reduceMotion ? .easeOut(duration: 0.2) : .spring(response: 0.45, dampingFraction: 0.85)
                    .delay(delay)) { shown = true }
            }
    }
}

/// Glass search capsule (`.search`): magnifier, then the field. Applied on
/// submission; an emptied field shows the whole catalogue again.
struct GlassSearchField: View {
    @Binding var text: String
    let prompt: String
    let submit: () -> Void

    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 44

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(Color.searchPrompt)
                .accessibilityHidden(true)
            TextField(text: $text, prompt: Text(prompt).foregroundStyle(Color.searchPrompt)) {
                Text(prompt)
            }
            .font(.body)
            .foregroundStyle(Color.brandText)
            .submitLabel(.search)
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .onSubmit(submit)
            // The whole height of the capsule takes the touch.
            .frame(minHeight: height)
            .contentShape(Rectangle())
            .accessibilityAddTraits(.isSearchField)
            .accessibilityIdentifier("catalog.search")
            if !text.isEmpty {
                Button {
                    text = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(Color.searchPrompt)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel(Text("Effacer la recherche"))
            }
        }
        .padding(.leading, 16)
        .padding(.trailing, text.isEmpty ? 16 : 4)
        .frame(minHeight: height)
        .glassPanel(radius: height / 2)
    }
}

/// Before iOS 26 nothing veils what scrolls under the status bar: a strip of
/// the canvas keeps the time and battery legible above the content.
struct StatusBarScrim: View {
    var body: some View {
        if #unavailable(iOS 26) {
            GeometryReader { proxy in
                LinearGradient(colors: [Glass.canvas, Glass.canvas.opacity(0)], startPoint: .top, endPoint: .bottom)
                    .frame(height: proxy.safeAreaInsets.top + 8)
                    .ignoresSafeArea(edges: .top)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

/// The catalogue column. On iOS 26 a LazyVStack re-estimating its height
/// while a pull to refresh ended left the list and the search drawer pulled
/// down about 210 pt, and the next tap only released them; a stack that is
/// not lazy settles. Before iOS 26 the lazy stack settles (checked on iOS
/// 17.5), and there the accessibility audit passes with it but not without.
private struct CatalogStack<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        if #available(iOS 26, *) {
            VStack(alignment: .leading, spacing: 14) { content }
        } else {
            LazyVStack(alignment: .leading, spacing: 14) { content }
        }
    }
}

/// The four readiness tiles of the artboard, count above name; at
/// accessibility sizes a native menu keeps every filter one tap away
/// (handoff §2). From the extra-large size the tiles form two rows, so
/// « À vérifier » never breaks inside a word.
struct FilterBar: View {
    let selection: ReadinessFilter
    var count: (ReadinessFilter) -> Int? = { _ in nil }
    let select: (ReadinessFilter) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            Menu {
                ForEach(ReadinessFilter.allCases, id: \.self) { filter in
                    Button { select(filter) } label: {
                        if selection == filter {
                            Label(Self.name(filter), systemImage: "checkmark")
                        } else {
                            Text(Self.name(filter))
                        }
                    }
                    .accessibilityAddTraits(selection == filter ? .isSelected : [])
                }
            } label: {
                Label {
                    // Wraps instead of truncating "Filtre : À vérifier" at AX5.
                    Text("Filtre : \(Self.name(selection))")
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                } icon: {
                    Image(systemName: "line.3.horizontal.decrease.circle")
                }
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.brandText)
                    .padding(.horizontal, 16)
                    .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                    .glassPanel(radius: 20)
            }
            .accessibilityIdentifier("catalog.filterMenu")
        } else {
            let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: typeSize > .large ? 2 : 4)
            LazyVGrid(columns: columns, spacing: 8) {
                ForEach(ReadinessFilter.allCases, id: \.self) { filter in
                    Button { select(filter) } label: {
                        FilterTile(title: Self.name(filter), count: count(filter), selected: selection == filter)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(Self.name(filter)))
                    .accessibilityValue(count(filter).map { Text("\($0) équipements") } ?? Text(verbatim: ""))
                    .accessibilityAddTraits(selection == filter ? .isSelected : [])
                    .accessibilityIdentifier("catalog.filter.\(filter.rawValue)")
                }
            }
        }
    }

    static func name(_ filter: ReadinessFilter) -> String {
        switch filter {
        case .all: String(localized: "Tous")
        case .ready: String(localized: "Prêt")
        case .blocked: String(localized: "Bloqué")
        case .needsChecking: String(localized: "À vérifier")
        }
    }
}

/// One filter tile (`.f`): the count, then the name. The selected tile is
/// filled with the ink colour.
private struct FilterTile: View {
    let title: String
    let count: Int?
    let selected: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(verbatim: count.map(String.init) ?? "–")
                .font(.title2.weight(.semibold))
                .tracking(-0.7)
                .contentTransition(.numericText())
            Text(title)
                .font(.footnote)
                .opacity(selected ? 0.75 : 1)
                .foregroundStyle(selected ? Glass.onInk : Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(selected ? Glass.onInk : Color.brandText)
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 68, alignment: .topLeading)
        .background {
            if selected {
                RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Glass.ink)
            }
        }
        .modifier(UnselectedGlass(selected: selected))
        .contentShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
    }
}

private struct UnselectedGlass: ViewModifier {
    let selected: Bool

    func body(content: Content) -> some View {
        if selected { content } else { content.glassPanel(radius: 20) }
    }
}

/// One card (`.pc` of the artboard): the symbol well and the arrow badge,
/// the model's name, then the status beside its main reason or cell.
struct AssetCardView: View {
    let asset: TechnicianAsset
    let stale: Bool

    var body: some View {
        let status = AssetStatus(asset)
        let detail = AssetPresentation.detail(for: asset)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                IconWell(symbol: "shippingbox")
                Spacer()
                IconWell(symbol: "arrow.up.right", style: .badge)
            }
            // Names and codes entered by an administrator are never translated.
            Text(verbatim: asset.model.name.unbroken)
                .font(.title3.weight(.semibold))
                .tracking(-0.2)
                .foregroundStyle(Color.brandText)
                .fixedSize(horizontal: false, vertical: true)
            SplitRow(stackedSpacing: 8) {
                StatusChip(status: status, stale: stale)
            } trailing: {
                detailText(detail)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 16)
        .padding(.bottom, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel()
        .contentShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Self.spokenLabel(asset: asset, status: status, stale: stale, detail: detail))
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("asset.card.\(asset.assetCode)")
    }

    @ViewBuilder
    private func detailText(_ detail: CardDetail?) -> some View {
        if let detail {
            Text(detail.text)
                .font(.subheadline)
                .foregroundStyle(Glass.secondaryText)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// "Prêt, Multimètre 1, MM-001, Disponible dans la cellule A1" (handoff §3).
    static func spokenLabel(asset: TechnicianAsset, status: AssetStatus, stale: Bool, detail: CardDetail?) -> String {
        var parts = [StatusChip.spoken(status, stale: stale), asset.model.name, asset.assetCode]
        if let detail {
            parts.append(detail.text)
            if let guidance = detail.guidance { parts.append(guidance.replacingOccurrences(of: "\n", with: ", ")) }
        }
        return parts.joined(separator: ", ")
    }
}

private struct EmptyCatalog: View {
    let filtered: Bool
    let clear: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: filtered ? "magnifyingglass" : "shippingbox")
                .font(.largeTitle)
                .foregroundStyle(Glass.secondaryText)
                .accessibilityHidden(true)
            Text(filtered ? "Aucun équipement ne correspond." : "Aucun équipement n’est encore disponible.")
                .font(.headline)
                .foregroundStyle(Color.brandText)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("catalog.empty")
            if filtered {
                Button("Effacer les filtres", action: clear)
                    .buttonStyle(GlassButtonStyle(kind: .ghost))
                    .accessibilityIdentifier("catalog.clearFilters")
            }
        }
        .padding(.vertical, 40)
        .frame(maxWidth: .infinity)
        .onAppear {
            AccessibilityNotification.Announcement(filtered
                ? String(localized: "Aucun équipement ne correspond.")
                : String(localized: "Aucun équipement n’est encore disponible.")).post()
        }
    }
}
