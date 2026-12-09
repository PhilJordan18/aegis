import Foundation
import Testing
@testable import AegisMobile

/// The counts of the V3 filter tiles (#267): one `GET /assets` of size 1 per
/// filter, its `totalItems` read as the count. No new endpoint.
@MainActor
struct CatalogCountTests {
    let session = StubSessionAccess()

    @Test func readsOneCountPerFilterForTheAppliedSearch() async {
        let service = CountingCatalogService(totals: [.all: 12, .ready: 7, .blocked: 3, .needsChecking: 2])
        let model = CatalogViewModel(service: service, session: session)
        model.searchText = "fluke"
        model.submitSearch()

        await model.loadCounts()

        #expect(model.count(.all) == 12)
        #expect(model.count(.ready) == 7)
        #expect(model.count(.blocked) == 3)
        #expect(model.count(.needsChecking) == 2)
        let queries = service.queries
        #expect(queries.count == ReadinessFilter.allCases.count)
        #expect(Set(queries.map(\.readiness)) == Set(ReadinessFilter.allCases))
        #expect(queries.allSatisfy { $0.size == 1 && $0.page == 0 && $0.search == "fluke" })
    }

    /// A failed count is unknown, shown as « – », never as zero.
    @Test func aFailedCountStaysUnknown() async {
        let service = CountingCatalogService(totals: [.all: 12, .ready: 7, .needsChecking: 2], failing: [.blocked])
        let model = CatalogViewModel(service: service, session: session)

        await model.loadCounts()

        #expect(model.count(.all) == 12)
        #expect(model.count(.blocked) == nil)
    }

    /// The counts belong to one search: another search hides them until its
    /// own counts arrive.
    @Test func countsOfAnotherSearchAreNotShown() async {
        let service = CountingCatalogService(totals: [.all: 12, .ready: 7, .blocked: 3, .needsChecking: 2])
        let model = CatalogViewModel(service: service, session: session)
        await model.loadCounts()
        #expect(model.count(.ready) == 7)

        model.searchText = "pince"
        model.submitSearch()

        #expect(model.count(.ready) == nil)
        #expect(model.count(.all) == nil)
    }
}

/// Answers each read with the total of its readiness filter.
final class CountingCatalogService: AssetCatalogService, @unchecked Sendable {
    private let lock = NSLock()
    private let totals: [ReadinessFilter: Int]
    private let failing: Set<ReadinessFilter>
    private var _queries: [AssetQuery] = []

    init(totals: [ReadinessFilter: Int], failing: Set<ReadinessFilter> = []) {
        self.totals = totals
        self.failing = failing
    }

    var queries: [AssetQuery] { lock.withLock { _queries } }

    func assets(_ query: AssetQuery, bearer token: String) async throws(APIError) -> AssetPage {
        lock.withLock { _queries.append(query) }
        if failing.contains(query.readiness) { throw .unreachable(.notConnectedToInternet) }
        let total = totals[query.readiness] ?? 0
        return AssetPage(items: [], page: 0, size: query.size, totalItems: total, totalPages: total == 0 ? 0 : total)
    }

    func asset(id: UUID, bearer token: String) async throws(APIError) -> TechnicianAsset {
        throw .invalidResponse
    }
}
