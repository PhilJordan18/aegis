-- ADR-021 (#277), document 08, section 4.6: the Manager opens a compartment remotely. A MANAGER_OPEN operation names
-- neither reservation nor loan, carries no local proof (born AUTHORIZED with local_proof_validated_at null) and keeps
-- the Manager's reason. asset_id and expected_asset_identifier_id snapshot the placed asset and its tag; they are null
-- only for MANAGER_OPEN, and stay required for CHECKOUT and RETURN through ck_locker_operations_asset.
-- Additive: every existing row is a CHECKOUT or RETURN that already satisfies the new constraints. No new audit type.
-- Recovery: a forward migration restoring NOT NULL and the V006 checks, once no MANAGER_OPEN row exists.

ALTER TABLE aegis.locker_operations
    ALTER COLUMN asset_id DROP NOT NULL,
    ALTER COLUMN expected_asset_identifier_id DROP NOT NULL,
    ADD COLUMN reason text NULL,
    DROP CONSTRAINT ck_locker_operations_type,
    DROP CONSTRAINT ck_locker_operations_source,
    DROP CONSTRAINT ck_locker_operations_local_proof;

ALTER TABLE aegis.locker_operations
    ADD CONSTRAINT ck_locker_operations_type
        CHECK (type IN ('CHECKOUT', 'RETURN', 'MANAGER_OPEN')),
    ADD CONSTRAINT ck_locker_operations_source
        CHECK (
            (type = 'CHECKOUT' AND reservation_id IS NOT NULL AND loan_id IS NULL)
            OR
            (type = 'RETURN' AND reservation_id IS NULL AND loan_id IS NOT NULL)
            OR
            (type = 'MANAGER_OPEN' AND reservation_id IS NULL AND loan_id IS NULL)
        ),
    -- An identifier without its asset would escape fk_locker_operations_expected_identifier (MATCH SIMPLE).
    ADD CONSTRAINT ck_locker_operations_asset
        CHECK (
            (type IN ('CHECKOUT', 'RETURN') AND asset_id IS NOT NULL AND expected_asset_identifier_id IS NOT NULL)
            OR
            (type = 'MANAGER_OPEN' AND (expected_asset_identifier_id IS NULL OR asset_id IS NOT NULL))
        ),
    ADD CONSTRAINT ck_locker_operations_reason
        CHECK (
            (type = 'MANAGER_OPEN') = (reason IS NOT NULL)
            AND (reason IS NULL OR char_length(btrim(reason)) BETWEEN 10 AND 500)
        ),
    ADD CONSTRAINT ck_locker_operations_local_proof
        CHECK (
            (
                type = 'MANAGER_OPEN'
                AND local_proof_validated_at IS NULL
                AND status NOT IN ('REQUESTED', 'AWAITING_LOCAL_PROOF')
                AND authorized_at IS NOT NULL
            )
            OR
            (
                type <> 'MANAGER_OPEN'
                AND (authorized_at IS NULL) = (local_proof_validated_at IS NULL)
                AND (authorized_at IS NULL OR local_proof_validated_at = authorized_at)
                AND (status NOT IN ('REQUESTED', 'AWAITING_LOCAL_PROOF') OR authorized_at IS NULL)
            )
        );
