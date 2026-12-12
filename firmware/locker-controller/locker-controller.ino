// Aegis hub firmware (FW-00 to FW-04): the hub joins Wi-Fi, synchronizes its clock, keeps an MQTT
// connection to the broker with its device identity (doc 10 §4, §7, §14, §15, §18) and polls
// cells A1 and A2 over two independent RS-485 segments (ADR-002). Each heartbeat carries, per
// cell, the link, the reader health, the door and the latch state the cell reported; each door
// movement is published as DOOR_OPENED or DOOR_CLOSED and each finished scan window as
// RFID_SCAN_COMPLETED. An accepted UNLOCK_COMPARTMENT asks the target cell for one lock pulse
// (FW-03). It drives the CYD display node over I2C (ADR-019). Copy secrets.h.example to secrets.h first.

#include <WiFi.h>
#include <Wire.h>
#include <esp_system.h>
#include <time.h>

#include "secrets.h"
#include "src/cell_link.h"
#include "src/esp_platform.h"
#include "src/hub_link.h"
#include "src/i2c_display.h"
#include "src/local_cell.h"

constexpr const char* FIRMWARE_VERSION = "0.5.1";

// One UART per segment, never a shared bus. Segment 1 keeps the pins of the POC-02 bench; on the
// Freenove WROVER camera board 16/17 belong to PSRAM and 4/5/18-27/34-39 to the camera, so
// segment 2 uses 13/14.
constexpr uint32_t CELL_BAUD = 115200;  // must match the cells; passed 10,000/10,000 frames on the bench
constexpr int PORT1_RX_PIN = 32;
constexpr int PORT1_TX_PIN = 33;
constexpr int PORT2_RX_PIN = 13;
constexpr int PORT2_TX_PIN = 14;

// 1: A1 is wired on the hub's own pins, as on cell A1 (the bench board flashed as hub on
// 2026-12-09), and segment 1 (32/33) serves A2; 13/14 then carry the UHF reader, not segment 2.
// 0: two RS-485 segments, A1 on 32/33 and A2 on 13/14.
#ifndef LOCAL_CELL
#define LOCAL_CELL 1
#endif
// Reader as on the cell: the unit's TX on 13, its RX on 14.
constexpr int UHF_RX_PIN = 13;
constexpr int UHF_TX_PIN = 14;
constexpr uint32_t UHF_BAUD = 115200;
// Lock as on the cell: MOSFET module TRIG on 25 (10 kOhm to GND), latch switch white wire on 27.
constexpr int LOCK_GATE_PIN = 25;
constexpr int LATCH_SWITCH_PIN = 27;
constexpr int LATCH_CLOSED_LEVEL = HIGH;  // contact closed = striker out = UNLOCKED, as on cell A1
// shortcut: same provisional pulse as the cell until lock bench L2 (#21) measures the real one.
constexpr uint32_t LOCK_PULSE_MS = 300;
// The bench supply is 19 V and the latch coil is rated 12 V: PWM at 12/19 keeps the average at 12 V
// (proven on the lock bench, 2026-12-09). Set LOCK_SUPPLY_V to 12 on a 12 V supply for a 100 % gate.
constexpr float LOCK_SUPPLY_V = 19.0f;
constexpr float LOCK_COIL_V = 12.0f;
constexpr uint32_t LOCK_PWM_HZ = 2000;
constexpr uint8_t LOCK_PWM_BITS = 10;
constexpr uint32_t LOCK_PWM_ON = static_cast<uint32_t>(1023 * LOCK_COIL_V / LOCK_SUPPLY_V);

static const aegis::CompartmentConfig kCompartments[] = {
    {COMPARTMENT_A1_ID, 1},
    {COMPARTMENT_A2_ID, 2},
};
static const aegis::HubConfig kHubConfig = {LOCKER_ID, FIRMWARE_VERSION, kCompartments, 2};

// The MQTT username is the lockerId: the broker ACL confines each hub to its own topics.
static const aegis::MqttSettings kMqtt = {MQTT_HOST, MQTT_PORT, MQTT_CA_PEM, "aegis-locker-" DEVICE_KEY, LOCKER_ID,
                                          MQTT_PASSWORD};

// The CYD display node: I2C slave 0x42 at 100 kHz. The CYD carries its own I2C pull-ups (R33/R34).
// Wiring: hub GPIO 21 -> CYD IO32 (SDA), GPIO 22 -> CYD IO25 (SCL), GND -> GND on the I2C connector (P3/P4).
// Power: hub 5V -> the 5V pin of the CYD serial connector P2 (its 5 V input), GND -> GND; TX/RX of P2 stay
// unconnected. Leave the power pin of the CYD I2C connector unconnected: its voltage is not documented.
// 21/22 are free once the camera module is removed; not 26/27 (27 is the latch switch).
constexpr int DISPLAY_SDA_PIN = 21;
constexpr int DISPLAY_SCL_PIN = 22;
constexpr uint32_t DISPLAY_I2C_HZ = 100000;
constexpr uint8_t DISPLAY_I2C_ADDRESS = 0x42;

static aegis::EspPlatform platform;
static aegis::EspI2cBus displayBus(Wire, DISPLAY_SDA_PIN, DISPLAY_SCL_PIN, DISPLAY_I2C_HZ);
static aegis::I2cDisplay screen(displayBus, platform, DISPLAY_I2C_ADDRESS);
static aegis::DisplayInbox displayInbox(kHubConfig, screen);
static aegis::EspMqttTransport transport(kMqtt);
static aegis::HubLink hub(kHubConfig, transport, platform);

static aegis::EspCellPort port1(Serial2);
#if LOCAL_CELL
static aegis::LocalCell localCell(1, LOCK_PULSE_MS, platform, esp_random(), static_cast<uint8_t>(esp_reset_reason()));
static aegis::cell::UhfFrameReader uhfReader;
static aegis::CellLink cellA1(1, localCell, platform);
static aegis::CellLink cellA2(2, port1, platform);
#else
static aegis::EspCellPort port2(Serial1);
static aegis::CellLink cellA1(1, port1, platform);
static aegis::CellLink cellA2(2, port2, platform);
#endif

static aegis::CellLink* cellAt(int cellAddress) {
  if (cellAddress == 1) return &cellA1;
  if (cellAddress == 2) return &cellA2;
  return nullptr;
}

static aegis::CellObservation cellStatus(int cellAddress) {
  const aegis::CellLink* cell = cellAt(cellAddress);
  if (cell == nullptr) return {"UNKNOWN", "UNKNOWN", "UNKNOWN", "UNKNOWN"};
  return {cell->connectionStatus(), cell->readerStatus(), cell->lockState(), cell->doorState()};
}

// The lock pulse itself is the cell's: the hub only sends its UNLOCK and reads the answer.
struct CellActuator : aegis::Actuator {
  bool start(int cellAddress) override {
    aegis::CellLink* cell = cellAt(cellAddress);
    return cell != nullptr && cell->requestUnlock();
  }
  aegis::Actuation poll(int cellAddress) override {
    aegis::CellLink* cell = cellAt(cellAddress);
    aegis::Actuation outcome = cell == nullptr ? aegis::Actuation::Failed : cell->unlockOutcome();
    if (outcome != aegis::Actuation::Pending) {
      Serial.printf("cell %d: unlock %s\n", cellAddress, outcome == aegis::Actuation::Engaged ? "engaged" : "failed");
    }
    return outcome;
  }
};
static CellActuator actuator;

#if LOCAL_CELL
static bool contactClosed() { return digitalRead(LATCH_SWITCH_PIN) == LATCH_CLOSED_LEVEL; }

// The cell sketch's loop, minus the RS-485 answers that LocalCell gives in memory.
static void runLocalCell() {
  const uint32_t now = millis();
  ledcWrite(LOCK_GATE_PIN, localCell.gateOn() ? LOCK_PWM_ON : 0);
  localCell.latch.sample(contactClosed(), now);
  while (Serial1.available() > 0) {
    if (!uhfReader.push(static_cast<uint8_t>(Serial1.read()))) continue;
    localCell.reader.onValidFrame();
    localCell.scan.onValidFrame();
    const uint8_t* epc;
    size_t len;
    if (aegis::cell::tagEpc(uhfReader, &epc, &len)) localCell.scan.onTag(epc, len);
  }
  // While a window runs it owns the reader's polls (every 100 ms); otherwise one per second.
  bool poll = localCell.scan.state() == aegis::cellframe::SCAN_RUNNING ? localCell.scan.pollDue(now)
                                                                        : localCell.reader.pollDue(now);
  if (poll) Serial1.write(aegis::cell::UHF_SINGLE_POLL, sizeof(aegis::cell::UHF_SINGLE_POLL));

  static char reportedLock = '\0', reportedReader = '\0';
  if (localCell.latch.state() != reportedLock || localCell.reader.status() != reportedReader) {
    reportedLock = localCell.latch.state();
    reportedReader = localCell.reader.status();
    Serial.printf("local cell 1: lock %s, reader %s\n", aegis::cellframe::lockStateName(reportedLock),
                  aegis::cellframe::readerStatusName(reportedReader));
  }
}
#endif

void setup() {
#if LOCAL_CELL
  // Level first, then direction: a reboot never pulses the lock (doc 12 §8).
  digitalWrite(LOCK_GATE_PIN, LOW);
  pinMode(LOCK_GATE_PIN, OUTPUT);
  pinMode(LATCH_SWITCH_PIN, INPUT_PULLUP);
  ledcAttach(LOCK_GATE_PIN, LOCK_PWM_HZ, LOCK_PWM_BITS);
  ledcWrite(LOCK_GATE_PIN, 0);
#endif
  Serial.begin(115200);
  Serial2.begin(CELL_BAUD, SERIAL_8N1, PORT1_RX_PIN, PORT1_TX_PIN);
#if LOCAL_CELL
  Serial1.begin(UHF_BAUD, SERIAL_8N1, UHF_RX_PIN, UHF_TX_PIN);
  Serial1.write(aegis::cell::UHF_SET_REGION_US, sizeof(aegis::cell::UHF_SET_REGION_US));
  delay(5);
  localCell.latch.begin(contactClosed());
  Serial.printf("local cell 1 on the hub: reader rx=%d tx=%d, gate %d (PWM %u/1023), latch %d\n", UHF_RX_PIN,
                UHF_TX_PIN, LOCK_GATE_PIN, static_cast<unsigned>(LOCK_PWM_ON), LATCH_SWITCH_PIN);
#else
  Serial1.begin(CELL_BAUD, SERIAL_8N1, PORT2_RX_PIN, PORT2_TX_PIN);
#endif
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  displayBus.begin();
  hub.cellStatus(cellStatus);
  hub.onCommand(&actuator);
  displayInbox.begin();
  hub.display(&displayInbox);
  hub.begin();
}

// Boot check on the CYD: one row per component until all are OK (shown BOOT_HOLD_MS more) or
// BOOT_CHECK_MS has passed, then the home screen. A challenge or status from the backend ends it at once.
constexpr uint32_t BOOT_CHECK_MS = 15000;
constexpr uint32_t BOOT_HOLD_MS = 1500;
constexpr uint32_t BOOT_REFRESH_MS = 500;

static uint8_t bootItem(const char* value, const char* ok, const char* fault) {
  if (strcmp(value, ok) == 0) return aegis::displayframe::BOOT_OK;
  return strcmp(value, fault) == 0 ? aegis::displayframe::BOOT_FAULT : aegis::displayframe::BOOT_PENDING;
}

static void bootCheck() {
  namespace df = aegis::displayframe;
  static bool done = false;
  static uint32_t allOkMs = 0, nextMs = 0;
  if (done) return;
  if (screen.drawState() != aegis::Display::DrawState::Idle) {  // the display inbox owns the screen now
    done = true;
    return;
  }
  const uint32_t now = millis();
  const wl_status_t wifi = WiFi.status();
  const aegis::HubLink::State link = hub.state();
  uint8_t items[df::BOOT_ROWS];
  items[df::ROW_WIFI] = wifi == WL_CONNECTED ? df::BOOT_OK
                        : (wifi == WL_NO_SSID_AVAIL || wifi == WL_CONNECT_FAILED) ? df::BOOT_FAULT
                                                                                  : df::BOOT_PENDING;
  items[df::ROW_CLOCK] = time(nullptr) > 1700000000 ? df::BOOT_OK : df::BOOT_PENDING;  // NTP synchronized
  items[df::ROW_SERVER] = link == aegis::HubLink::State::Online   ? df::BOOT_OK
                          : link == aegis::HubLink::State::Halted ? df::BOOT_FAULT
                                                                  : df::BOOT_PENDING;
  items[df::ROW_READER] = bootItem(cellA1.readerStatus(), "HEALTHY", "FAULTED");
  items[df::ROW_LOCK] = bootItem(cellA1.lockState(), "LOCKED", "UNLOCKED");  // unlocked at boot: latch or switch to check
  bool allOk = true;
  for (uint8_t item : items) allOk = allOk && item == df::BOOT_OK;
  if (allOk && allOkMs == 0) allOkMs = now ? now : 1;
  if (!allOk) allOkMs = 0;
  if (now >= BOOT_CHECK_MS || (allOkMs != 0 && now - allOkMs >= BOOT_HOLD_MS)) {
    done = true;
    static const char* const names[] = {"wifi", "clock", "server", "reader", "lock"};
    static const char* const words[] = {"PENDING", "OK", "FAULT"};
    Serial.printf("boot check %s after %lu ms:", allOk ? "passed" : "timed out", static_cast<unsigned long>(now));
    for (int i = 0; i < df::BOOT_ROWS; i++) Serial.printf(" %s %s", names[i], words[items[i]]);
    Serial.println();
    screen.clear();
    return;
  }
  if (static_cast<int32_t>(now - nextMs) < 0) return;
  const uint8_t secsLeft = static_cast<uint8_t>((BOOT_CHECK_MS - now + 999) / 1000);
  if (screen.showBoot(items, df::BOOT_ROWS, secsLeft, 2000)) nextMs = now + BOOT_REFRESH_MS;
}

static void publishScans(aegis::CellLink& cell) {
  static aegis::ScanResult scan;  // static: about 300 bytes, kept off the loop task stack
  if (!cell.takeScan(&scan)) return;
  bool sent = hub.publishScan(cell.expectedAddress(), scan);
  Serial.printf("cell %u: scan %s, reader %s, %u tag(s)\n", cell.expectedAddress(), sent ? "published" : "dropped",
                aegis::cellframe::readerStatusName(scan.reader), scan.tagCount);
}

static void publishDoor(aegis::CellLink& cell) {
  bool open;
  if (!cell.takeDoorChange(&open)) return;
  bool sent = hub.publishDoor(cell.expectedAddress(), open);
  Serial.printf("cell %u: door %s, %s\n", cell.expectedAddress(), open ? "opened" : "closed",
                sent ? "published" : "dropped");
}

void loop() {
#if LOCAL_CELL
  runLocalCell();
#endif
  cellA1.loop();
  cellA2.loop();
  bootCheck();
  screen.loop();
  hub.loop();
  static bool wasOnline = false;
  const bool online = hub.state() == aegis::HubLink::State::Online;
  if (online && !wasOnline) {  // fresh scans for this connection: the earlier ones were dropped
    cellA1.rescan();
    cellA2.rescan();
    Serial.println("online: rescanning the cells");
  }
  wasOnline = online;
  publishDoor(cellA1);
  publishDoor(cellA2);
  publishScans(cellA1);
  publishScans(cellA2);
  delay(10);
}
