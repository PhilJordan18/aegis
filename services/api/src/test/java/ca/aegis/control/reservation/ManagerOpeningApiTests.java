package ca.aegis.control.reservation;

import static ca.aegis.control.reservation.ReservationApiTests.expectProblem;
import static ca.aegis.control.reservation.ReservationApiTests.key;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.http.HttpHeaders.AUTHORIZATION;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.logging.LogLevel;
import org.springframework.boot.logging.LoggingSystem;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import com.jayway.jsonpath.JsonPath;

import ca.aegis.control.device.DeviceMessageIngestion.Outcome;
import ca.aegis.control.support.TestAccounts.TestAccount;

/**
 * ADR-021, document 09, section 16.3 (#277): the Manager's remote opening. The guards refuse without operation or
 * command and audit what reaches the service; an accepted opening is born AUTHORIZED with one command and no screen,
 * then the ordinary physical chain decides it by the outcome table of document 06, section 10.3.3, without ever
 * writing a reservation or a loan.
 */
@ExtendWith(OutputCaptureExtension.class)
class ManagerOpeningApiTests extends HubChallengeApiTest {

    static final String REASON = "Vérification après anomalie du retrait";

    @Autowired
    CheckoutConfirmation confirmation;

    @Autowired
    CheckoutAnomalyRecovery recovery;

    TestAccount manager;
    String managerToken;
    UUID compartment;
    String tag;
    UUID operation;
    Instant closedAt;

    @BeforeEach
    void manager() throws Exception {
        manager = accounts.admin();
        managerToken = accessToken(manager);
        compartment = jdbc.sql("""
                SELECT compartment_id FROM aegis.asset_placements WHERE asset_id = :asset AND removed_at IS NULL
                """).param("asset", asset).query(UUID.class).single();
        tag = tagOf(asset);
    }

    @Test
    void anAcceptedOpeningIsAuthorizedWithOneCommandNoScreenAndNoCustodyWrite() throws Exception {
        String key = key();
        String body = open(locker, compartment, managerToken, REASON, manager.password(), key)
                .andExpect(status().isAccepted())
                .andExpect(header().string("Retry-After", "1"))
                .andExpect(jsonPath("$.type").value("MANAGER_OPEN"))
                .andExpect(jsonPath("$.reason").value(REASON))
                .andExpect(jsonPath("$.status").value("AUTHORIZED"))
                .andExpect(jsonPath("$.userId").value(manager.id().toString()))
                .andExpect(jsonPath("$.user.id").value(manager.id().toString()))
                .andExpect(jsonPath("$.assetId").value(asset.toString()))
                .andExpect(jsonPath("$.asset.id").value(asset.toString()))
                .andExpect(jsonPath("$.lockerId").value(locker.toString()))
                .andExpect(jsonPath("$.compartmentId").value(compartment.toString()))
                .andExpect(jsonPath("$.reservationId").value(nullValue()))
                .andExpect(jsonPath("$.loanId").value(nullValue()))
                .andExpect(jsonPath("$.localAccessChallengeId").value(nullValue()))
                .andExpect(jsonPath("$.localProofValidatedAt").value(nullValue()))
                .andExpect(jsonPath("$.requiredAction").value("WAIT"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        operation = UUID.fromString(JsonPath.read(body, "$.id"));

        Map<String, Object> row = jdbc.sql("""
                SELECT asset_id, expected_asset_identifier_id, reason, authorized_at, expires_at,
                       local_proof_validated_at, reservation_id, loan_id
                FROM aegis.locker_operations WHERE id = :id
                """).param("id", operation).query().singleRow();
        assertEquals(asset, row.get("asset_id"));
        assertEquals(identifierOf(asset), row.get("expected_asset_identifier_id"));
        assertEquals(REASON, row.get("reason"));
        assertEquals(null, row.get("local_proof_validated_at"));
        assertEquals(Duration.ofSeconds(120), Duration.between(
                ((java.sql.Timestamp) row.get("authorized_at")).toInstant(),
                ((java.sql.Timestamp) row.get("expires_at")).toInstant()));
        assertEquals(1L, fixtures.count("""
                SELECT count(*) FROM aegis.command_outbox
                WHERE operation_id = :id AND status = 'PENDING' AND command_type = 'UNLOCK_COMPARTMENT'
                """, operation));
        assertEquals(0L, displayRows(operation));
        assertEquals(0L, fixtures.count("SELECT count(*) FROM aegis.local_access_challenges WHERE operation_id = :id",
                operation));
        assertEquals(1L, requests("ACCEPTED"));
        assertEquals(1L, fixtures.count("""
                SELECT count(*) FROM aegis.audit_events
                WHERE event_type = 'OPERATION_REQUESTED' AND subject_type = 'LOCKER_OPERATION' AND subject_id = :id
                  AND details ->> 'type' = 'MANAGER_OPEN'
                """, operation));

        // The same key and body replay the 202 without a new operation or command.
        open(locker, compartment, managerToken, REASON, manager.password(), key)
                .andExpect(status().isAccepted())
                .andExpect(header().string("Idempotency-Replayed", "true"))
                .andExpect(jsonPath("$.id").value(operation.toString()));
        assertEquals(1L, managerOpenings());
        assertEquals(1L, fixtures.count("SELECT count(*) FROM aegis.command_outbox WHERE operation_id = :id",
                operation));

        mvc.perform(get("/api/v1/admin/locker-operations/" + operation).header(AUTHORIZATION, bearer(managerToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("MANAGER_OPEN"))
                .andExpect(jsonPath("$.reason").value(REASON))
                .andExpect(jsonPath("$.asset.id").value(asset.toString()));
        // Another user's operation is not visible to a technician.
        mvc.perform(get("/api/v1/locker-operations/" + operation).header(AUTHORIZATION, bearer(token)))
                .andExpect(status().isNotFound());
        assertCustodyUntouched();
    }

    @Test
    void aTechnicianIsForbidden() throws Exception {
        expectProblem(open(locker, compartment, token, REASON, technician.password(), key()), 403, "FORBIDDEN");
        assertEquals(0L, managerOpenings());
        assertEquals(0L, fixtures.count("SELECT count(*) FROM aegis.command_outbox WHERE locker_id = :id", locker));
    }

    @Test
    void aWrongPasswordIsRefusedAuditedAndReleasesTheKey() throws Exception {
        String key = key();
        String wrong = "wrong-" + UUID.randomUUID();
        expectProblem(open(locker, compartment, managerToken, REASON, wrong, key), 400, "PASSWORD_CURRENT_INVALID")
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")));
        assertEquals(0L, managerOpenings());
        assertEquals(0L, fixtures.count("SELECT count(*) FROM aegis.command_outbox WHERE locker_id = :id", locker));
        assertRefusalAudited("PASSWORD_CURRENT_INVALID");
        assertEquals(0L, idempotencyRows());

        // The refusal was not kept with the key: the same key with the right password is decided again.
        open(locker, compartment, managerToken, REASON, manager.password(), key).andExpect(status().isAccepted())
                .andExpect(header().doesNotExist("Idempotency-Replayed"));
        assertEquals(1L, managerOpenings());

        // The password reaches neither the audit, nor the idempotency row, nor the operation.
        for (String secret : List.of(wrong, manager.password())) {
            assertEquals(0L, jdbc.sql("""
                    SELECT count(*) FROM aegis.audit_events
                    WHERE actor_user_id = :actor AND (details::text LIKE :secret OR coalesce(reason, '') LIKE :secret)
                    """).param("actor", manager.id()).param("secret", "%" + secret + "%").query(Long.class).single());
            assertEquals(0L, jdbc.sql("""
                    SELECT count(*) FROM aegis.rest_idempotency_keys
                    WHERE actor_user_id = :actor AND (coalesce(response_body::text, '') LIKE :secret
                                                     OR encode(request_hash, 'escape') LIKE :secret)
                    """).param("actor", manager.id()).param("secret", "%" + secret + "%").query(Long.class).single());
            assertEquals(0L, jdbc.sql("""
                    SELECT count(*) FROM aegis.locker_operations WHERE user_id = :actor AND reason LIKE :secret
                    """).param("actor", manager.id()).param("secret", "%" + secret + "%").query(Long.class).single());
        }
    }

    @Test
    void thePasswordNeverReachesTheLogsEvenAtTrace(CapturedOutput output) throws Exception {
        LoggingSystem logging = LoggingSystem.get(getClass().getClassLoader());
        List<String> loggers = List.of("org.springframework.web", "org.springframework.security", "ca.aegis.control");
        loggers.forEach(logger -> logging.setLogLevel(logger, LogLevel.TRACE));
        String wrong = "wrong-" + UUID.randomUUID();
        try {
            open(locker, compartment, managerToken, REASON, wrong, key()).andExpect(status().isBadRequest());
            open(locker, compartment, managerToken, "court", manager.password(), key())
                    .andExpect(status().isBadRequest());
            open(locker, compartment, managerToken, REASON, manager.password(), key())
                    .andExpect(status().isAccepted());
        } finally {
            loggers.forEach(logger -> logging.setLogLevel(logger, null));
        }
        org.assertj.core.api.Assertions.assertThat(output.getAll())
                .contains("ManagerOpeningRequest[<redacted>]")
                .doesNotContain(wrong, manager.password());
    }

    @Test
    void aMissingShortOrLongReasonOrAnEmptyPasswordIsAValidationError() throws Exception {
        Map<String, Object> missing = new LinkedHashMap<>();
        missing.put("currentPassword", manager.password());
        expectProblem(send(locker, compartment, managerToken, missing, key()), 400, "VALIDATION_ERROR")
                .andExpect(jsonPath("$.violations[0].field").value("reason"));
        for (String reason : List.of("   court   ", "         ", "x".repeat(501))) {
            expectProblem(open(locker, compartment, managerToken, reason, manager.password(), key()), 400,
                    "VALIDATION_ERROR")
                    .andExpect(jsonPath("$.violations[0].field").value("reason"));
        }
        expectProblem(open(locker, compartment, managerToken, REASON, "", key()), 400, "VALIDATION_ERROR")
                .andExpect(jsonPath("$.violations[0].field").value("currentPassword"));
        Map<String, Object> unknown = new LinkedHashMap<>();
        unknown.put("reason", REASON);
        unknown.put("currentPassword", manager.password());
        unknown.put("assetId", asset.toString());
        expectProblem(send(locker, compartment, managerToken, unknown, key()), 400, "VALIDATION_ERROR");
        // Ten characters once trimmed are enough; refused bodies never reached the service.
        assertEquals(0L, requests("REJECTED"));
        assertEquals(0L, managerOpenings());
        open(locker, compartment, managerToken, "  " + "x".repeat(10) + "  ", manager.password(), key())
                .andExpect(status().isAccepted());
    }

    @Test
    void anUnknownLockerOrACompartmentOfAnotherLockerIsNotFound() throws Exception {
        UUID otherLocker = fixtures.locker();
        UUID otherAsset = fixtures.assetAt(otherLocker, 1);
        expectProblem(open(UUID.randomUUID(), compartment, managerToken, REASON, manager.password(), key()), 404,
                "RESOURCE_NOT_FOUND");
        expectProblem(open(locker, compartmentOf(otherAsset), managerToken, REASON, manager.password(), key()), 404,
                "RESOURCE_NOT_FOUND");
        assertEquals(0L, managerOpenings());
        assertEquals(0L, requests("REJECTED"));
        archive(otherAsset);
    }

    @Test
    void anOfflineLockerIsRefusedWithoutOperation() throws Exception {
        UUID offline = fixtures.locker();
        UUID offlineAsset = fixtures.assetAt(offline, 1);
        expectProblem(open(offline, compartmentOf(offlineAsset), managerToken, REASON, manager.password(), key()), 503,
                "LOCKER_OFFLINE");
        assertEquals(0L, managerOpenings());
        assertRefusalAudited("LOCKER_OFFLINE");
        assertEquals(0L, idempotencyRows());
        archive(offlineAsset);
    }

    @Test
    void anyOperationInProgressOnTheLockerIsAConflict() throws Exception {
        UUID checkout = prepared();
        assertEquals("AWAITING_LOCAL_PROOF", fixtures.operationStatus(checkout));
        expectProblem(open(locker, emptyCell(), managerToken, REASON, manager.password(), key()), 409,
                "LOCKER_OPERATION_IN_PROGRESS");
        assertEquals(0L, managerOpenings());
        assertRefusalAudited("LOCKER_OPERATION_IN_PROGRESS");
        assertEquals("AWAITING_LOCAL_PROOF", fixtures.operationStatus(checkout));
    }

    @Test
    void openingsAreLimitedPerCompartmentAndPerManager() throws Exception {
        open(locker, compartment, managerToken, REASON, manager.password(), key()).andExpect(status().isAccepted());
        clock.advance(Duration.ofSeconds(5));
        expectProblem(open(locker, compartment, managerToken, REASON, manager.password(), key()), 429,
                "RATE_LIMITED")
                .andExpect(header().string("Retry-After", "25"));
        assertEquals(1L, managerOpenings());
        assertRefusalAudited("RATE_LIMITED");

        // Ten openings of another Manager's hour, on another locker: the oldest leaves the window in ten minutes.
        TestAccount busy = accounts.admin();
        UUID otherLocker = fixtures.locker();
        UUID otherAsset = fixtures.assetAt(otherLocker, 1);
        for (int i = 0; i < ManagerOpening.MANAGER_LIMIT; i++) {
            insertEndedOpening(busy.id(), compartmentOf(otherAsset), clock.instant().minus(Duration.ofMinutes(50))
                    .plusSeconds(i));
        }
        expectProblem(open(locker, emptyCell(), accessToken(busy), REASON, busy.password(), key()), 429,
                "RATE_LIMITED")
                .andExpect(header().string("Retry-After", "600"));
        archive(otherAsset);
    }

    // Outcome table of document 06, section 10.3.3.

    @Test
    void thePlacedAssetReadAgainConfirmsWithoutCustodyWrite() throws Exception {
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        assertEquals(Outcome.ACCEPTED, scan(Map.of(tag, 5)));

        assertEquals("CONFIRMED", fixtures.operationStatus(operation));
        assertEquals(0L, anomalies());
        assertEquals(1L, fixtures.count("""
                SELECT count(*) FROM aegis.audit_events WHERE operation_id = :id AND event_type = 'OPERATION_CONFIRMED'
                """, operation));
        assertEquals(0L, displayRows(operation));
        assertCustodyUntouched();
    }

    @Test
    void anEmptyCellReadEmptyConfirms() throws Exception {
        UUID empty = emptyCell();
        open(locker, empty, managerToken, REASON, manager.password(), key()).andExpect(status().isAccepted())
                .andExpect(jsonPath("$.assetId").value(nullValue()))
                .andExpect(jsonPath("$.asset").value(nullValue()));
        operation = latestOpening();
        compartment = empty;
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        scan(Map.of());

        assertEquals("CONFIRMED", fixtures.operationStatus(operation));
        assertEquals(0L, displayRows(operation));
        mvc.perform(get("/api/v1/admin/locker-operations/" + operation).header(AUTHORIZATION, bearer(managerToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assetId").value(nullValue()))
                .andExpect(jsonPath("$.asset").value(nullValue()))
                .andExpect(jsonPath("$.status").value("CONFIRMED"));
    }

    @Test
    void anUnknownTagInAnEmptyCellIsAnUnexpectedAsset() throws Exception {
        compartment = emptyCell();
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        scan(Map.of("E2-UNKNOWN-" + UUID.randomUUID(), 5));
        assertAnomaly("UNEXPECTED_ASSET_OBSERVED", null);
    }

    @Test
    void thePlacedAssetMissingAfterTheClosingIsAnAnomalyAtTheDeadline() throws Exception {
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        scan(Map.of());
        assertEquals("OBSERVATION_RECEIVED", fixtures.operationStatus(operation));

        clock.set(deadline());
        confirmation.run(1000);
        assertAnomaly("EXPECTED_ASSET_NOT_OBSERVED", asset);
    }

    @Test
    void anotherTagBesideThePlacedAssetIsAnUnexpectedAsset() throws Exception {
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        scan(Map.of(tag, 5, "E2-UNKNOWN-" + UUID.randomUUID(), 4));
        assertAnomaly("UNEXPECTED_ASSET_OBSERVED", asset);
    }

    @Test
    void theTagOfAnotherAssetOnLoanIsAnAssetPresentWithActiveLoan() throws Exception {
        UUID otherLocker = fixtures.locker();
        UUID lent = fixtures.asset(otherLocker);
        fixtures.loan(lent, technician.id(), START.minus(Duration.ofDays(1)));
        long loansBefore = fixtures.count("SELECT count(*) FROM aegis.loans WHERE asset_id = :id", lent);
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        scan(Map.of(tag, 5, tagOf(lent), 5));
        assertAnomaly("ASSET_PRESENT_WITH_ACTIVE_LOAN", asset);
        assertEquals(loansBefore, fixtures.count("SELECT count(*) FROM aegis.loans WHERE asset_id = :id", lent));
        assertEquals("ACTIVE", jdbc.sql("SELECT status FROM aegis.loans WHERE asset_id = :id").param("id", lent)
                .query(String.class).single());
        archive(lent);
    }

    @Test
    void thePlacedAssetItselfOnLoanReadInTheCellIsAnAssetPresentWithActiveLoan() throws Exception {
        fixtures.loan(asset, technician.id(), START.minus(Duration.ofDays(1)));
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        scan(Map.of(tag, 5));
        assertAnomaly("ASSET_PRESENT_WITH_ACTIVE_LOAN", asset);
        assertEquals("ACTIVE", jdbc.sql("SELECT status FROM aegis.loans WHERE asset_id = :id").param("id", asset)
                .query(String.class).single());
    }

    @Test
    void aDoorLeftOpenIsAnAnomalyAtTheDeadline() throws Exception {
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        clock.set(deadline());
        confirmation.run(1000);
        assertAnomaly("DOOR_NOT_CLOSED_BEFORE_EXPIRY", asset);
    }

    /** The anomaly of an opening clears like a checkout's: the asset seen again in its closed cell (06 §15.2). */
    @Test
    void anOpeningAnomalyIsResolvedByTheAssetSeenAgainInItsClosedCell() throws Exception {
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        clock.set(deadline());
        confirmation.run(1000);
        assertAnomaly("DOOR_NOT_CLOSED_BEFORE_EXPIRY", asset);
        // The hub resumes heartbeats before the closing, so the scan window follows that resumption.
        heartbeat("CONNECTED", "HEALTHY", "OPEN", "UNLOCKED");

        clock.advance(Duration.ofSeconds(1));
        Map<String, Object> closed = envelope("DOOR_CLOSED");
        closed.put("compartmentId", compartment.toString());
        closed.put("doorState", "CLOSED");
        assertEquals(Outcome.ACCEPTED, ingest(closed));
        heartbeat("CONNECTED", "HEALTHY", "CLOSED", "LOCKED");
        Instant started = clock.instant();
        clock.set(started.plusSeconds(3));
        Map<String, Object> scan = envelope("RFID_SCAN_COMPLETED");
        scan.put("compartmentId", compartment.toString());
        scan.put("windowStartedAt", started.toString());
        scan.put("windowEndedAt", clock.instant().toString());
        scan.put("readerStatus", "HEALTHY");
        scan.put("observedIdentifiers", List.of(Map.of("identifierType", "RFID_UHF", "identifierValue", tag, "readCount", 5)));
        assertEquals(Outcome.ACCEPTED, ingest(scan));
        recovery.run();

        assertEquals("RESOLVED", jdbc.sql("SELECT status FROM aegis.anomalies WHERE locker_operation_id = :id")
                .param("id", operation).query(String.class).single());
        assertCustodyUntouched();
    }

    @Test
    void noUsableScanIsAnAnomalyAtTheDeadline() throws Exception {
        opened(compartment);
        acknowledge();
        door("DOOR_OPENED");
        door("DOOR_CLOSED");
        clock.set(deadline());
        confirmation.run(1000);
        assertAnomaly("DEVICE_OFFLINE_DURING_OPERATION", asset);
    }

    @Test
    void aSafeHubRejectionFailsAtOnce() throws Exception {
        opened(compartment);
        clock.advance(Duration.ofSeconds(1));
        Map<String, Object> message = commandReport("COMMAND_REJECTED");
        message.put("reason", "DOOR_STATE_UNSAFE");
        assertEquals(Outcome.ACCEPTED, ingest(message));
        assertEquals("FAILED", fixtures.operationStatus(operation));
        assertEquals("COMMAND_REJECTED_DOOR_STATE_UNSAFE", failureReason());
        assertEquals(0L, anomalies());
        assertEquals(0L, displayRows(operation));
        assertCustodyUntouched();
    }

    @Test
    void aCommandNeverSentExpiresAndAnAcknowledgedCommandOnAClosedCellExpiresToo() throws Exception {
        opened(compartment);
        clock.set(deadline());
        confirmation.run(1000);
        assertEquals("EXPIRED", fixtures.operationStatus(operation));
        assertEquals("OPERATION_EXPIRED", failureReason());
        assertEquals(0L, displayRows(operation));

        // The hub's current boot reported before the authorization, so the door certainly stayed closed.
        clock.advance(Duration.ofSeconds(31));
        heartbeat("CONNECTED", "HEALTHY", "CLOSED", "LOCKED");
        opened(compartment);
        acknowledge();
        clock.set(deadline());
        heartbeat("CONNECTED", "HEALTHY", "CLOSED", "LOCKED");
        confirmation.run(1000);
        assertEquals("EXPIRED", fixtures.operationStatus(operation));
        assertEquals("OPERATION_EXPIRED", failureReason());
        assertEquals(0L, anomalies());
        assertCustodyUntouched();
    }

    private ResultActions open(UUID lockerId, UUID compartmentId, String bearerToken, String reason, String password,
            String key) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("reason", reason);
        body.put("currentPassword", password);
        return send(lockerId, compartmentId, bearerToken, body, key);
    }

    private ResultActions send(UUID lockerId, UUID compartmentId, String bearerToken, Map<String, Object> body,
            String key) throws Exception {
        return mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(
                        "/api/v1/admin/lockers/" + lockerId + "/compartments/" + compartmentId + "/manager-openings")
                .header(AUTHORIZATION, bearer(bearerToken)).header("Idempotency-Key", key)
                .contentType(MediaType.APPLICATION_JSON).content(jsonMapper.writeValueAsString(body)));
    }

    private void opened(UUID cell) throws Exception {
        String body = open(locker, cell, managerToken, REASON, manager.password(), key())
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        operation = UUID.fromString(JsonPath.read(body, "$.id"));
    }

    private UUID latestOpening() {
        return jdbc.sql("""
                SELECT id FROM aegis.locker_operations WHERE user_id = :user AND type = 'MANAGER_OPEN'
                ORDER BY created_at DESC LIMIT 1
                """).param("user", manager.id()).query(UUID.class).single();
    }

    /** A compartment of the test locker with no placement, reported by the hub. */
    private UUID emptyCell() {
        UUID cell = jdbc.sql("""
                INSERT INTO aegis.compartments (locker_id, code, local_address, hub_port)
                VALUES (:locker, :code, 200, 200)
                RETURNING id
                """).param("locker", locker).param("code", "EMPTY-" + UUID.randomUUID().toString().substring(0, 8))
                .query(UUID.class).single();
        heartbeat("CONNECTED", "HEALTHY", "CLOSED", "LOCKED");
        return cell;
    }

    private void insertEndedOpening(UUID managerId, UUID cell, Instant at) {
        jdbc.sql("""
                INSERT INTO aegis.locker_operations
                    (type, status, user_id, locker_id, compartment_id, reason, created_at, authorized_at, expires_at,
                     terminal_at, failure_reason)
                SELECT 'MANAGER_OPEN', 'FAILED', :user, c.locker_id, c.id, 'Ouverture de test passée', :at, :at,
                       :expires, :expires, 'COMMAND_REJECTED_DOOR_STATE_UNSAFE'
                FROM aegis.compartments c WHERE c.id = :cell
                """).param("user", managerId).param("cell", cell).param("at", ReservationFixtures.utc(at))
                .param("expires", ReservationFixtures.utc(at.plusSeconds(120))).update();
    }

    private void acknowledge() {
        clock.advance(Duration.ofSeconds(1));
        Map<String, Object> message = commandReport("COMMAND_ACKNOWLEDGED");
        message.put("result", "ACCEPTED");
        assertEquals(Outcome.ACCEPTED, ingest(message));
    }

    private Map<String, Object> commandReport(String type) {
        Map<String, Object> message = envelope(type);
        message.put("commandMessageId", jdbc.sql("SELECT message_id FROM aegis.command_outbox WHERE operation_id = :id")
                .param("id", operation).query(UUID.class).single().toString());
        message.put("operationId", operation.toString());
        message.put("compartmentId", compartment.toString());
        return message;
    }

    private void door(String type) {
        clock.advance(Duration.ofSeconds(1));
        Map<String, Object> message = envelope(type);
        message.put("operationId", operation.toString());
        message.put("compartmentId", compartment.toString());
        message.put("doorState", type.equals("DOOR_OPENED") ? "OPEN" : "CLOSED");
        assertEquals(Outcome.ACCEPTED, ingest(message));
        if (type.equals("DOOR_CLOSED")) {
            closedAt = clock.instant();
        }
    }

    /** A healthy 3-second window that starts at the last closing, reported at its end. */
    private Outcome scan(Map<String, Integer> reads) {
        clock.set(closedAt.plusSeconds(3));
        Map<String, Object> message = envelope("RFID_SCAN_COMPLETED");
        message.put("operationId", operation.toString());
        message.put("compartmentId", compartment.toString());
        message.put("windowStartedAt", closedAt.toString());
        message.put("windowEndedAt", clock.instant().toString());
        message.put("readerStatus", "HEALTHY");
        List<Map<String, Object>> identifiers = new ArrayList<>();
        reads.forEach((value, count) -> {
            Map<String, Object> identifier = new LinkedHashMap<>();
            identifier.put("identifierType", "RFID_UHF");
            identifier.put("identifierValue", value);
            identifier.put("readCount", count);
            identifiers.add(identifier);
        });
        message.put("observedIdentifiers", identifiers);
        return ingest(message);
    }

    private void assertAnomaly(String type, UUID anomalyAsset) {
        assertEquals("ANOMALY", fixtures.operationStatus(operation));
        assertEquals(type, failureReason());
        Map<String, Object> anomaly = jdbc.sql("""
                SELECT type, severity, status, asset_id, compartment_id FROM aegis.anomalies
                WHERE locker_operation_id = :id
                """).param("id", operation).query().singleRow();
        assertEquals(type, anomaly.get("type"));
        assertEquals("HIGH", anomaly.get("severity"));
        assertEquals("OPEN", anomaly.get("status"));
        assertEquals(anomalyAsset, anomaly.get("asset_id"));
        assertEquals(compartment, anomaly.get("compartment_id"));
        assertEquals(0L, fixtures.count("""
                SELECT count(*) FROM aegis.command_outbox WHERE operation_id = :id AND status = 'PENDING'
                """, operation));
        assertEquals(0L, displayRows(operation));
        assertCustodyUntouched();
    }

    /** No Manager opening writes a reservation or a loan: the technician's reservation stays as it was. */
    private void assertCustodyUntouched() {
        assertEquals("ACTIVE", fixtures.reservationStatus(reservation));
        assertEquals(0L, fixtures.count("""
                SELECT count(*) FROM aegis.loans l JOIN aegis.locker_operations o ON o.id = l.checkout_operation_id
                WHERE o.type = 'MANAGER_OPEN' AND o.user_id = :id
                """, manager.id()));
        assertEquals(0L, fixtures.count("""
                SELECT count(*) FROM aegis.audit_events
                WHERE operation_id = :id AND subject_type IN ('RESERVATION', 'LOAN')
                """, operation == null ? UUID.randomUUID() : operation));
    }

    private void assertRefusalAudited(String code) {
        assertEquals(1L, jdbc.sql("""
                SELECT count(*) FROM aegis.audit_events
                WHERE actor_user_id = :actor AND event_type = 'OPERATION_REQUESTED' AND subject_type = 'COMPARTMENT'
                  AND result = 'REJECTED' AND reason = :code AND operation_id IS NULL
                  AND details ->> 'type' = 'MANAGER_OPEN' AND details ->> 'reason' = :reason
                """).param("actor", manager.id()).param("code", code).param("reason", REASON)
                .query(Long.class).single());
    }

    private long requests(String result) {
        return jdbc.sql("""
                SELECT count(*) FROM aegis.audit_events
                WHERE actor_user_id = :actor AND event_type = 'OPERATION_REQUESTED' AND result = :result
                """).param("actor", manager.id()).param("result", result).query(Long.class).single();
    }

    private long managerOpenings() {
        return fixtures.count("""
                SELECT count(*) FROM aegis.locker_operations WHERE type = 'MANAGER_OPEN' AND user_id = :id
                """, manager.id());
    }

    private long idempotencyRows() {
        return fixtures.count("SELECT count(*) FROM aegis.rest_idempotency_keys WHERE actor_user_id = :id",
                manager.id());
    }

    private long displayRows(UUID operationId) {
        return fixtures.count("SELECT count(*) FROM aegis.hub_display_outbox WHERE operation_id = :id", operationId);
    }

    private long anomalies() {
        return fixtures.count("SELECT count(*) FROM aegis.anomalies WHERE locker_operation_id = :id", operation);
    }

    private String failureReason() {
        return jdbc.sql("SELECT failure_reason FROM aegis.locker_operations WHERE id = :id").param("id", operation)
                .query(String.class).single();
    }

    private Instant deadline() {
        return jdbc.sql("SELECT expires_at FROM aegis.locker_operations WHERE id = :id").param("id", operation)
                .query(OffsetDateTime.class).single().toInstant();
    }

    private UUID compartmentOf(UUID assetId) {
        return jdbc.sql("""
                SELECT compartment_id FROM aegis.asset_placements WHERE asset_id = :asset AND removed_at IS NULL
                """).param("asset", assetId).query(UUID.class).single();
    }

    private UUID identifierOf(UUID assetId) {
        return jdbc.sql("SELECT id FROM aegis.asset_identifiers WHERE asset_id = :asset AND active")
                .param("asset", assetId).query(UUID.class).single();
    }

    private String tagOf(UUID assetId) {
        return jdbc.sql("SELECT identifier_value FROM aegis.asset_identifiers WHERE asset_id = :asset AND active")
                .param("asset", assetId).query(String.class).single();
    }

    /** Keeps the extra assets out of the shared catalog, as the base class does for its own. */
    private void archive(UUID assetId) {
        jdbc.sql("UPDATE aegis.assets SET archived_at = :now, updated_at = :now WHERE id = :id")
                .param("now", ReservationFixtures.utc(clock.instant())).param("id", assetId).update();
    }
}
