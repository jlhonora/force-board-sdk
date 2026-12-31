import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHARACTERISTIC, ForceBoard, SERVICE, type ForceSample } from "../src/index.js";

const name = (uuid: string) => Object.entries(CHARACTERISTIC).find(([, u]) => u === uuid)![0];

/** In-memory board that, like a real GATT client, rejects overlapping operations. */
class FakeBoard {
  writes: [string, number[]][] = [];
  values: Record<string, number[]> = {};
  failReads = new Set<string>();
  failNotify = false;
  busy = false;
  connected = false;
  chars = new Map<string, any>();
  device: any = new EventTarget();

  constructor() {
    const server = {
      get connected() { return board.connected; },
      connect: async () => { this.connected = true; return server; },
      disconnect: () => this.drop(),
      getPrimaryService: async () => ({ getCharacteristic: async (uuid: string) => this.char(uuid) }),
    };
    const board = this;
    this.device.gatt = server;
  }

  drop() {
    if (!this.connected) return;
    this.connected = false;
    this.device.dispatchEvent(new Event("gattserverdisconnected"));
  }

  async #exclusive<T>(run: () => T): Promise<T> {
    if (this.busy) throw new Error("GATT operation already in progress");
    this.busy = true;
    await new Promise((resolve) => setTimeout(resolve, 1));
    this.busy = false;
    return run();
  }

  char(uuid: string) {
    if (!this.chars.has(uuid)) {
      const id = name(uuid);
      this.chars.set(uuid, Object.assign(new EventTarget(), {
        startNotifications: async () => { if (this.failNotify) throw new Error("notify failed"); },
        writeValueWithResponse: (v: Uint8Array) => this.#exclusive(() => void this.writes.push([id, [...v]])),
        readValue: () => this.#exclusive(() => {
          if (this.failReads.has(id)) throw new Error("blocked");
          return new DataView(new Uint8Array(this.values[id] ?? [0]).buffer);
        }),
      }));
    }
    return this.chars.get(uuid);
  }

  notify(...bytes: number[]) {
    const force = this.char(CHARACTERISTIC.force);
    force.value = new DataView(new Uint8Array(bytes).buffer);
    force.dispatchEvent(new Event("characteristicvaluechanged"));
  }
}

let fake: FakeBoard;
let board: ForceBoard;
beforeEach(async () => {
  fake = new FakeBoard();
  board = await ForceBoard.fromDevice(fake.device);
});

describe("ForceBoard", () => {
  it("requests access to every service it uses", async () => {
    const requestDevice = vi.fn(async (_options?: RequestDeviceOptions) => new FakeBoard().device);
    await ForceBoard.connect({ bluetooth: { requestDevice } });
    expect(requestDevice).toHaveBeenCalledWith({
      filters: [{ name: "Force Board" }],
      optionalServices: Object.values(SERVICE),
    });
  });

  it("writes the documented mode and tare commands", async () => {
    await board.stream();
    await board.tare();
    await board.stop();
    expect(fake.writes).toEqual([["deviceMode", [4]], ["tare", [1]], ["deviceMode", [7]]]);
  });

  it("holds later commands until the board has finished taring", async () => {
    vi.useFakeTimers();
    try {
      const done = Promise.all([board.tare(), board.stream()]);
      await vi.advanceTimersByTimeAsync(500);
      expect(fake.writes).toEqual([["tare", [1]]]);
      await vi.advanceTimersByTimeAsync(500);
      await done;
      expect(fake.writes).toEqual([["tare", [1]], ["deviceMode", [4]]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sets the threshold before entering Quick Start", async () => {
    await board.quickStart(10);
    expect(fake.writes).toEqual([["threshold", [0, 3, 232]], ["deviceMode", [6]]]);
  });

  it("emits one sample per reading until unsubscribed", () => {
    const samples: ForceSample[] = [];
    const off = board.on("sample", (s) => samples.push(s));
    fake.notify(0, 2, 0, 0, 100, 0, 3, 232);
    off();
    fake.notify(0, 1, 0, 0, 100);
    expect(samples.map((s) => s.lb)).toEqual([1, 10]);
    expect(samples[1]!.kg).toBeCloseTo(4.536);
  });

  it("reports malformed packets instead of emitting bad samples", () => {
    const onSample = vi.fn();
    const onError = vi.fn();
    board.on("sample", onSample);
    board.on("error", onError);
    fake.notify(0, 6, 0);
    expect(onError).toHaveBeenCalledOnce();
    expect(onSample).not.toHaveBeenCalled();
  });

  it("serializes concurrent operations, and survives a failed one", async () => {
    fake.values = { batteryLevel: [78], temperature: [67], humidity: [60], sampleRate: [40] };
    fake.failReads.add("humidity");
    const results = await Promise.allSettled([
      board.batteryPercent(), board.temperatureF(), board.humidityPercent(), board.sampleRateHz(),
    ]);
    expect(results.map((r) => (r.status === "fulfilled" ? r.value : "failed"))).toEqual([78, 67, "failed", 40]);
  });

  it("reads info, leaving blocked fields undefined", async () => {
    fake.values = { manufacturer: [...new TextEncoder().encode("Pitch Six")], hardwareRevision: [...new TextEncoder().encode("FB1\0")] };
    fake.failReads.add("firmwareRevision");
    expect(await board.info()).toEqual({
      manufacturer: "Pitch Six", firmwareRevision: undefined, hardwareRevision: "FB1",
    });
  });

  it("goes idle and emits disconnect once", async () => {
    const onDisconnect = vi.fn();
    board.on("disconnect", onDisconnect);
    await board.disconnect();
    expect(fake.writes).toEqual([["deviceMode", [7]]]);
    expect(onDisconnect).toHaveBeenCalledOnce();
    expect(board.connected).toBe(false);
  });

  it("reconnects after a drop without duplicating samples", async () => {
    const onSample = vi.fn();
    board.on("sample", onSample);
    fake.drop();
    await expect(board.stream()).rejects.toThrow("not connected");
    await board.reconnect();
    fake.notify(0, 1, 0, 0, 100);
    expect(onSample).toHaveBeenCalledOnce();
  });

  it("releases the connection if setup fails", async () => {
    const broken = new FakeBoard();
    broken.failNotify = true;
    await expect(ForceBoard.fromDevice(broken.device)).rejects.toThrow("notify failed");
    expect(broken.connected).toBe(false);
  });
});
