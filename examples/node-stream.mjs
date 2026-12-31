// Print live force for 10 seconds. Run with: npm run example:node
import { Bluetooth } from "webbluetooth";
import { ForceBoard } from "../dist/index.js";

const seconds = Number(process.argv[2] ?? 10);
console.log("Looking for a Force Board (wake it up first)...");
const board = await ForceBoard.connect({ bluetooth: new Bluetooth({ scanTime: 30 }) });
try {
  console.log(await board.info());
  console.log(`Battery ${await board.batteryPercent()}%, ${await board.sampleRateHz()} Hz nominal`);

  let peak = 0;
  let count = 0;
  board.on("sample", ({ lb, kg }) => {
    count++;
    peak = Math.max(peak, lb);
    process.stdout.write(`\r${lb.toFixed(2).padStart(7)} lb  ${kg.toFixed(2).padStart(6)} kg  peak ${peak.toFixed(2)} lb   `);
  });
  await board.stream();
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  console.log(`\n${count} samples`);
} finally {
  await board.disconnect();
}
process.exit(0);
