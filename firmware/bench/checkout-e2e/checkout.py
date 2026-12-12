#!/usr/bin/env python3
"""Plays the iOS app's checkout calls against a real backend, for a bench test of the hub and cell
firmware (#42) without the app: reserve, prepare (QR on the CYD), authorize with the scanned QR,
then follow the operation until it ends (doc 09 §14.1, §15.1, §15.4, §15.5).

The QR is read optically, as the app would: paste the aegis://local-access link, or the path of a
photo of the CYD screen (drag the file into the terminal), decoded on this Mac by decode-qr.swift.
The challenge lives 60 s from its creation, so take the photo as soon as the QR shows.

Never prints the password or the QR token.

Usage, from the repository root:
  AEGIS_API_URL=https://<api host>/api/v1 python3 -I firmware/bench/checkout-e2e/checkout.py [ASSET_CODE]
Environment: AEGIS_API_URL (required), AEGIS_DEMO_TECHNICIAN_EMAIL (default technician@aegis.demo),
AEGIS_DEMO_TECHNICIAN_PASSWORD (asked without echo when unset; never printed).
ASSET_CODE defaults to AEG-DEMO-001. --return returns the technician's current loan instead. --list prints the catalog with each asset's readiness and
compartment, to find the asset placed in the bench hub's cell.
"""

import datetime
import getpass
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
if not os.environ.get("AEGIS_API_URL"):
    sys.exit("Set AEGIS_API_URL, e.g. https://<api host>/api/v1")
# python3 -I leaves the script directories out of sys.path; appended after the standard library.
sys.path.append(os.path.join(HERE, "..", "..", "..", "services", "api", "scripts"))
from aegis_http import API, send  # noqa: E402

TERMINAL = {"CONFIRMED", "FAILED", "EXPIRED", "ANOMALY"}
DECODER = os.path.join(tempfile.gettempdir(), "aegis-decode-qr")


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def stamp():
    return utc_now().strftime("%H:%M:%SZ")


def fail(step, status, payload):
    reasons = payload.get("reasons")
    sys.exit(f"{step}: {status} {payload.get('code') or payload.get('title') or ''}"
             f"{' ' + str(reasons) if reasons else ''}")


def build_decoder():
    """Compiled once ahead of the scan: the swift interpreter takes most of the 60 s window."""
    source = os.path.join(HERE, "decode-qr.swift")
    if os.path.exists(DECODER) and os.path.getmtime(DECODER) >= os.path.getmtime(source):
        return True
    print("Compiling the QR decoder (once)...")
    return subprocess.run(["swiftc", "-O", source, "-o", DECODER]).returncode == 0


def read_link(answer):
    answer = answer.strip().strip("'\"").replace("\\ ", " ")
    if answer.startswith("aegis://"):
        return answer
    if os.path.isfile(answer):
        result = subprocess.run([DECODER, answer], capture_output=True, text=True)
        if result.returncode == 0:
            return result.stdout.strip()
        print("  " + result.stderr.strip())
    else:
        print("  Neither an aegis:// link nor an existing file.")
    return None


def parse_link(link, operation):
    """The app's checks (doc 10 §27.1, doc 09 §15.5): the expected format, this operation, this locker."""
    url = urllib.parse.urlsplit(link)
    query = dict(urllib.parse.parse_qsl(url.query))
    if url.scheme != "aegis" or url.netloc != "local-access" or query.get("v") != "1":
        print("  Not an Aegis local access QR.")
        return None
    if query.get("operationId") != operation["id"] or query.get("lockerId") != operation["lockerId"]:
        print("  This QR belongs to another operation or locker.")
        return None
    if not query.get("challengeId") or not query.get("token"):
        print("  The QR lacks its challenge or token.")
        return None
    return {"challengeId": query["challengeId"], "token": query["token"]}


def reservation_for(token, asset):
    status, current = send("GET", "/me/reservation", token)
    if status == 200:
        if current["asset"]["id"] != asset["id"]:
            sys.exit(f"You already hold a reservation for {current['asset']['assetCode']}: cancel it first.")
        print(f"Reservation already active until {current['reservedUntil']}.")
        return current
    # The next quarter hour at least 20 minutes ahead, as the app proposes.
    until = utc_now() + datetime.timedelta(minutes=20)
    until = until.replace(second=0, microsecond=0) + datetime.timedelta(minutes=(-until.minute) % 15)
    body = {"assetId": asset["id"], "reservedUntil": until.strftime("%Y-%m-%dT%H:%M:%SZ")}
    status, created = send("POST", "/reservations", token, body, str(uuid.uuid4()))
    if status != 201:
        fail("Reservation refused", status, created)
    print(f"Reserved until {created['reservedUntil']}.")
    return created


def follow(token, operation_id, until_displayed=False, limit_s=240):
    """Reads the operation about once a second; prints each status change."""
    last = None
    deadline = time.monotonic() + limit_s
    while time.monotonic() < deadline:
        status, op = send("GET", f"/locker-operations/{operation_id}", token)
        if status != 200:
            fail("Operation read", status, op)
        if op["status"] != last:
            last = op["status"]
            print(f"  {stamp()} {last}" + (f" ({op['failureReason']})" if op.get("failureReason") else ""))
            if last == "AUTHORIZED":
                what = "put the asset back in" if op.get("type") == "RETURN" else "take the asset out"
                print(f"  -> The latch releases now: {what}, then close the door (the manual lever only if it stays locked).")
        if until_displayed and op.get("localProofDisplayedAt"):
            return op
        if last in TERMINAL:
            return op
        time.sleep(1)
    print("  Stopped following: no final state yet; the operation goes on server side.")
    return op


def list_assets(token):
    """Every asset of the technician's catalog with its readiness and where it is placed."""
    page_number = 0
    while True:
        status, page = send("GET", f"/assets?page={page_number}&size=50", token)
        if status != 200:
            fail("Catalog read", status, page)
        for a in page.get("items", []):
            p = a.get("placement") or {}
            r = a.get("readiness") or {}
            print(f"  {a['assetCode']:<16} {str(r.get('result')):<8} {','.join(r.get('reasons') or []):<28} "
                  f"{p.get('lockerCode') or '-'} / {p.get('compartmentCode') or '-'} {p.get('compartmentId') or ''}")
        page_number += 1
        if page_number >= page.get("totalPages", 1):
            return


def main():
    listing = len(sys.argv) > 1 and sys.argv[1] == "--list"
    returning = len(sys.argv) > 1 and sys.argv[1] == "--return"
    code = sys.argv[1] if len(sys.argv) > 1 and not (listing or returning) else "AEG-DEMO-001"
    print(f"API: {API}")
    if not build_decoder():
        print("No QR decoder: only a pasted aegis:// link will work.")
    email = os.environ.get("AEGIS_DEMO_TECHNICIAN_EMAIL", "technician@aegis.demo")
    password = os.environ.get("AEGIS_DEMO_TECHNICIAN_PASSWORD") or getpass.getpass(f"Password for {email}: ")
    status, session = send("POST", "/auth/login", body={"email": email, "password": password})
    del password
    if status != 200:
        fail("Login refused", status, session)
    token = session["accessToken"]
    if listing:
        list_assets(token)
        return
    if returning:
        status, loan = send("GET", "/me/loan", token)
        if status != 200:
            fail("No loan to return", status, loan)
        print(f"Loan {loan['id']} of {(loan.get('asset') or {}).get('assetCode')}: {loan['status']}, due {loan.get('dueAt')}")
        status, operation = send("POST", f"/loans/{loan['id']}/return", token, None, str(uuid.uuid4()))
        if status != 202:
            fail("Return preparation refused", status, operation)
        authorize_and_follow(token, operation)
        return

    status, page = send("GET", f"/assets?q={urllib.parse.quote(code)}&page=0&size=10", token)
    found = [a for a in page.get("items", []) if a["assetCode"] == code] if status == 200 else []
    if not found:
        sys.exit(f"{code} is not in your catalog.")
    asset = found[0]
    readiness = asset.get("readiness") or {}
    print(f"{code}: readiness {readiness.get('result')} {readiness.get('reasons') or ''}, "
          f"placement {(asset.get('placement') or {}).get('compartmentCode')}")

    reservation = reservation_for(token, asset)
    status, operation = send("POST", f"/reservations/{reservation['id']}/checkout", token, None, str(uuid.uuid4()))
    if status != 202:
        fail("Checkout preparation refused", status, operation)
    authorize_and_follow(token, operation)


def authorize_and_follow(token, operation):
    """Doc 09 §15.4 and §15.5, the same for a checkout and a return."""
    print(f"{stamp()} Prepared {operation['type']} operation {operation['id']}, QR valid until {operation['localProofExpiresAt']}.")
    print("Waiting for the hub to show the QR...")
    operation = follow(token, operation["id"], until_displayed=True, limit_s=60)
    if operation["status"] in TERMINAL or not operation.get("localProofDisplayedAt"):
        sys.exit("The QR was never shown on the CYD.")
    print(f"{stamp()} The QR is on the CYD. Paste its aegis:// link, or drag a photo of it here, then Enter.")

    while True:
        link = read_link(input("> "))
        proof = parse_link(link, operation) if link else None
        if proof is None:
            continue
        # A new key per attempt (doc 09 §15.5): a retried refusal must not replay the old answer.
        status, answer = send("POST", f"/locker-operations/{operation['id']}/authorize-local", token, proof,
                              str(uuid.uuid4()))
        del proof
        if status == 202:
            print(f"{stamp()} Authorized: the backend queued UNLOCK_COMPARTMENT.")
            break
        code_ = answer.get("code")
        print(f"  {status} {code_}")
        if code_ in ("LOCAL_PROOF_NOT_DISPLAYED", "LOCAL_PROOF_INVALID", "LOCAL_PROOF_MALFORMED",
                     "COMPARTMENT_STATE_UNSAFE", "DEVICE_UNAVAILABLE", "LOCKER_OFFLINE"):
            print("  Try again (same QR if it is still on screen).")
            continue
        sys.exit("The authorization ended the attempt; prepare again.")

    final = follow(token, operation["id"])
    print(f"Final: {final['status']}" + (f", reason {final['failureReason']}" if final.get("failureReason") else "")
          + (f", anomaly {final['anomalyId']}" if final.get("anomalyId") else ""))
    for field in ("authorizedAt", "commandSentAt", "acknowledgedAt", "doorOpenedAt", "observationReceivedAt",
                  "confirmedAt", "terminalAt"):
        print(f"  {field}: {final.get(field)}")
    if final.get("loanId"):
        status, loan = send("GET", f"/loans/{final['loanId']}", token)
        print(f"Loan: {status} {loan.get('status')} due {loan.get('dueAt')}")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nInterrupted; the operation goes on server side.")
