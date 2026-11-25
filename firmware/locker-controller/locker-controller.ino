// Aegis hub firmware (FW-00 to FW-04): the hub joins Wi-Fi, synchronizes its clock, keeps an MQTT
// connection to the broker with its device identity (doc 10 §4, §7, §14, §15, §18) and polls
// cells A1 and A2 over two independent RS-485 segments (ADR-002). Each heartbeat carries, per
// cell, the link, the reader health, the door and the latch state the cell reported; each door
// movement is published as DOOR_OPENED or DOOR_CLOSED and each finished scan window as
// RFID_SCAN_COMPLETED. An accepted UNLOCK_COMPARTMENT asks the target cell for one lock pulse
// (FW-03). It drives the CYD display node over I2C (ADR-019). Copy secrets.h.example to secrets.h first.

#include <WiFi.h>
#include <Wire.h>
#include <time.h>

#include "secrets.h"
#include "src/cell_link.h"
#include "src/esp_platform.h"
#include "src/hub_link.h"
#include "src/i2c_display.h"

constexpr const char* FIRMWARE_VERSION = "0.5.0";

// One UART per segment, never a shared bus. Segment 1 keeps the pins of the POC-02 bench; on the
// Freenove WROVER camera board 16/17 belong to PSRAM and 4/5/18-27/34-39 to the camera, so
// segment 2 uses 13/14.
constexpr uint32_t CELL_BAUD = 115200;  // must match the cells; passed 10,000/10,000 frames on the bench
constexpr int PORT1_RX_PIN = 32;
constexpr int PORT1_TX_PIN = 33;
constexpr int PORT2_RX_PIN = 13;
constexpr int PORT2_TX_PIN = 14;

static const aegis::CompartmentConfig kCompartments[] = {
    {COMPARTMENT_A1_ID, 1},
    {COMPARTMENT_A2_ID, 2},
};
static const aegis::HubConfig kHubConfig = {LOCKER_ID, FIRMWARE_VERSION, kCompartments, 2};

// The MQTT username is the lockerId: the broker ACL confines each hub to its own topics.
static const aegis::MqttSettings kMqtt = {MQTT_HOST, MQTT_PORT, MQTT_CA_PEM, "aegis-locker-" DEVICE_KEY, LOCKER_ID,
                                          MQTT_PASSWORD};

// The CYD display node: I2C slave 0x42 at 100 kHz, 4.7 kOhm pull-ups to 3.3 V on SDA and SCL.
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
static aegis::EspCellPort port2(Serial1);
static aegis::CellLink cellA1(1, port1, platform);
static aegis::CellLink cellA2(2, port2, platform);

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

void setup() {
  Serial.begin(115200);
  Serial2.begin(CELL_BAUD, SERIAL_8N1, PORT1_RX_PIN, PORT1_TX_PIN);
  Serial1.begin(CELL_BAUD, SERIAL_8N1, PORT2_RX_PIN, PORT2_TX_PIN);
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
  cellA1.loop();
  cellA2.loop();
  screen.loop();
  hub.loop();
  publishDoor(cellA1);
  publishDoor(cellA2);
  publishScans(cellA1);
  publishScans(cellA2);
  delay(10);
}
