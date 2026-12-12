#include "cell_link.h"

#include <cstdio>

namespace aegis {

namespace {

bool due(uint32_t now, uint32_t deadline) { return static_cast<int32_t>(now - deadline) >= 0; }

}  // namespace

CellLink::CellLink(uint8_t expectedAddress, CellPort& port, Platform& platform)
    : expected_(expectedAddress), port_(port), platform_(platform) {}

const char* CellLink::connectionStatus() const {
  switch (status_) {
    case Status::Connected: return "CONNECTED";
    case Status::Disconnected: return "DISCONNECTED";
    case Status::Unknown: break;
  }
  return "UNKNOWN";
}

const char* CellLink::lockState() const {
  return cellframe::lockStateName(status_ == Status::Connected ? lock_ : cellframe::STATE_UNKNOWN);
}

const char* CellLink::readerStatus() const {
  return cellframe::readerStatusName(status_ == Status::Connected ? readerHealth_ : cellframe::STATE_UNKNOWN);
}

const char* CellLink::doorState() const {
  return cellframe::doorStateName(status_ == Status::Connected ? door_ : cellframe::STATE_UNKNOWN);
}

bool CellLink::takeDoorChange(bool* open) {
  if (!doorChanged_) return false;
  doorChanged_ = false;
  *open = door_ == cellframe::DOOR_OPEN;
  return true;
}

bool CellLink::requestUnlock() {
  if (status_ != Status::Connected || unlock_ == Unlock::Requested || unlock_ == Unlock::Sent) return false;
  unlock_ = Unlock::Requested;
  return true;
}

Actuation CellLink::unlockOutcome() {
  switch (unlock_) {
    case Unlock::Requested:
    case Unlock::Sent: return Actuation::Pending;
    case Unlock::Engaged: unlock_ = Unlock::Idle; return Actuation::Engaged;
    case Unlock::Failed:
    case Unlock::Idle: break;
  }
  unlock_ = Unlock::Idle;
  return Actuation::Failed;
}

bool CellLink::takeScan(ScanResult* out) {
  if (scan_ != Scan::Ready) return false;
  *out = result_;
  scan_ = Scan::Idle;
  return true;
}

void CellLink::set(Status status, const char* why) {
  if (status == status_) return;
  status_ = status;
  if (status != Status::Connected) {
    abandonScan("link lost");
    if (unlock_ == Unlock::Requested || unlock_ == Unlock::Sent) unlock_ = Unlock::Failed;
    door_ = cellframe::STATE_UNKNOWN;  // a door seen again after the link returns is not a movement
    doorChanged_ = false;
  }
  char line[96];
  snprintf(line, sizeof(line), "cell %u: %s (%s)", expected_, connectionStatus(), why);
  platform_.log(line);
}

void CellLink::abandonScan(const char* why) {
  if (scan_ == Scan::Idle || scan_ == Scan::Ready) return;
  scan_ = Scan::Idle;
  char line[96];
  snprintf(line, sizeof(line), "cell %u: scan abandoned (%s)", expected_, why);
  platform_.log(line);
}

void CellLink::trackScan(const cellframe::Reply& reply) {
  const uint32_t now = platform_.nowMs();
  switch (scan_) {
    case Scan::Requested:
      // The SCAN itself was answered: a running window started at the SCAN, never an older one.
      if (sentKind_ == 'S' && reply.scan == cellframe::SCAN_RUNNING) {
        scan_ = Scan::Running;
        result_ = ScanResult{};
        result_.startedMs = sentMs_;
        result_.afterDoorClose = scanAfterClose_;
      }
      break;
    case Scan::Running:
      if (reply.scan == cellframe::SCAN_DONE) {
        result_.endedMs = now;
        result_.reader = reply.scanReader;
        result_.tagCount = reply.tagCount;
        fetchIndex_ = 0;
        scan_ = reply.tagCount == 0 ? Scan::Ready : Scan::Fetching;
      } else if (reply.scan == cellframe::SCAN_NONE) {
        abandonScan("cell lost its window");
      } else if (due(now, result_.startedMs + CELL_SCAN_GIVE_UP_MS)) {
        abandonScan("window too long");
      }
      break;
    case Scan::Fetching:
      if (reply.scan != cellframe::SCAN_DONE) abandonScan("cell lost its window");
      break;
    case Scan::Idle:
    case Scan::Ready:
      break;
  }
}

void CellLink::onReply(const cellframe::Reply& reply) {
  waiting_ = false;
  if (reply.cellAddress != expected_) {
    // Another cell answers on this port: its door and lock must never be reported as ours.
    if (wrongAddressLogged_ != reply.cellAddress) {
      char line[96];
      snprintf(line, sizeof(line), "cell %u: port answered by cell address %u, check the cable", expected_,
               reply.cellAddress);
      platform_.log(line);
      wrongAddressLogged_ = reply.cellAddress;
    }
    misses_ = CELL_ABSENT_AFTER_MISSES;
    set(Status::Disconnected, "wrong cell on this port");
    return;
  }
  wrongAddressLogged_ = -1;
  misses_ = 0;
  if (bootKnown_ && reply.bootId != bootId_) {
    char line[96];
    snprintf(line, sizeof(line), "cell %u: restarted, reset code %u", expected_, reply.resetCode);
    platform_.log(line);
    abandonScan("cell restarted");
  }
  bootKnown_ = true;
  bootId_ = reply.bootId;
  if (reply.lock != lock_ || reply.reader != readerHealth_ || reply.door != door_) {
    char line[96];
    snprintf(line, sizeof(line), "cell %u: lock %s, door %s, reader %s", expected_,
             cellframe::lockStateName(reply.lock), cellframe::doorStateName(reply.door),
             cellframe::readerStatusName(reply.reader));
    platform_.log(line);
  }
  if (sentKind_ == 'U' && unlock_ == Unlock::Sent) {
    unlock_ = reply.pulse == cellframe::PULSE_STARTED ? Unlock::Engaged : Unlock::Failed;
  }
  const bool known = door_ != cellframe::STATE_UNKNOWN && reply.door != cellframe::STATE_UNKNOWN;
  if (known && reply.door != door_) {
    doorChanged_ = true;
    if (reply.door == cellframe::DOOR_CLOSED) doorClosed_ = true;
  }
  door_ = reply.door;
  lock_ = reply.lock;
  readerHealth_ = reply.reader;
  set(Status::Connected, "answered");
  trackScan(reply);
}

void CellLink::onTag(uint8_t index, const cellframe::Tag& tag) {
  waiting_ = false;
  misses_ = 0;
  if (scan_ != Scan::Fetching || index != fetchIndex_) return;
  result_.tags[fetchIndex_++] = tag;
  if (fetchIndex_ >= result_.tagCount) scan_ = Scan::Ready;
}

void CellLink::onMiss() {
  waiting_ = false;
  if (sentKind_ == 'U' && unlock_ == Unlock::Sent) unlock_ = Unlock::Failed;
  if (++misses_ >= CELL_ABSENT_AFTER_MISSES) set(Status::Disconnected, "no valid answer");
}

void CellLink::readPort() {
  int byte;
  while ((byte = port_.read()) >= 0) {
    if (!reader_.push(static_cast<char>(byte))) continue;
    if (reader_.overflowed) {
      reader_.clearOverflow();
      continue;
    }
    // A corrupted frame is dropped; the poll then times out and counts as a miss.
    if (!cellframe::unseal(reader_.buf)) continue;
    uint32_t seq;
    uint8_t index, address;
    if (cellframe::parsePing(reader_.buf, &seq) || cellframe::parseScan(reader_.buf, &seq) ||
        cellframe::parseUnlock(reader_.buf, &seq) || cellframe::parseTagRequest(reader_.buf, &seq, &index)) {
      continue;  // our own request echoed by the transceiver
    }
    // An answer to an earlier poll never counts. The current one is read before the timeout
    // is checked, so a main loop briefly held by an MQTT publish does not turn it into a miss.
    cellframe::Reply reply;
    if (cellframe::parseReply(reader_.buf, &reply)) {
      if (waiting_ && reply.seq == seq_ && sentKind_ != 'T') onReply(reply);
      continue;
    }
    cellframe::Tag tag;
    if (cellframe::parseTag(reader_.buf, &seq, &address, &index, &tag) && waiting_ && seq == seq_ &&
        sentKind_ == 'T' && address == expected_) {
      onTag(index, tag);
    }
  }
}

void CellLink::sendPoll(uint32_t now) {
  if (status_ == Status::Connected && scan_ == Scan::Idle &&
      (doorClosed_ || !scanEver_ || due(now, lastScanMs_ + CELL_SCAN_INTERVAL_MS))) {
    scan_ = Scan::Requested;
    scanEver_ = true;
    scanAfterClose_ = doorClosed_;
    doorClosed_ = false;
    lastScanMs_ = now;
  }
  char frame[cellframe::MAX_LINE];
  size_t n;
  ++seq_;
  // An UNLOCK goes first: it never waits behind a scan window.
  if (unlock_ == Unlock::Requested) {
    sentKind_ = 'U';
    unlock_ = Unlock::Sent;
    n = cellframe::encodeUnlock(seq_, frame, sizeof(frame));
  } else if (scan_ == Scan::Requested) {
    sentKind_ = 'S';
    n = cellframe::encodeScan(seq_, frame, sizeof(frame));
  } else if (scan_ == Scan::Fetching) {
    sentKind_ = 'T';
    n = cellframe::encodeTagRequest(seq_, fetchIndex_, frame, sizeof(frame));
  } else {
    sentKind_ = 'P';
    n = cellframe::encodePing(seq_, frame, sizeof(frame));
  }
  port_.write(frame, n);
  waiting_ = true;
  sentMs_ = now;
  nextPollMs_ = now + CELL_POLL_INTERVAL_MS;
}

void CellLink::loop() {
  const uint32_t now = platform_.nowMs();
  readPort();

  if (waiting_ && due(now, sentMs_ + CELL_REPLY_TIMEOUT_MS)) onMiss();

  if (!waiting_ && (!started_ || due(now, nextPollMs_))) {
    started_ = true;
    sendPoll(now);
  }
}

}  // namespace aegis
