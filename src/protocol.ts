/**
 * Force Board wire protocol: UUIDs and pure encode/decode functions.
 * See docs/PROTOCOL.md for how each fact was established.
 */

export const DEVICE_NAME = "Force Board";

export const SERVICE = {
  force: "9a88d67f-8df2-4afe-9e0d-c2bbbe773dd0",
  deviceMode: "467a8516-6e39-11eb-9439-0242ac130002",
  temperature: "3a90328c-c266-4c76-b05a-6af6104a0b13",
  humidity: "cf194c6f-d0c1-47b2-aeff-dc610f09bd18",
  error: "f3641400-00b0-4240-ba50-05ca45bf8abc",
  battery: "0000180f-0000-1000-8000-00805f9b34fb",
  deviceInfo: "0000180a-0000-1000-8000-00805f9b34fb",
} as const;

/**
 * Characteristics this SDK uses. The ones that alter factory state
 * (calibration, serial, hardware revision, DFU) are deliberately absent;
 * they are listed in docs/PROTOCOL.md.
 */
export const CHARACTERISTIC = {
  force: "9a88d682-8df2-4afe-9e0d-c2bbbe773dd0",
  tare: "9a88d683-8df2-4afe-9e0d-c2bbbe773dd0",
  sampleRate: "9a88d685-8df2-4afe-9e0d-c2bbbe773dd0",
  threshold: "9a88d686-8df2-4afe-9e0d-c2bbbe773dd0",
  deviceMode: "467a8517-6e39-11eb-9439-0242ac130002",
  temperature: "3a90328d-c266-4c76-b05a-6af6104a0b13",
  humidity: "cf194c70-d0c1-47b2-aeff-dc610f09bd18",
  batteryLevel: "00002a19-0000-1000-8000-00805f9b34fb",
  manufacturer: "00002a29-0000-1000-8000-00805f9b34fb",
  firmwareRevision: "00002a26-0000-1000-8000-00805f9b34fb",
  hardwareRevision: "00002a27-0000-1000-8000-00805f9b34fb",
} as const;

export const DeviceMode = {
  /** Send force continuously. */
  Stream: 0x04,
  /** Zero the scale at the current load. */
  Tare: 0x05,
  /** Send force only while the load is above the threshold. */
  QuickStart: 0x06,
  /** Stop sending; lowest power. */
  Idle: 0x07,
} as const;
export type DeviceMode = (typeof DeviceMode)[keyof typeof DeviceMode];

/** Raw counts per pound-force, for both force samples and the threshold. */
export const COUNTS_PER_LB = 100;

const MAX_UINT24 = 0xff_ffff;
const KG_PER_LB = 0.45359237;
const NEWTONS_PER_KG = 9.80665;

export const lbToKg = (lb: number): number => lb * KG_PER_LB;
export const kgToLb = (kg: number): number => kg / KG_PER_LB;
export const lbToNewtons = (lb: number): number => lb * KG_PER_LB * NEWTONS_PER_KG;

/**
 * Decode a force notification into pounds.
 *
 * Layout: uint16 BE sample count, then that many uint24 BE samples.
 * @throws RangeError if the packet is shorter than its sample count says.
 */
export function decodeForcePacket(data: DataView): number[] {
  if (data.byteLength < 2) throw new RangeError(`Force packet too short: ${data.byteLength} bytes`);
  const count = data.getUint16(0);
  if (data.byteLength < 2 + count * 3) {
    throw new RangeError(`Force packet claims ${count} samples but has ${data.byteLength} bytes`);
  }
  return Array.from({ length: count }, (_, i) => {
    const at = 2 + i * 3;
    return ((data.getUint8(at) << 16) | data.getUint16(at + 1)) / COUNTS_PER_LB;
  });
}

/** Encode a Quick Start threshold as uint24 BE hundredths of a pound. */
export function encodeThreshold(lb: number): Uint8Array<ArrayBuffer> {
  const raw = Math.round(lb * COUNTS_PER_LB);
  if (!Number.isFinite(raw) || raw < 0 || raw > MAX_UINT24) {
    throw new RangeError(`Threshold out of range: ${lb} lb`);
  }
  return new Uint8Array([raw >> 16, (raw >> 8) & 0xff, raw & 0xff]);
}
