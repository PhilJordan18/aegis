package ca.aegis.control.reservation;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import ca.aegis.control.audit.AuditEvent;
import ca.aegis.control.audit.AuditEventType;
import ca.aegis.control.audit.AuditResult;
import ca.aegis.control.audit.AuditSubjectType;
import ca.aegis.control.audit.AuditTrail;
import ca.aegis.control.command.CommandOutbox;
import ca.aegis.control.device.ConnectionStatus;
import ca.aegis.control.device.LockerAvailability;
import ca.aegis.control.identity.AccountStatus;
import ca.aegis.control.identity.CurrentAccount;
import ca.aegis.control.identity.CurrentPasswordCheck;
import ca.aegis.control.identity.Role;
import ca.aegis.control.shared.web.ApiError;
import ca.aegis.control.shared.web.ResourceNotFoundException;

/**
 * ADR-021, document 06, section 6.7; document 09, section 16.3: the Manager opens one compartment remotely. The
 * operation is born {@code AUTHORIZED} without reservation, loan or local proof, snapshots the asset placed in the
 * compartment, and queues its single {@code UNLOCK_COMPARTMENT}; its physical outcome follows the ordinary chain
 * ({@link CheckoutConfirmation}) and never writes a reservation or a loan.
 *
 * <p>A refusal that reaches the guards after the account lock is returned, not thrown, so that its audit commits;
 * the controller releases the idempotency key with it. An unknown locker or compartment is thrown and audited nowhere.
 * Operating hours, open anomalies, readiness and the cell's projected state are deliberately not checked: the hub
 * refuses an unsafe opening and its safe rejection ends the operation.
 */
@Service
class ManagerOpening {

    /** ADR-021: one Manager opening per compartment every 30 seconds. */
    static final Duration COMPARTMENT_INTERVAL = Duration.ofSeconds(30);
    /** ADR-021: ten Manager openings per Manager in a sliding hour. */
    static final Duration MANAGER_WINDOW = Duration.ofHours(1);
    static final int MANAGER_LIMIT = 10;

    sealed interface Outcome {
    }

    record Opened(AdminLockerOperationView operation) implements Outcome {
    }

    /** A committed refusal; {@code retryAfterSeconds} is positive for {@code RATE_LIMITED} only. */
    record Refused(ApiError error, long retryAfterSeconds) implements Outcome {
    }

    private record Placed(UUID assetId, UUID identifierId) {
    }

    private final JdbcClient jdbc;
    private final ReservationRepository users;
    private final PreparationRepository preparation;
    private final CurrentPasswordCheck passwords;
    private final LockerAvailability availability;
    private final CommandOutbox commands;
    private final LockerOperationReads reads;
    private final AdminLockerOperationViews views;
    private final AuditTrail audit;
    private final Clock clock;

    ManagerOpening(JdbcClient jdbc, ReservationRepository users, PreparationRepository preparation,
            CurrentPasswordCheck passwords, LockerAvailability availability, CommandOutbox commands,
            LockerOperationReads reads, AdminLockerOperationViews views, AuditTrail audit, Clock clock) {
        this.jdbc = jdbc;
        this.users = users;
        this.preparation = preparation;
        this.passwords = passwords;
        this.availability = availability;
        this.commands = commands;
        this.reads = reads;
        this.views = views;
        this.audit = audit;
        this.clock = clock;
    }

    /** Joins the transaction of the idempotency key. {@code password} is compared, never kept. */
    @Transactional(propagation = Propagation.MANDATORY)
    Outcome open(CurrentAccount manager, UUID lockerId, UUID compartmentId, String reason, String password) {
        // Lock order of document 08, section 7.1: user, locker, compartment, operation. The user lock also serializes
        // the per-Manager limit; the locker lock the per-compartment limit and the per-locker operation guard.
        users.lockUser(manager.id())
                .filter(found -> found.status() == AccountStatus.ACTIVE && found.role() == Role.ADMIN)
                .orElseThrow(() -> new ReservationRefusedException(ApiError.FORBIDDEN));
        CurrentPasswordCheck.Verdict check = passwords.verify(manager, password);
        Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        if (check.outcome() == CurrentPasswordCheck.Outcome.RATE_LIMITED) {
            return refused(manager, lockerId, compartmentId, reason, ApiError.RATE_LIMITED,
                    check.retryAfterSeconds(), now);
        }
        if (check.outcome() != CurrentPasswordCheck.Outcome.VALID) {
            return refused(manager, lockerId, compartmentId, reason, ApiError.PASSWORD_CURRENT_INVALID, 0, now);
        }
        if (!preparation.lockLocker(lockerId) || !lockCompartment(lockerId, compartmentId)) {
            throw new ResourceNotFoundException();
        }
        Optional<Instant> retryAt = compartmentRetryAt(compartmentId, now)
                .or(() -> managerRetryAt(manager.id(), now));
        if (retryAt.isPresent()) {
            long seconds = (Duration.between(now, retryAt.get()).toMillis() + 999) / 1000;
            return refused(manager, lockerId, compartmentId, reason, ApiError.RATE_LIMITED, Math.max(1, seconds),
                    now);
        }
        if (availability.of(lockerId, now).status() != ConnectionStatus.ONLINE) {
            return refused(manager, lockerId, compartmentId, reason, ApiError.LOCKER_OFFLINE, 0, now);
        }
        if (preparation.hasOpenOperation(lockerId)) {
            return refused(manager, lockerId, compartmentId, reason, ApiError.LOCKER_OPERATION_IN_PROGRESS, 0, now);
        }

        Placed placed = placed(compartmentId).orElse(new Placed(null, null));
        UUID operationId;
        try {
            operationId = insert(manager.id(), placed, lockerId, compartmentId, reason, now);
        } catch (DataIntegrityViolationException violation) {
            // Unreachable under the locker lock; the per-locker index stays the final guard.
            throw ChallengeIssuer.translate(violation);
        }
        commands.enqueueUnlock(operationId, now);
        Map<String, Object> details = details(lockerId, compartmentId, reason);
        details.put("assetId", placed.assetId());
        details.put("status", LockerOperationStatus.AUTHORIZED.name());
        audit.record(new AuditEvent(AuditEventType.OPERATION_REQUESTED, manager.id(),
                AuditSubjectType.LOCKER_OPERATION, operationId, operationId, null, null, AuditResult.ACCEPTED, null,
                details, now));
        return new Opened(views.of(List.of(reads.find(operationId).orElseThrow())).getFirst());
    }

    private Refused refused(CurrentAccount manager, UUID lockerId, UUID compartmentId, String reason, ApiError error,
            long retryAfterSeconds, Instant now) {
        audit.record(new AuditEvent(AuditEventType.OPERATION_REQUESTED, manager.id(), AuditSubjectType.COMPARTMENT,
                compartmentId, null, null, null, AuditResult.REJECTED, error.name(),
                details(lockerId, compartmentId, reason), now));
        return new Refused(error, retryAfterSeconds);
    }

    /** The reason is kept as typed; {@code AuditDetailsFilter} never exposes it. */
    private static Map<String, Object> details(UUID lockerId, UUID compartmentId, String reason) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("type", LockerOperationType.MANAGER_OPEN.name());
        details.put("lockerId", lockerId);
        details.put("compartmentId", compartmentId);
        details.put("reason", reason);
        return details;
    }

    /** {@code FOR SHARE}: a placement change of this compartment waits for this decision, or this one for it. */
    private boolean lockCompartment(UUID lockerId, UUID compartmentId) {
        return jdbc.sql("SELECT id FROM aegis.compartments WHERE id = :id AND locker_id = :locker FOR SHARE")
                .param("id", compartmentId).param("locker", lockerId).query(UUID.class).optional().isPresent();
    }

    /** The asset placed in the compartment now and its active UHF identifier, if it has one (ADR-021). */
    private Optional<Placed> placed(UUID compartmentId) {
        return jdbc.sql("""
                SELECT p.asset_id,
                       (SELECT i.id FROM aegis.asset_identifiers i
                        WHERE i.asset_id = p.asset_id AND i.active AND i.identifier_type = 'RFID_UHF') AS identifier_id
                FROM aegis.asset_placements p
                WHERE p.compartment_id = :compartment AND p.removed_at IS NULL
                """).param("compartment", compartmentId)
                .query((row, number) -> new Placed(row.getObject("asset_id", UUID.class),
                        row.getObject("identifier_id", UUID.class)))
                .optional();
    }

    /** Counted on the MANAGER_OPEN rows already created, whatever their outcome; a replay creates none. */
    private Optional<Instant> compartmentRetryAt(UUID compartmentId, Instant now) {
        return jdbc.sql("""
                SELECT created_at FROM aegis.locker_operations
                WHERE type = 'MANAGER_OPEN' AND compartment_id = :compartment AND created_at > :since
                ORDER BY created_at DESC
                LIMIT 1
                """).param("compartment", compartmentId).param("since", utc(now.minus(COMPARTMENT_INTERVAL)))
                .query(OffsetDateTime.class).optional()
                .map(latest -> latest.toInstant().plus(COMPARTMENT_INTERVAL));
    }

    /** The tenth most recent opening of the hour leaves the window first. */
    private Optional<Instant> managerRetryAt(UUID managerId, Instant now) {
        List<OffsetDateTime> recent = jdbc.sql("""
                SELECT created_at FROM aegis.locker_operations
                WHERE type = 'MANAGER_OPEN' AND user_id = :user AND created_at > :since
                ORDER BY created_at DESC
                LIMIT :limit
                """).param("user", managerId).param("since", utc(now.minus(MANAGER_WINDOW)))
                .param("limit", MANAGER_LIMIT).query(OffsetDateTime.class).list();
        return recent.size() < MANAGER_LIMIT ? Optional.empty()
                : Optional.of(recent.getLast().toInstant().plus(MANAGER_WINDOW));
    }

    private UUID insert(UUID managerId, Placed placed, UUID lockerId, UUID compartmentId, String reason,
            Instant now) {
        return jdbc.sql("""
                INSERT INTO aegis.locker_operations
                    (type, status, user_id, asset_id, locker_id, compartment_id, expected_asset_identifier_id, reason,
                     created_at, authorized_at, expires_at)
                VALUES ('MANAGER_OPEN', 'AUTHORIZED', :user, :asset, :locker, :compartment, :identifier, :reason,
                        :now, :now, :expires)
                RETURNING id
                """)
                .param("user", managerId)
                .param("asset", placed.assetId())
                .param("locker", lockerId)
                .param("compartment", compartmentId)
                .param("identifier", placed.identifierId())
                .param("reason", reason)
                .param("now", utc(now))
                .param("expires", utc(now.plus(LocalAuthorization.PHYSICAL_WINDOW)))
                .query(UUID.class).single();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
