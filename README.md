# force-board-sdk

> **Unofficial and unaffiliated.** This is an independent community project. It is not made, endorsed or
> supported by PitchSix. "PitchSix" and "Force Board" belong to their owner. Use it at your own risk.

Unofficial TypeScript SDK for the [PitchSix Force Board](https://pitchsix.com/collections/force-board).
It runs in browsers with Web Bluetooth (Chrome, Edge) and in Node.js, and includes a terminal command that
prints the live weight.

It builds on PitchSix's official
[Force Board Public API v1.0 (PDF)](https://cdn.shopify.com/s/files/1/0249/5525/6922/files/Force_Board_Public_API_1.0.pdf).

> **Accuracy:** the PDF describes readings as whole pounds. This SDK treats them as hundredths of a pound, as
> the official app does. Hand pulls on a real board confirm that scale, but its exact accuracy has not yet been
> checked against a known weight.

## Read the weight from a terminal

You need git and [Node.js](https://nodejs.org) 20 or newer. Install the `force-board` command:

```sh
git clone https://github.com/jlhonora/force-board-sdk.git
cd force-board-sdk
npm install
npm install -g .
```

The last step links to this folder, so keep it. npm may warn about install scripts; you can ignore that here.

Wake the board, close the official app, then run:

```sh
force-board
```

It prints one reading per line, in pounds, until you press Ctrl+C:

```
0.03
12.41
25.87
```

| Option | What it does |
| --- | --- |
| `--kg` | Print kilograms |
| `--tare` | Zero the board first |
| `--seconds 10` | Stop after 10 seconds |

Only weights go to stdout, so you can save them with `force-board --kg > pull.txt`. On macOS, allow your
terminal under System Settings > Privacy & Security > Bluetooth if asked.

## Install the library

```sh
npm install github:jlhonora/force-board-sdk
```

## Use it in a browser

```ts
import { ForceBoard } from "force-board-sdk";

button.onclick = async () => {
  const board = await ForceBoard.connect(); // opens the device chooser
  board.on("sample", ({ kg, lb }) => console.log(kg, lb));
  await board.stream();
};
```

Web Bluetooth needs HTTPS or `localhost`, and `connect()` must be called from a user gesture.

## Use it in Node.js

Pass in a Web Bluetooth implementation. [`webbluetooth`](https://www.npmjs.com/package/webbluetooth) is
installed with this package:

```ts
import { bluetooth } from "webbluetooth";
import { ForceBoard } from "force-board-sdk";

const board = await ForceBoard.connect({ bluetooth });
```

## API

| Method | What it does |
| --- | --- |
| `ForceBoard.connect({ bluetooth? })` | Choose a board and connect |
| `ForceBoard.fromDevice(device)` | Connect to a `BluetoothDevice` you already have |
| `stream()` | Send samples continuously |
| `quickStart(thresholdLb)` | Send samples once a load is reached; the first few can be below it |
| `stop()` | Stop sending samples |
| `tare()` | Zero at the current load |
| `batteryPercent()`, `temperatureF()`, `humidityPercent()`, `sampleRateHz()`, `info()` | Read device status |
| `reconnect()`, `disconnect()`, `connected` | Manage the connection |
| `on(event, listener)` | Listen for `sample`, `disconnect` or `error`; returns an unsubscribe function |

`decodeForcePacket`, `encodeThreshold`, the UUIDs and the unit helpers are exported too, for use with
another Bluetooth stack such as React Native.

## Web example

```sh
npm install
npm run example:web   # then open http://localhost:8080/examples/web.html
```

The board sleeps when unused and accepts one connection at a time. If it isn't found, wake it and close
the official app.

## Protocol

[docs/PROTOCOL.md](docs/PROTOCOL.md) documents the protocol, including where the board differs from the
published spec. The SDK deliberately does not expose calibration, serial number or firmware writes.

[Grip Connect](https://github.com/Stevie-Ray/hangtime-grip-connect) supports many climbing force devices,
including this one.

## License

[MIT](LICENSE)
