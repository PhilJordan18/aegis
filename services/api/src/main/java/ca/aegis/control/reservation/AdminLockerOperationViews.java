package ca.aegis.control.reservation;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.stereotype.Component;

import ca.aegis.control.asset.AssetSummary;
import ca.aegis.control.asset.ReservableAssets;
import ca.aegis.control.identity.UserSummaries;
import ca.aegis.control.identity.UserSummary;

/** Builds the {@link AdminLockerOperationView} of document 09, section 17, for the reads and the Manager opening. */
@Component
class AdminLockerOperationViews {

    private final LockerOperationReads operations;
    private final ReservableAssets assets;
    private final UserSummaries users;

    AdminLockerOperationViews(LockerOperationReads operations, ReservableAssets assets, UserSummaries users) {
        this.operations = operations;
        this.assets = assets;
        this.users = users;
    }

    /** One query per kind of summary for the whole page; only a MANAGER_OPEN of an empty cell has no asset. */
    List<AdminLockerOperationView> of(List<LockerOperationView> page) {
        Map<UUID, AssetSummary> summaries = assets.summaries(page.stream().map(LockerOperationView::assetId)
                .filter(Objects::nonNull).toList());
        Map<UUID, UserSummary> people = users.of(page.stream().map(LockerOperationView::userId).toList());
        Map<UUID, String> reasons = operations.reasons(page.stream().map(LockerOperationView::id).toList());
        return page.stream().map(operation -> AdminLockerOperationView.of(operation, reasons.get(operation.id()),
                people.get(operation.userId()),
                operation.assetId() == null ? null : summaries.get(operation.assetId()))).toList();
    }
}
