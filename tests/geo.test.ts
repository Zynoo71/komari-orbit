import { describe, expect, test } from "bun:test";
import { resolveNodeGeo, resolvePingTargetGeo } from "../src/lib/geo";
import { unresolvedCountryHubs } from "../src/lib/geo/matcher";
import { getRegionCode } from "../src/lib/region";

type NodeCase = [name: string, region: string, extra: { tags?: string; group?: string }, label: string, source: string];

const NODE_CASES: NodeCase[] = [
  ["US-LAX-01", "🇺🇸", {}, "洛杉矶", "name"],
  ["Server in LA", "🇺🇸", {}, "洛杉矶", "name"],
  ["日本 大阪", "🇯🇵", {}, "大阪", "name"],
  ["HK-CN2-GIA", "🇭🇰", {}, "香港", "name"],
  ["Tencent-CN", "🇨🇳", {}, "上海", "region"],
  ["Oregon-01", "🇺🇸", {}, "俄勒冈", "name"],
  ["aws us-west-2", "🇺🇸", {}, "俄勒冈", "name"],
  ["Austin Edge", "🇺🇸", {}, "奥斯汀", "name"],
  ["LosAngeles", "🇺🇸", {}, "洛杉矶", "name"],
  ["infra-node", "🇩🇪", {}, "法兰克福", "region"],
  ["business-1", "🇸🇬", {}, "新加坡", "region"],
  ["US-1", "🇺🇸", { tags: "Oregon;IPv6" }, "俄勒冈", "tags"],
  ["US-2", "🇺🇸", { group: "Ashburn" }, "阿什本", "group"],
  ["Tokyo→LA relay", "🇯🇵", {}, "东京", "name"],
  ["Box", "🇲🇽", {}, "墨西哥城", "region"],
  ["Germany box", "", {}, "法兰克福", "country"],
  ["???", "", {}, "未知", "fallback"],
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
