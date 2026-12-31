import {
  CHARACTERISTIC,
  DEVICE_NAME,
  DeviceMode,
  SERVICE,
  decodeForcePacket,
  encodeThreshold,
  lbToKg,
} from "./protocol.js";

export interface ForceSample {
  /** Load in pounds-force, the board's native unit. */
  lb: number;
  /** Load in kilograms-force. */
  kg: number;
  /**
   * Arrival time of the packet carrying this sample, in ms since the epoch.
   * Samples from one packet share it: the board sends no timestamps.
   */
  receivedAt: number;
}

export interface DeviceInfo {
  manufacturer?: string;
  firmwareRevision?: string;
  hardwareRevision?: string;
}

export interface ForceBoardEvents {
  sample: ForceSample;
  disconnect: void;
  /** A malformed packet, which was dropped. */
  error: Error;
}

/**
 * How long the board needs after a tare. A stream command sent about 30 ms
 * after one is acknowledged but never produces data; 500 ms was enough.
 */
const TARE_SETTLE_MS = 750;

type Listener<T> = (value: T) => void;

export interface ConnectOptions {
  /** Web Bluetooth implementation. Defaults to `navigator.bluetooth`. */
  bluetooth?: Pick<Bluetooth, "requestDevice">;
}

export class ForceBoard {
  readonly #listeners: { [K in keyof ForceBoardEvents]: Set<Listener<ForceBoardEvents[K]>> } = {
    sample: new Set(),
    disconnect: new Set(),
    error: new Set(),
  };
  #server?: BluetoothRemoteGATTServer;
  #force?: BluetoothRemoteGATTCharacteristic;
  /** GATT allows one operation at a time, so every operation is chained here. */
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(readonly device: BluetoothDevice) {}

  /**
   * Pick a board and connect to it. In a browser this opens the device
   * chooser, so call it from a click handler.
   */
  static async connect(options: ConnectOptions = {}): Promise<ForceBoard> {
    const bluetooth = options.bluetooth ?? globalThis.navigator?.bluetooth;
    if (!bluetooth) {
      throw new Error("Web Bluetooth is unavailable. Use Chrome or Edge, or pass `bluetooth` in Node.js.");
    }
    const device = await bluetooth.requestDevice({
      filters: [{ name: DEVICE_NAME }],
      optionalServices: Object.values(SERVICE),
    });
    return ForceBoard.fromDevice(device);
  }

  /** Connect to a device you already obtained, e.g. from `getDevices()`. */
  static async fromDevice(device: BluetoothDevice): Promise<ForceBoard> {
    const board = new ForceBoard(device);
    await board.reconnect();
    return board;
  }

  get connected(): boolean {
    return this.#force !== undefined && this.device.gatt?.connected === true;
  }

  /** Connect again after a disconnect. Listeners are kept; the board starts idle. */
  async reconnect(): Promise<void> {
    if (this.connected) return;
    if (!this.device.gatt) throw new Error("Device has no GATT server");
    this.#server = await this.device.gatt.connect();
    try {
      const force = await this.#characteristic(SERVICE.force, CHARACTERISTIC.force);
      await force.startNotifications();
      force.addEventListener("characteristicvaluechanged", this.#onForce);
      this.device.addEventListener("gattserverdisconnected", this.#onDisconnect);
      this.#force = force;
    } catch (error) {
      this.#server.disconnect();
      throw error;
    }
  }

  /** Return the board to idle and close the connection. */
  async disconnect(): Promise<void> {
    if (!this.connected) return;
    try {
      await this.stop();
    } finally {
      this.device.gatt?.disconnect();
      // Not every implementation fires the event for a local disconnect.
      this.#onDisconnect();
    }
  }

  /** Subscribe to an event. Returns a function that unsubscribes. */
  on<K extends keyof ForceBoardEvents>(event: K, listener: Listener<ForceBoardEvents[K]>): () => void {
    this.#listeners[event].add(listener);
    return () => void this.#listeners[event].delete(listener);
  }

  /** Send `sample` events continuously until `stop()`. */
  async stream(): Promise<void> {
    await this.#setMode(DeviceMode.Stream);
  }

  /**
   * Send `sample` events only while the load is above `thresholdLb`.
   * The first few samples of a pull can be below the threshold.
   */
  async quickStart(thresholdLb: number): Promise<void> {
    await this.#write(SERVICE.force, CHARACTERISTIC.threshold, encodeThreshold(thresholdLb));
    await this.#setMode(DeviceMode.QuickStart);
  }

  /** Stop sending samples. */
  async stop(): Promise<void> {
    await this.#setMode(DeviceMode.Idle);
  }

  /**
   * Zero the scale at the current load. Takes most of a second, because the
   * board ignores commands while it tares; later calls wait for it.
   */
  async tare(): Promise<void> {
    await this.#enqueue(async () => {
      const tare = await this.#characteristic(SERVICE.force, CHARACTERISTIC.tare);
      await tare.writeValueWithResponse(new Uint8Array([1]));
      await new Promise((resolve) => setTimeout(resolve, TARE_SETTLE_MS));
    });
  }

  /** Battery charge, 0-100. */
  batteryPercent(): Promise<number> {
    return this.#readUint8(SERVICE.battery, CHARACTERISTIC.batteryLevel);
  }

  /** Sensor temperature in degrees Fahrenheit. */
  temperatureF(): Promise<number> {
    return this.#readUint8(SERVICE.temperature, CHARACTERISTIC.temperature);
  }

  /** Relative humidity, 0-100. */
  humidityPercent(): Promise<number> {
    return this.#readUint8(SERVICE.humidity, CHARACTERISTIC.humidity);
  }

  /** Nominal sample rate in Hz. The measured rate differs by a few percent. */
  sampleRateHz(): Promise<number> {
    return this.#readUint8(SERVICE.force, CHARACTERISTIC.sampleRate);
  }

  /** Version strings. A field the platform refuses to read is left undefined. */
  async info(): Promise<DeviceInfo> {
    const text = async (uuid: string): Promise<string | undefined> => {
      try {
        const value = await this.#read(SERVICE.deviceInfo, uuid);
        return new TextDecoder().decode(value).replace(/\0+$/, "");
      } catch (error) {
        if (!this.connected) throw error;
        return undefined;
      }
    };
    return {
      manufacturer: await text(CHARACTERISTIC.manufacturer),
      firmwareRevision: await text(CHARACTERISTIC.firmwareRevision),
      hardwareRevision: await text(CHARACTERISTIC.hardwareRevision),
    };
  }

  #setMode(mode: DeviceMode): Promise<void> {
    return this.#write(SERVICE.deviceMode, CHARACTERISTIC.deviceMode, new Uint8Array([mode]));
  }

  #write(service: string, uuid: string, value: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.#enqueue(async () => {
      await (await this.#characteristic(service, uuid)).writeValueWithResponse(value);
    });
  }

  #read(service: string, uuid: string): Promise<DataView> {
    return this.#enqueue(async () => (await this.#characteristic(service, uuid)).readValue());
  }

  async #readUint8(service: string, uuid: string): Promise<number> {
    return (await this.#read(service, uuid)).getUint8(0);
  }

  async #characteristic(service: string, uuid: string): Promise<BluetoothRemoteGATTCharacteristic> {
    if (!this.#server?.connected) throw new Error("Force Board is not connected");
    return (await this.#server.getPrimaryService(service)).getCharacteristic(uuid);
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(operation);
    this.#queue = result.catch(() => {});
    return result;
  }

  #emit<K extends keyof ForceBoardEvents>(event: K, value: ForceBoardEvents[K]): void {
    for (const listener of [...this.#listeners[event]]) listener(value);
  }

  readonly #onForce = (event: Event): void => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    if (!value) return;
    let loads: number[];
    try {
      loads = decodeForcePacket(value);
    } catch (error) {
      this.#emit("error", error as Error);
      return;
    }
    const receivedAt = Date.now();
    for (const lb of loads) this.#emit("sample", { lb, kg: lbToKg(lb), receivedAt });
  };

  readonly #onDisconnect = (): void => {
    if (!this.#force) return;
    this.#force.removeEventListener("characteristicvaluechanged", this.#onForce);
    this.device.removeEventListener("gattserverdisconnected", this.#onDisconnect);
    this.#force = undefined;
    this.#server = undefined;
    this.#emit("disconnect", undefined);
  };
}
