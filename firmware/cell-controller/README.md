# Cell firmware (FW-00 #23, FW-01 #30, FW-02 #32, FW-03 #42)

Firmware of one Aegis cell (A1 or A2). The cell sits at the end of its own RS-485
segment ([ADR-002](../../docs/adr/ADR-002-etoile-rs485.md)): it has no Wi-Fi, no MQTT
and no identity on the network, and it decides nothing. It answers each hub `PING` with
its cell address, a random boot id, its reset reason, its **latch state**, its **door state**
and its **UHF reader health**. The hub puts them in the heartbeat as `lockState`, `doorState` and
`readerStatus` (doc 10 §14). On the hub's `UNLOCK` it fires one capped lock pulse. The frame is
specified in the [hub README](../locker-controller/README.md#cell-link-frame-version-4).

| Reported | How the cell decides |
|---|---|
| `LOCKED` / `UNLOCKED` | Latch status switch on GPIO 27 with a pull-up, 30 ms debounce. `LATCH_CLOSED_LEVEL` in `cell-controller.ino` sets which pin level means contact closed (striker out = `UNLOCKED`). The POC-03 L0 bench unit ([#21](https://github.com/PhilJordan18/aegis/issues/21)) read closed as LOW; the lab unit wired on 2026-11-25 reads the other way round, so the default is HIGH. With HIGH, a cut or unwired switch reads `UNLOCKED`, never a false `LOCKED` |
| `HEALTHY` / `FAULTED` | One single poll to the reader every second. Any valid reader frame (tag or "no tag") = `HEALTHY`; 3 polls in a row without one = `FAULTED`; `UNKNOWN` before either. Provisional until PHY-02 (#31) |
| `OPEN` / `CLOSED` | The lab cells have no door switch, so by default (`DOOR_FROM_LATCH`, human decision of 2026-11-25) the door state is the latch's: striker held (`LOCKED`) = `CLOSED`, released (`UNLOCKED`) = `OPEN`. A release nobody follows by opening the door still reads `OPEN`; the RFID scan after the closing stays the proof of a checkout. With `DOOR_FROM_LATCH = false`: door switch on GPIO 26 to GND with the internal pull-up, 30 ms debounce. `DOOR_CLOSED_LEVEL` sets which level means closed; the default LOW suits a normally-open switch held shut by the closed door, so a cut or unwired switch reads `OPEN`, never a false `CLOSED` |
| Lock pulse | On `UNLOCK`: GPIO 25 high for `LOCK_PULSE_MS` (provisional 300 ms until lock bench L2 of #21; 50 to 1000 ms enforced at compile time), then low; a second `UNLOCK` within 3 s after the pulse ends is refused (`N`). The gate is raised before the answer, so `A` always means the coil is driven. It is driven low before it becomes an output and checked every loop, so it is never held on |
| Scan window | On the hub's `SCAN`: 3 s, one single poll every 100 ms (30 polls), each distinct EPC counted. `HEALTHY` when the reader answered at least 27 polls, `FAULTED` when it answered none, `UNKNOWN` otherwise or when more than 8 distinct tags were seen (one left out would read as absent). The hub then fetches the tags one `TAG?` at a time |

Not done yet: the pulse length measured on the bench (L2 of #21).

## Wiring

| Signal | Cell GPIO | Goes to |
|---|---|---|
| RS-485 RX | 32 | Transceiver TXD (through 1 kΩ until its level is measured) |
| RS-485 TX | 33 | Transceiver RXD |
| UHF RX | 13 | UHF unit's TX (the wire that carries its replies, found on the #19 bench) |
| UHF TX | 14 | UHF unit's RX |
| Lock gate | 25 | MOSFET module TRIG, 10 kΩ to GND; driven low before it becomes an output |
| Latch switch | 27 | Latch white wire; yellow to GND |
| Door switch (optional, unused by default) | 26 | One switch terminal; the other to GND |

The transceiver is wired as on the POC-02 bench ([bench README](../bench/rs485-link-test/README.md)),
on 5 V, with power and RS-485 through the cell's cable only. The lock's 12 V side is described in
the lock bench of POC-03 ([#21](https://github.com/PhilJordan18/aegis/issues/21)).

## Build and flash

Set the address at the top of `cell-controller.ino`: `#define CELL_ADDRESS 1` for A1,
`2` for A2. Set it back to `1` before committing. Or leave the file unchanged and pass it
on the command line. From the repository root:

```bash
arduino-cli compile --fqbn esp32:esp32:esp32 --build-property "compiler.cpp.extra_flags=-DCELL_ADDRESS=2" firmware/cell-controller
```

```bash
arduino-cli upload --fqbn esp32:esp32:esp32 --port <serial port> firmware/cell-controller
```

Unplug the cell's cable before connecting USB to flash or debug it. At start-up the serial
monitor (115200) prints `cell <address> ready` with its boot id and reset code, then a line
`cell <address>: lock …, door …, reader …` each time a state changes, and `cell <address>: unlock …`
for each `UNLOCK`.

`src/cell_frame.h` is a copy of `firmware/locker-controller/src/cell_frame.h`, because an
Arduino sketch builds only files inside its own folder. Edit the hub's copy, then copy it
here; `firmware/locker-controller/tests/host/run.sh` fails while the two differ.

`src/cell_state.h` holds the reader health, the scan window, the latch debounce and the UHF frame check, with
the time passed in; `tests/host/test_cell.cpp` tests it and `run.sh` builds it.
