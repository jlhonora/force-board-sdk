#!/usr/bin/env node
// Weights go to stdout, one per line; everything else goes to stderr, so output can be piped.
import { parseArgs } from "node:util";
import { ForceBoard } from "../dist/index.js";

const USAGE = `Usage: force-board [options]

Print live weight from a PitchSix Force Board, one reading per line.
Unofficial; not affiliated with PitchSix.

  --kg              Print kilograms instead of pounds
  --tare            Zero the board before reading
  --seconds <n>     Stop after n seconds (default: until Ctrl+C)
  -h, --help        Show this help`;

function options() {
  const { values } = parseArgs({
    options: {
      kg: { type: "boolean" },
      tare: { type: "boolean" },
      seconds: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const seconds = values.seconds === undefined ? undefined : Number(values.seconds);
  if (seconds !== undefined && !(seconds > 0)) throw new Error("--seconds must be a positive number");
  return { ...values, seconds };
}

let args;
try {
  args = options();
} catch (error) {
  console.error(`${error.message}\n\n${USAGE}`);
  process.exit(2);
}
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

let board;
let samples = 0;
let finish;
const finished = new Promise((resolve) => (finish = resolve));
process.on("SIGINT", () => (board ? finish(0) : process.exit(130)));
process.on("SIGTERM", () => (board ? finish(0) : process.exit(143)));
// The reader went away, e.g. `force-board | head`.
process.stdout.on("error", () => finish(0));

let code = 1;
try {
  const { Bluetooth } = await import("webbluetooth");
  console.error("Looking for a Force Board. Wake it up and close the official app...");
  board = await ForceBoard.connect({ bluetooth: new Bluetooth({ scanTime: 30 }) });
  const offDisconnect = board.on("disconnect", () => {
    console.error("Force Board disconnected.");
    finish(1);
  });
  board.on("error", (error) => console.error(error.message));
  if (args.tare) await board.tare();
  board.on("sample", ({ lb, kg }) => {
    samples++;
    process.stdout.write(`${(args.kg ? kg : lb).toFixed(2)}\n`);
  });
  console.error(`Connected. Printing ${args.kg ? "kg" : "lb"}; press Ctrl+C to stop.`);
  await board.stream();
  setTimeout(() => {
    if (samples > 0) return;
    console.error("Error: connected, but the board sent no data. Turn it off and on, then try again.");
    finish(1);
  }, 5000);
  if (args.seconds) setTimeout(() => finish(0), args.seconds * 1000);
  code = await finished;
  offDisconnect();
} catch (error) {
  console.error(`Error: ${error.message ?? error}`);
} finally {
  // Leaves the board idle rather than streaming its battery away.
  await board?.disconnect().catch(() => {});
}
process.exit(code);
