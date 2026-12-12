#pragma once

#include <cstddef>
#include <cstdint>

#include "cell_link.h"
#include "command_inbox.h"
#include "display_inbox.h"
#include "hub_config.h"
#include "hub_messages.h"
#include "platform.h"

namespace aegis {

constexpr size_t MAX_COMPARTMENTS = 4;

// Lock actuation of the cell at an address (FW-03). start() runs only once the command is
// persisted EXECUTING (doc 10 §9.1, §16.1); poll() is then called until it leaves Pending.
class Actuator {
 public:
  virtual ~Actuator() = default;
  virtual bool start(int cellAddress) = 0;  // false: nothing was sent to the cell
  virtual Actuation poll(int cellAddress) = 0;
};
// What the hub knows of the cell at one address, as doc 10 §14 values.
struct CellObservation {
  const char* connectionStatus;  // CONNECTED, DISCONNECTED or UNKNOWN
  const char* readerStatus;      // HEALTHY, FAULTED or UNKNOWN
  const char* lockState;         // LOCKED, UNLOCKED or UNKNOWN
  const char* doorState;         // OPEN, CLOSED or UNKNOWN
};
using CellStatusSource = CellObservation (*)(int cellAddress);

// Connection lifecycle of the hub toward the broker (doc 10 §7, §13.1, §14, §15, §18):
// a fresh Last Will and connectionId before every attempt, ONLINE, then DEVICE_RESTARTED
// once per boot, then a heartbeat now and every 10 s, and a backoff between attempts.
// Once online it subscribes to its commands topic. A command that passes the inbound checks of
// CommandInbox, finds its cell connected with its door closed and no other actuation pending is
// journaled EXECUTING, then actuated; the cell's answer gives COMMAND_ACKNOWLEDGED or
// LOCK_ACTUATION_FAILED. Each `display` message goes to its DisplayInbox.
class HubLink {
 public:
  enum class State { NotStarted, Halted, WaitingForNetwork, Connecting, Online, Backoff };

  HubLink(const HubConfig& config, Transport& transport, Platform& platform);

  // Persists the boot counter before anything is published. False leaves the hub
  // offline rather than reusing a counter value (doc 10 §8.1).
  bool begin();
  // Call often from the main loop; it never blocks.
  void loop();
  State state() const { return state_; }
  // Without an actuator no command is ever acted on: each one is rejected INTERNAL_DEVICE_ERROR.
  void onCommand(Actuator* actuator) { actuator_ = actuator; }
  // Without a source every cell is reported UNKNOWN in every field.
  void cellStatus(CellStatusSource source) { cellStatus_ = source; }
  // Publishes a finished scan of the cell at `cellAddress` as RFID_SCAN_COMPLETED. It carries the
  // cell's operation (see publishDoor) only when the door closing asked for it (§12.1); otherwise
  // it has no operationId (§20). False when the hub is not online, the cell is not configured or
  // the payload does not fit; the scan is then dropped, never queued: a missing scan proves nothing.
  bool publishScan(int cellAddress, const ScanResult& scan);
  // Publishes DOOR_OPENED or DOOR_CLOSED of the cell at `cellAddress` (§11.1). From its accepted
  // UNLOCK until that command's expiresAt, the cell's events carry its operationId, so the backend
  // can chain them to the operation (doc 06 §10.3); outside that window they carry none.
  // shortcut: dropped, not queued, while offline (§18 asks for a local queue); a lost door event
  // leaves the operation to its deadline. Add the queue with the offline event buffer.
  bool publishDoor(int cellAddress, bool open);
  // Subscribes to `display` and hands it to `inbox` (doc 10 §27). Without one, `display` is not read.
  void display(DisplayInbox* inbox) { display_ = inbox; }
  const char* deviceSessionId() const { return deviceSessionId_; }

 private:
  struct EnvelopeBuf {
    char messageId[UUID_LEN];
    char timestamp[INSTANT_LEN];
    Envelope env;
  };

  void fill(EnvelopeBuf* buf);
  void startConnect(uint32_t now);
  void onConnected(uint32_t now);
  void scheduleReconnect(uint32_t now);
  void tryPublishRestarted();
  void publishHeartbeat(uint32_t now);
  void handleInbound();
  void handleDisplay(uint32_t now);
  void answerDisplay(const DisplayResult& r, uint32_t now);
  void connectionLost();
  void execute(const Command& command);
  void settle(Actuation outcome);
  int addressOf(const char* compartmentId) const;
  int indexOf(int cellAddress) const;
  CellObservation observe(int cellAddress) const;
  const char* activeOperation(size_t index) const;
  void publishAck(const char* commandMessageId, const char* operationId, const char* compartmentId, const char* result);
  void publishRejected(const char* commandMessageId, const char* operationId, const char* compartmentId,
                       Reason reason);
  void publishKnown(const InboundResult& r);
  void reportInvalid(size_t which, const char* compartmentId, uint32_t now, const char* channel);
  void reportUncertain();
  bool ready();

  const HubConfig& config_;
  Transport& transport_;
  Platform& platform_;

  State state_ = State::NotStarted;
  char deviceSessionId_[UUID_LEN] = {};
  char connectionId_[UUID_LEN] = {};
  uint32_t bootCount_ = 0;
  uint32_t nextSequence_ = 0;
  uint32_t bootMs_ = 0;
  uint32_t attempt_ = 0;
  uint32_t retryAtMs_ = 0;
  uint32_t connectStartMs_ = 0;
  uint32_t nextHeartbeatMs_ = 0;
  bool restartedPending_ = true;
  CommandInbox inbox_;
  // INBOUND_MESSAGE_INVALID is limited to one report per case and 60 s, on the monotonic clock (§13.2).
  struct Limiter {
    bool reported = false;
    uint32_t lastMs = 0;
    uint32_t unreported = 0;
  } limiter_[2];
  Actuator* actuator_ = nullptr;
  struct {
    bool active = false;
    Command command = {};
    int cellAddress = 0;
  } pending_;
  // The operation of each configured cell since its accepted UNLOCK (see publishDoor).
  struct ActiveOperation {
    char operationId[UUID_LEN] = {};
    int64_t expiresAt = 0;
  } operations_[MAX_COMPARTMENTS];
  CellStatusSource cellStatus_ = nullptr;
  DisplayInbox* display_ = nullptr;
  char commandsTopic_[sizeof(Message::topic)] = {};
  char displayTopic_[sizeof(Message::topic)] = {};
  Message inbound_;  // member, not a local: it is 1.6 KB and the loop task stack is small
  Message outbound_;  // the same for a scan, the largest message the hub builds
};

}  // namespace aegis
