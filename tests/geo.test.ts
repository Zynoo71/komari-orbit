import { describe, expect, test } from "bun:test";
import { resolveNodeGeo, resolvePingTargetGeo } from "../src/lib/geo";
import { unresolvedCountryHubs } from "../src/lib/geo/matcher";
import { getRegionCode } from "../src/lib/region";

type NodeCase = [name: string, region: string, extra: { tags?: string; group?: string }, label: string, source: string];

const NODE_CASES: NodeCase[] = [
  ["US-LAX-01", "🇺🇸", {}, "Los Angeles", "name"],
  ["Server in LA", "🇺🇸", {}, "Los Angeles", "name"],
  ["日本 大阪", "🇯🇵", {}, "Osaka", "name"],
  ["HK-CN2-GIA", "🇭🇰", {}, "Hong Kong", "name"],
  ["Tencent-CN", "🇨🇳", {}, "Shanghai", "region"],
  ["Oregon-01", "🇺🇸", {}, "Oregon", "name"],
  ["aws us-west-2", "🇺🇸", {}, "Oregon", "name"],
  ["Austin Edge", "🇺🇸", {}, "Austin", "name"],
  ["LosAngeles", "🇺🇸", {}, "Los Angeles", "name"],
  ["infra-node", "🇩🇪", {}, "Frankfurt", "region"],
  ["business-1", "🇸🇬", {}, "Singapore", "region"],
  ["US-1", "🇺🇸", { tags: "Oregon;IPv6" }, "Oregon", "tags"],
  ["US-2", "🇺🇸", { group: "Ashburn" }, "Ashburn", "group"],
  ["Tokyo→LA relay", "🇯🇵", {}, "Tokyo", "name"],
  ["Box", "🇲🇽", {}, "Mexico City", "region"],
  ["Germany box", "", {}, "Frankfurt", "country"],
  ["???", "", {}, "Unknown", "fallback"],
];

describe("resolveNodeGeo", () => {
  test.each(NODE_CASES)("%s %s %o → %s (%s)", (name, region, extra, label, source) => {
    const geo = resolveNodeGeo({ name, region, ...extra });
    expect([geo.label, geo.source]).toEqual([label, source]);
  });
});

describe("resolvePingTargetGeo", () => {
  test.each([
    [{ taskName: "x", explicitGeo: "34.05, -118.24" }, [-118.24, 34.05], "explicit"],
    [{ taskName: "Frankfurt ICMP" }, [8.68, 50.11], "task"],
    [{ taskName: "ping-1", labelHint: "Tokyo" }, [139.69, 35.69], "label"],
    [{ taskName: "ping-1", defaultHub: "上海" }, [121.47, 31.23], "default"],
  ] as const)("%o", (target, coord, source) => {
    const geo = resolvePingTargetGeo(target);
    expect([geo.coord, geo.source]).toEqual([[...coord], source]);
  });
});

test("every country hub points at a known city", () => {
  expect(unresolvedCountryHubs()).toEqual([]);
});

test("getRegionCode decodes any flag", () => {
  expect(["🇲🇽", "🇺🇸", "us", ""].map(getRegionCode)).toEqual(["MX", "US", "US", ""]);
});
