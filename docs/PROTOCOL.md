# Force Board Bluetooth protocol

Unofficial notes from an independent project that is not affiliated with PitchSix.

Sources, used as tags below:

- **PDF**: PitchSix's [Force Board Public API v1.0](https://cdn.shopify.com/s/files/1/0249/5525/6922/files/Force_Board_Public_API_1.0.pdf)
- **App**: behaviour of the official Android app, version 1.7
- **Board**: observed on a Force Board Portable, hardware `FB1 300e`, firmware `1.6.13`

## Discovery

The board advertises the name `Force Board` and manufacturer data (company ID `0xD67F`) containing
`PitchSix\0`. It advertises no service UUIDs, so filter by name. (Board)

## Force data

Characteristic `9a88d682-8df2-4afe-9e0d-c2bbbe773dd0`, notify. All integers are big-endian.

| Bytes | Meaning |
| --- | --- |
| 0-1 | Sample count, 1 to 6 |
| 2... | One unsigned 24-bit sample each, in **hundredths of a pound** |

    lb = (b0 * 65536 + b1 * 256 + b2) / 100

**This differs from the PDF**, which gives whole pounds and multiplies the first byte by 32768. Every
decoder in the app uses the formula above, with no firmware check. An unloaded board reports raw values
of 0 to 11, which is plausible as 0.00 to 0.11 lb and not as 0 to 11 lb.

A moderate hand pull peaked at a raw value of 2175: 21.75 lb with this formula, 2,175 lb with the PDF's. (Board)

> Status: exact accuracy has not yet been checked against a known weight.

Samples are unsigned, and no encoding for negative load is known. Packets carry no timestamp or sequence number.

The board reports a nominal rate of 40 Hz. We measured 39 to 45 Hz, in about 10 packets per
second. (Board) Use arrival times, not the nominal rate, when timing matters.

## Commands

| Action | Characteristic | Value | Source |
| --- | --- | --- | --- |
| Stream | Device mode `467a8517-6e39-11eb-9439-0242ac130002` | `04` | PDF, App, Board |
| Tare | Device mode | `05` | PDF |
| Quick Start | Device mode | `06` | PDF, App, Board |
| Idle | Device mode | `07` | PDF, App, Board |
| Tare | Tare `9a88d683-8df2-4afe-9e0d-c2bbbe773dd0` | `01` | PDF, App, Board |
| Set threshold | Threshold `9a88d686-8df2-4afe-9e0d-c2bbbe773dd0` | 3 bytes | PDF, App, Board |

After a tare from idle, wait before sending another command. A stream command sent 30 ms after a tare is
acknowledged, and the mode reads back as `04`, but no data ever arrives. Waiting 500 ms works. A tare during a
stream works, and pauses the data for 0.3 to 0.4 seconds. (Board)

In Quick Start mode the board sends force data only while the load is above the threshold. The app writes the
threshold as `lb * 100`; the PDF says whole pounds. This SDK follows the app: with a raw threshold of 1000, a pull
peaking at 19.99 lb sent data, which a 1,000 lb threshold would not have allowed. (Board)

Do not treat the threshold as a filter. In that pull (one capture, 59 samples), the first readings were
8.69, 9.42, 10.11, 10.75, 5.68, 5.95, 6.37, 6.88 lb, so some were below 10 lb and they may not have been in time
order. The last was 14.94 lb, so the final drop was not sent.

## Readable values

| Value | Service | Characteristic | Format |
| --- | --- | --- | --- |
| Battery | `180f` | `2a19` | uint8, percent |
| Temperature | `3a90328c-c266-4c76-b05a-6af6104a0b13` | `3a90328d-...` | uint8, Fahrenheit (App) |
| Humidity | `cf194c6f-d0c1-47b2-aeff-dc610f09bd18` | `cf194c70-...` | uint8, percent (App) |
| Sample rate | `9a88d67f-8df2-4afe-9e0d-c2bbbe773dd0` | `9a88d685-...` | uint8, Hz (App) |
| Manufacturer, firmware, hardware | `180a` | `2a29`, `2a26`, `2a27` | text |

## Do not write

These accept writes and hold factory state. The SDK does not expose them.

| Characteristic | App's name | Notes |
| --- | --- | --- |
| `9a88d687-...` | `CALIBRATION_FACTOR` | uint32. A wrong value makes every reading wrong. |
| `9a88d688-...` | `SERIAL_NUM_FACTOR` | Serial number text |
| `9a88d689-...` | `HARDWARE_REV_UPDATE` | Hardware revision text |
| `8ec90003-f315-4f60-9fb8-838830daea50` | `DFU_BUTTONLESS` | Nordic firmware update entry point |

## Not fully understood

| Characteristic | App's name | Notes |
| --- | --- | --- |
| `9a88d680-...` | `REP_CONTROL` | Write. The app sends 1 to begin a rep, 0 to end one, and 7 after the last. |
| `9a88d681-...` | `DEVICE_STATE` | Read, indicate. The app treats 1 as rep running and 0 as rep ended. Read 5 while idle. |
| `467a8518-...` | `SENSOR_ENABLE` | Read, write. Read 1. The app does not appear to use it. |
| `f3641401-00b0-4240-ba50-05ca45bf8abc` | `ERROR_CODE` | Read, indicate. Read 0. |
| Device mode `02` | | The app writes this when leaving its live screen. Not in the PDF. |
