import { describe, expect, test } from "bun:test";
import { resolveNodeGeo } from "../src/lib/geo";
import { locateClientsByIp, type IpGeoProvider, type IpGeoRecord } from "../src/lib/geo/ip-locate";
import { parseNodeGeoJson, serializeNodeGeo } from "../src/lib/geo/overrides";

// Shapes taken from real get.geojs.io answers
const RECORDS: IpGeoRecord[] = [
  { ip: "45.33.32.156", city: "Fremont", cc: "US", lat: 37.5483, lon: -121.9886, accuracyKm: 20 },
  { ip: "5.9.0.1", city: "Falkenstein", cc: "DE", lat: 50.4777, lon: 12.3649, accuracyKm: 20 },
  { ip: "8.8.8.8", city: "", cc: "US", lat: 37.751, lon: -97.822, accuracyKm: 1000 }, // country-only
  { ip: "1.1.1.1", city: "", cc: "", lat: NaN, lon: NaN, accuracyKm: Infinity },      // "nil"
];

const fakeProvider: IpGeoProvider = {
  name: "fake",
  batchSize: 2,
  lookup: async (ips) => RECORDS.filter((r) => ips.includes(r.ip)),
};

describe("locateClientsByIp", () => {
  test("keeps reliable city answers, drops country-only and empty ones", async () => {
    const located = await locateClientsByIp(
      [
        { uuid: "a", name: "a", ipv4: "45.33.32.156" },
        { uuid: "b", name: "b", ipv4: "5.9.0.1" },
        { uuid: "c", name: "c", ipv4: "8.8.8.8" },
        { uuid: "d", name: "d", ipv4: "1.1.1.1" },
        { uuid: "e", name: "e" },
      ],
      fakeProvider
    );
    expect(Object.keys(located).sort()).toEqual(["a", "b"]);
    // Fremont is ~25 km from San Jose → localized label; coords rounded to 0.1°
    expect(located.a).toMatchObject({ label: "圣何塞", coord: [-122, 37.5], source: "ip" });
    expect(located.b).toMatchObject({ label: "法尔肯施泰因", coord: [12.4, 50.5] });
  });
});

describe("overrides", () => {
  test("override beats name matching", () => {
    const overrides = parseNodeGeoJson(
      serializeNodeGeo({ n1: { label: "Reno", coord: [-119.8, 39.5], source: "ip", at: "" } })
    );
    const geo = resolveNodeGeo({ uuid: "n1", name: "US-LAX-01", region: "🇺🇸" }, { overrides });
    expect([geo.label, geo.source]).toEqual(["Reno", "ip"]);
  });

  test("malformed JSON and entries are dropped, not thrown", () => {
    expect(parseNodeGeoJson("{oops")).toEqual({});
    expect(
      Object.keys(
        parseNodeGeoJson(
          JSON.stringify({ nodes: { ok: { label: "x", coord: [1, 2], source: "manual" }, bad: { label: "y", coord: [999, 0], source: "ip" } } })
        )
      )
    ).toEqual(["ok"]);
  });
});
