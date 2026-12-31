import { describe, expect, it } from "vitest";
import { decodeForcePacket, encodeThreshold, kgToLb, lbToKg, lbToNewtons } from "../src/index.js";

const packet = (...bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);

describe("decodeForcePacket", () => {
  it("decodes every sample in hundredths of a pound", () => {
    expect(decodeForcePacket(packet(0, 3, 0, 1, 2, 0, 2, 12, 0, 0, 244))).toEqual([2.58, 5.24, 2.44]);
  });

  it("weights the high byte by 65536, not the 32768 printed in the vendor PDF", () => {
    expect(decodeForcePacket(packet(0, 1, 1, 0, 0))).toEqual([655.36]);
  });

  it("decodes a packet captured from an unloaded board", () => {
    const captured = packet(0, 5, 0, 0, 5, 0, 0, 3, 0, 0, 2, 0, 0, 6, 0, 0, 3);
    expect(decodeForcePacket(captured)).toEqual([0.05, 0.03, 0.02, 0.06, 0.03]);
  });

  it("respects the DataView offset", () => {
    const buffer = new Uint8Array([9, 9, 0, 1, 0, 0, 100]).buffer;
    expect(decodeForcePacket(new DataView(buffer, 2))).toEqual([1]);
  });

  it("ignores padding, as in the all-zero value read while idle", () => {
    expect(decodeForcePacket(new DataView(new ArrayBuffer(20)))).toEqual([]);
  });

  it("rejects truncated packets", () => {
    expect(() => decodeForcePacket(packet(0))).toThrow(RangeError);
    expect(() => decodeForcePacket(packet(0, 2, 0, 0, 1))).toThrow(RangeError);
  });
});

describe("encodeThreshold", () => {
  it("encodes hundredths of a pound, big-endian", () => {
    expect([...encodeThreshold(25)]).toEqual([0x00, 0x09, 0xc4]);
    expect([...encodeThreshold(700)]).toEqual([0x01, 0x11, 0x70]);
  });

  it.each([-1, NaN, Infinity, 200_000])("rejects %s", (lb) => {
    expect(() => encodeThreshold(lb)).toThrow(RangeError);
  });
});

it("converts units", () => {
  expect(lbToKg(100)).toBeCloseTo(45.359);
  expect(kgToLb(lbToKg(12.5))).toBeCloseTo(12.5);
  expect(lbToNewtons(1)).toBeCloseTo(4.448);
});
