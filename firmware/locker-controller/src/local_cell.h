#pragma once

// A cell wired straight onto the hub's own pins (bench: one board carries the UHF reader, the
// latch switch and the lock driver). It answers the hub's CellLink in memory with the same frames
// a remote cell sends over RS-485, so unlock, scan and heartbeat run the paths of a real cell.
// The sketch owns the pins: it samples the latch, feeds the reader's frames and drives the gate
// from gateOn(). Same answers as firmware/cell-controller/cell-controller.ino.

#include <cstddef>
#include <cstdint>
#include <cstring>

#include "cell_frame.h"
#include "cell_state.h"
#include "platform.h"

namespace aegis {

class LocalCell : public CellPort {
 public:
  LocalCell(uint8_t address, uint32_t pulseMs, Platform& platform, uint32_t bootId, uint8_t resetCode)
      : pulse(pulseMs), address_(address), platform_(platform), bootId_(bootId), resetCode_(resetCode) {}

  // The hub reads the answers queued by write().
  int read() override {
    if (outPos_ >= outLen_) return -1;
    return static_cast<unsigned char>(out_[outPos_++]);
  }

  // The hub's requests; each complete line is answered at once.
  void write(const char* data, size_t len) override {
    for (size_t i = 0; i < len; i++) {
      if (!in_.push(data[i])) continue;
      if (in_.overflowed) {
        in_.clearOverflow();
        continue;
      }
      answer(in_.buf);
    }
  }

  // Gate level to drive now; call it every loop.
  bool gateOn() { return pulse.update(platform_.nowMs()); }
  char doorState() const { return cell::doorFromLatch(latch.state()); }

  cell::LatchSwitch latch;
  cell::ReaderHealth reader;
  cell::ScanWindow scan;
  cell::LockPulse pulse;

 private:
  void answer(char* line) {
    if (!cellframe::unseal(line)) return;
    uint32_t seq;
    uint8_t index;
    char frame[cellframe::MAX_LINE];
    size_t n = 0;
    const uint32_t now = platform_.nowMs();
    if (cellframe::parseTagRequest(line, &seq, &index)) {
      const cellframe::Tag* tag = scan.tag(index);
      if (tag == nullptr) return;  // no such tag: the hub times out and asks again
      n = cellframe::encodeTag(seq, address_, index, *tag, frame, sizeof(frame));
    } else {
      bool isScan = cellframe::parseScan(line, &seq);
      bool isUnlock = !isScan && cellframe::parseUnlock(line, &seq);
      if (!isScan && !isUnlock && !cellframe::parsePing(line, &seq)) return;
      // A SCAN while a window runs keeps that window: the hub re-sends SCAN until it sees one running.
      if (isScan && scan.state() != cellframe::SCAN_RUNNING) scan.start(now);
      char pulseAnswer = cellframe::NOT_UNLOCK;
      if (isUnlock) pulseAnswer = pulse.start(now) ? cellframe::PULSE_STARTED : cellframe::PULSE_REFUSED;
      cellframe::Reply reply{seq,           address_,        bootId_,     resetCode_,
                             latch.state(), reader.status(), doorState(), pulseAnswer,
                             scan.state(),  scan.tagCount(), scan.reader()};
      n = cellframe::encodeReply(reply, frame, sizeof(frame));
    }
    if (outPos_ >= outLen_) outPos_ = outLen_ = 0;
    if (n == 0 || outLen_ + n > sizeof(out_)) return;  // the hub counts a miss and polls again
    memcpy(out_ + outLen_, frame, n);
    outLen_ += n;
  }

  const uint8_t address_;
  Platform& platform_;
  const uint32_t bootId_;
  const uint8_t resetCode_;
  cellframe::LineReader in_;
  char out_[2 * cellframe::MAX_LINE] = {};
  size_t outLen_ = 0;
  size_t outPos_ = 0;
};

}  // namespace aegis
