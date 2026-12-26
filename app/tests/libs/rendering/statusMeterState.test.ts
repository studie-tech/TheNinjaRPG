import { expect, it } from "bun:test";
import { createStatusMeterState } from "@/libs/rendering/statusMeterState";

it("keeps repeated health reads from restarting the lost-health hold", () => {
  const meter = createStatusMeterState();
  meter.set(1);
  meter.set(0.5);
  expect(meter.value).toBe(0.5);
  expect(meter.trail).toBe(1);
  expect(meter.drain(400)).toBe(true);
  expect(meter.set(0.5)).toBe(false);
  meter.drain(100);
  expect(meter.trail).toBeLessThan(1);
  meter.set(0.2);
  expect(meter.trail).toBeGreaterThan(0.5);
  expect(meter.drain(16, true)).toBe(false);
  expect(meter.trail).toBe(0);
});

it("clamps invalid resource values and clears damage trails on healing", () => {
  const meter = createStatusMeterState();
  meter.set(2);
  expect(meter.value).toBe(1);
  meter.set(-1);
  expect(meter.value).toBe(0);
  meter.set(0.7);
  expect(meter.trail).toBe(0);
  meter.set(Number.NaN);
  expect(meter.value).toBe(0);
  for (let frame = 0; frame < 300; frame++) meter.drain(16);
  expect(meter.trail).toBeLessThanOrEqual(meter.value);
});
