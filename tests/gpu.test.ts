import { describe, expect, test } from "bun:test";
import {
  formatGpuShortName,
  formatTemperature,
  getGpuFullLabel,
  getGpuMaxTemp,
  getGpuMemoryTotals,
  getGpuSummaryLabel,
  hasGpuDisplay,
  hasLiveGpuTelemetry,
  isRealGpuName,
  normalizeLoadHistory,
  parseLiveGpu,
} from "../src/lib/gpu";
import { mergeFresher, toLiveStatus } from "../src/lib/live-status";

const GiB = 1024 ** 3;

describe("parseLiveGpu", () => {
  test("parses WS nested object with detailed_info", () => {
    const gpu = parseLiveGpu({
      gpu: {
        count: 1,
        average_usage: 42.5,
        detailed_info: [
          {
            name: "NVIDIA GeForce RTX 4090",
            memory_total: 24 * GiB,
            memory_used: 8 * GiB,
            utilization: 43,
            temperature: 55.25,
          },
        ],
      },
    });
    expect(gpu).toEqual({
      count: 1,
      average_usage: 42.5,
      devices: [
        {
          index: 0,
          name: "NVIDIA GeForce RTX 4090",
          utilization: 43,
          memory_used: 8 * GiB,
          memory_total: 24 * GiB,
          temperature: 55.25,
        },
      ],
    });
  });

  test("parses direct array format and computes average_usage", () => {
    const gpu = parseLiveGpu({
      gpu: [
        { name: "NVIDIA L40S", usage: 80, mem_used: 16 * GiB, mem_total: 48 * GiB, temp: 62 },
        { name: "NVIDIA L40S", usage: 40, mem_used: 8 * GiB, mem_total: 48 * GiB, temp: 0 },
      ],
    });
    expect(gpu?.count).toBe(2);
    expect(gpu?.average_usage).toBe(60);
    expect(gpu?.devices[1].temperature).toBeNull();
    expect(getGpuMemoryTotals(gpu)).toEqual({ used: 24 * GiB, total: 96 * GiB });
    expect(getGpuMaxTemp(gpu)).toBe(62);
  });

  test("handles flat RPC scalar only when > 0 and ignores empty/zero gpu objects", () => {
    expect(parseLiveGpu({ gpu: 35.5 })).toEqual({ count: 1, average_usage: 35.5, devices: [] });
    expect(parseLiveGpu({ gpu: 0 })).toBeUndefined();
    expect(parseLiveGpu({ gpu: { count: 0, average_usage: 0, detailed_info: [] } })).toBeUndefined();
    expect(parseLiveGpu({})).toBeUndefined();
  });
});

describe("mergeFresher with GPU telemetry", () => {
  test("preserves detailed GPU devices when equal-timestamp flat RPC frame arrives", () => {
    const ts = "2026-12-18T12:00:00Z";
    const wsFrame = {
      n1: toLiveStatus(
        {
          updated_at: ts,
          cpu: { usage: 20 },
          gpu: {
            count: 1,
            average_usage: 50,
            detailed_info: [
              { name: "RTX 4090", utilization: 50, memory_used: 4 * GiB, memory_total: 24 * GiB, temperature: 61.5 },
            ],
          },
        },
        true
      ),
    };
    const rpcFrame = {
      n1: toLiveStatus({ time: ts, cpu: 20, gpu: 50 }, true),
    };
    const merged = mergeFresher(wsFrame, rpcFrame);
    expect(merged.n1.gpu?.devices).toHaveLength(1);
    expect(merged.n1.gpu?.devices[0].name).toBe("RTX 4090");
  });
});

describe("normalizeLoadHistory", () => {
  test("normalizes gpu_devices map and sorts records ascending", () => {
    const res = normalizeLoadHistory({
      records: [{ time: "2026-12-18T10:00:00Z", cpu: 10, ram: 100, disk: 200, net_in: 1, net_out: 2, gpu: 45 }],
      has_gpu_data: true,
      gpu_devices: {
        "1": {
          device_name: "NVIDIA L40S",
          records: [
            { time: "2026-12-18T10:05:00Z", utilization: 70, mem_used: 10, mem_total: 100, temperature: 64.2 },
            { time: "2026-12-18T10:00:00Z", utilization: 30, mem_used: 5, mem_total: 100, temperature: 51.0 },
          ],
        },
        "0": {
          device_name: "NVIDIA L40S",
          records: [{ time: "2026-12-18T10:00:00Z", utilization: 60, mem_used: 20, mem_total: 100, temperature: 58.5 }],
        },
      },
    });
    expect(res.has_gpu_data).toBe(true);
    expect(res.gpu_devices.map((d) => d.device_index)).toEqual([0, 1]);
    expect(res.gpu_devices[1].records.map((r) => r.utilization)).toEqual([30, 70]);
  });

  test("normalizes gpu_devices array and falls back to aggregated gpu records", () => {
    const fromArray = normalizeLoadHistory({
      records: [],
      gpu_devices: [
        {
          index: 0,
          name: "RTX 4090",
          records: [{ time: "2026-12-18T10:00:00Z", usage: 22, memory_used: 2, memory_total: 24 }],
        },
      ],
    });
    expect(fromArray.has_gpu_data).toBe(true);
    expect(fromArray.gpu_devices[0].records[0]).toMatchObject({ utilization: 22, temperature: null });

    const headless = normalizeLoadHistory({
      records: [{ time: "2026-12-18T10:00:00Z", cpu: 10, ram: 1, disk: 1, net_in: 0, net_out: 0, gpu: 0 }],
    });
    expect(headless.has_gpu_data).toBe(false);
  });
});

describe("GPU formatting helpers", () => {
  test("shortens vendor prefixes and formats multi-GPU labels", () => {
    expect(formatGpuShortName("NVIDIA GeForce RTX 4090")).toBe("RTX 4090");
    expect(formatGpuShortName("NVIDIA Tesla T4")).toBe("T4");
    expect(formatGpuShortName("NVIDIA L40S")).toBe("L40S");
    expect(formatGpuShortName("AMD Radeon RX 7900 XTX")).toBe("RX 7900 XTX");
    expect(formatTemperature(55.25)).toBe("55.3°C");

    const single = { gpu_name: "NVIDIA GeForce RTX 4090" };
    expect(hasGpuDisplay(single)).toBe(true);
    expect(getGpuSummaryLabel(single)).toBe("RTX 4090");
    expect(getGpuFullLabel(single)).toBe("NVIDIA GeForce RTX 4090");

    const dual = {
      gpu_name: "NVIDIA L40S",
      gpu: { count: 2, average_usage: 50, devices: [] },
    };
    expect(getGpuSummaryLabel(dual)).toBe("2× L40S");
    expect(getGpuFullLabel(dual)).toBe("2× NVIDIA L40S");
    expect(hasGpuDisplay({ gpu_name: "" })).toBe(false);
    expect(hasGpuDisplay({ gpu_name: "None" })).toBe(false);
    expect(hasGpuDisplay({ gpu_name: "bochs-drm" })).toBe(false);
    expect(hasGpuDisplay({ gpu_name: "Red Hat, Inc. Virtio GPU" })).toBe(false);
    expect(hasGpuDisplay({ gpu_name: "VMware SVGA II Adapter" })).toBe(false);
    expect(isRealGpuName("NVIDIA GeForce RTX 5080")).toBe(true);
    expect(isRealGpuName("GTX 1070")).toBe(true);
    expect(hasLiveGpuTelemetry({ gpu: undefined })).toBe(false);
    expect(
      parseLiveGpu({
        gpu: {
          count: 1,
          average_usage: 0,
          detailed_info: [{ name: "bochs-drm", utilization: 0, memory_used: 0, memory_total: 0, temperature: 0 }],
        },
      })
    ).toBeUndefined();
  });
});
