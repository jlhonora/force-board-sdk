# force-board-sdk

Unofficial TypeScript SDK for the [PitchSix Force Board](https://pitchsix.com/collections/force-board).
It runs in browsers with Web Bluetooth (Chrome, Edge) and in Node.js, and has no runtime dependencies.

Not affiliated with or endorsed by PitchSix.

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

Pass in a Web Bluetooth implementation, such as [`webbluetooth`](https://www.npmjs.com/package/webbluetooth):

```ts
import { bluetooth } from "webbluetooth";
const board = await ForceBoard.connect({ bluetooth });
```

## API

| Method | What it does |
| --- | --- |
| `ForceBoard.connect({ bluetooth? })` | Choose a board and connect |
| `ForceBoard.fromDevice(device)` | Connect to a `BluetoothDevice` you already have |
| `stream()` | Send samples continuously |
| `quickStart(thresholdLb)` | Send samples only above a load |
| `stop()` | Stop sending samples |
| `tare()` | Zero at the current load |
| `batteryPercent()`, `temperatureF()`, `humidityPercent()`, `sampleRateHz()`, `info()` | Read device status |
| `reconnect()`, `disconnect()`, `connected` | Manage the connection |
| `on(event, listener)` | Listen for `sample`, `disconnect` or `error`; returns an unsubscribe function |

`decodeForcePacket`, `encodeThreshold`, the UUIDs and the unit helpers are exported too, for use with
another Bluetooth stack such as React Native.

## Examples

```sh
npm install
npm run example:node   # live readout in the terminal
npm run example:web    # then open http://localhost:8080/examples/web.html
```

The board sleeps when unused and accepts one connection at a time. If it isn't found, wake it and close
the official app.

## Protocol

[docs/PROTOCOL.md](docs/PROTOCOL.md) documents the protocol, including where the board differs from the
published spec. The SDK deliberately does not expose calibration, serial number or firmware writes.

[Grip Connect](https://github.com/Stevie-Ray/hangtime-grip-connect) supports many climbing force devices,
including this one.
