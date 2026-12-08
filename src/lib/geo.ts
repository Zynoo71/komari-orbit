import { getRegionCode } from "./region";

export interface GeoPlace {
  label: string;
  /** [longitude, latitude] for d3-geo */
  coord: [number, number];
  aliases: string[];
}

/**
 * Curated coordinates [lon, lat] for major VPS / probe hubs & countries.
 * Used both to position server nodes on the globe and to infer ping arc targets.
 */
export const GEO_PLACES: GeoPlace[] = [
  // Mainland China hubs
  { label: "上海", coord: [121.47, 31.23], aliases: ["上海", "shanghai", "sha", "华东"] },
  { label: "北京", coord: [116.4, 39.9], aliases: ["北京", "beijing", "pek", "bjs", "华北"] },
  { label: "广州", coord: [113.26, 23.13], aliases: ["广州", "guangzhou", "can", "广东", "华南"] },
  { label: "深圳", coord: [114.06, 22.54], aliases: ["深圳", "shenzhen", "szx"] },
  { label: "杭州", coord: [120.15, 30.28], aliases: ["杭州", "hangzhou", "hgh", "浙江"] },
  { label: "成都", coord: [104.06, 30.67], aliases: ["成都", "chengdu", "ctu", "西南"] },
  { label: "重庆", coord: [106.55, 29.56], aliases: ["重庆", "chongqing"] },
  { label: "武汉", coord: [114.3, 30.59], aliases: ["武汉", "wuhan", "华中"] },
  { label: "南京", coord: [118.8, 32.06], aliases: ["南京", "nanjing", "江苏"] },
  { label: "镇江", coord: [119.45, 32.2], aliases: ["镇江", "zhenjiang"] },
  { label: "西安", coord: [108.94, 34.34], aliases: ["西安", "xian", "西北"] },
  { label: "青岛", coord: [120.38, 36.07], aliases: ["青岛", "qingdao", "山东"] },
  { label: "沈阳", coord: [123.43, 41.8], aliases: ["沈阳", "shenyang", "东北"] },
  { label: "福州", coord: [119.3, 26.08], aliases: ["福州", "fuzhou", "厦门", "福建"] },

  // Asia-Pacific hubs
  { label: "香港", coord: [114.17, 22.32], aliases: ["香港", "hongkong", "hong kong", "hkg", "hk"] },
  { label: "澳门", coord: [113.54, 22.19], aliases: ["澳门", "macau", "mo"] },
  { label: "台北", coord: [121.56, 25.03], aliases: ["台湾", "台北", "taiwan", "taipei", "tpe", "tw"] },
  { label: "东京", coord: [139.69, 35.69], aliases: ["东京", "tokyo", "nrt", "tyo", "日本", "japan", "jp"] },
  { label: "大阪", coord: [135.5, 34.69], aliases: ["大阪", "osaka", "kix"] },
  { label: "首尔", coord: [126.98, 37.57], aliases: ["首尔", "seoul", "icn", "韩国", "korea", "kr"] },
  { label: "新加坡", coord: [103.82, 1.35], aliases: ["新加坡", "singapore", "sin", "sgp", "sg"] },
  { label: "吉隆坡", coord: [101.69, 3.14], aliases: ["吉隆坡", "马来西亚", "malaysia", "kul", "my"] },
  { label: "曼谷", coord: [100.5, 13.75], aliases: ["曼谷", "泰国", "thailand", "bkk", "th"] },
  { label: "河内", coord: [105.85, 21.03], aliases: ["河内", "胡志明", "越南", "vietnam", "vn"] },
  { label: "雅加达", coord: [106.85, -6.2], aliases: ["雅加达", "印尼", "indonesia", "id"] },
  { label: "马尼拉", coord: [120.98, 14.6], aliases: ["马尼拉", "菲律宾", "philippines", "ph"] },
  { label: "孟买", coord: [72.88, 19.08], aliases: ["孟买", "印度", "india", "bom", "in"] },
  { label: "悉尼", coord: [151.21, -33.87], aliases: ["悉尼", "墨尔本", "澳大利亚", "australia", "syd", "au"] },
  { label: "奥克兰", coord: [174.76, -36.85], aliases: ["奥克兰", "新西兰", "new zealand", "nz"] },

  // North America hubs
  { label: "洛杉矶", coord: [-118.24, 34.05], aliases: ["洛杉矶", "los angeles", "lax", "la", "美西", "us-west"] },
  { label: "圣何塞", coord: [-121.89, 37.34], aliases: ["圣何塞", "san jose", "sjc", "sj", "硅谷", "旧金山", "sfo", "sf"] },
  { label: "西雅图", coord: [-122.33, 47.61], aliases: ["西雅图", "seattle", "sea"] },
  { label: "达拉斯", coord: [-96.8, 32.78], aliases: ["达拉斯", "dallas", "dfw"] },
  { label: "芝加哥", coord: [-87.63, 41.88], aliases: ["芝加哥", "chicago", "ord"] },
  { label: "纽约", coord: [-74.01, 40.71], aliases: ["纽约", "new york", "nyc", "ny", "ewr", "美东", "us-east", "阿什本", "ashburn", "virginia"] },
  { label: "迈阿密", coord: [-80.19, 25.76], aliases: ["迈阿密", "miami", "mia"] },
  { label: "多伦多", coord: [-79.38, 43.65], aliases: ["多伦多", "温哥华", "加拿大", "canada", "yyz", "yvr", "ca"] },

  // Europe hubs
  { label: "法兰克福", coord: [8.68, 50.11], aliases: ["法兰克福", "frankfurt", "fra", "德国", "germany", "de"] },
  { label: "伦敦", coord: [-0.13, 51.51], aliases: ["伦敦", "london", "lhr", "英国", "uk", "gb"] },
  { label: "阿姆斯特丹", coord: [4.9, 52.37], aliases: ["阿姆斯特丹", "amsterdam", "ams", "荷兰", "netherlands", "nl"] },
  { label: "巴黎", coord: [2.35, 48.86], aliases: ["巴黎", "paris", "cdg", "法国", "france", "fr"] },
  { label: "苏黎世", coord: [8.54, 47.37], aliases: ["苏黎世", "瑞士", "switzerland", "ch"] },
  { label: "卢森堡", coord: [6.13, 49.61], aliases: ["卢森堡", "luxembourg", "lu"] },
  { label: "斯德哥尔摩", coord: [18.07, 59.33], aliases: ["斯德哥尔摩", "瑞典", "sweden", "se"] },
  { label: "赫尔辛基", coord: [24.94, 60.17], aliases: ["赫尔辛基", "芬兰", "finland", "fi"] },
  { label: "维也纳", coord: [16.37, 48.21], aliases: ["维也纳", "奥地利", "austria", "at"] },
  { label: "华沙", coord: [21.01, 52.23], aliases: ["华沙", "波兰", "poland", "pl"] },
  { label: "马德里", coord: [-3.7, 40.42], aliases: ["马德里", "西班牙", "spain", "es"] },
  { label: "米兰", coord: [9.19, 45.46], aliases: ["米兰", "罗马", "意大利", "italy", "it"] },
  { label: "都柏林", coord: [-6.26, 53.35], aliases: ["都柏林", "爱尔兰", "ireland", "ie"] },
  { label: "莫斯科", coord: [37.62, 55.76], aliases: ["莫斯科", "圣彼得堡", "俄罗斯", "russia", "ru"] },
  { label: "伊斯坦布尔", coord: [28.98, 41.01], aliases: ["伊斯坦布尔", "土耳其", "turkey", "tr"] },

  // Middle East / South America / Fallbacks
  { label: "迪拜", coord: [55.27, 25.2], aliases: ["迪拜", "阿联酋", "dubai", "uae", "ae"] },
  { label: "圣保罗", coord: [-46.63, -23.55], aliases: ["圣保罗", "巴西", "brazil", "br"] },
  { label: "中国", coord: [116.4, 35.0], aliases: ["中国", "china", "cn"] },
  { label: "美国", coord: [-105.0, 39.5], aliases: ["美国", "usa", "us"] },
];

const COUNTRY_CODE_COORDS: Record<string, { label: string; coord: [number, number] }> = {
  CN: { label: "上海", coord: [121.47, 31.23] },
  HK: { label: "香港", coord: [114.17, 22.32] },
  MO: { label: "澳门", coord: [113.54, 22.19] },
  TW: { label: "台北", coord: [121.56, 25.03] },
  JP: { label: "东京", coord: [139.69, 35.69] },
  KR: { label: "首尔", coord: [126.98, 37.57] },
  SG: { label: "新加坡", coord: [103.82, 1.35] },
  US: { label: "洛杉矶", coord: [-118.24, 34.05] },
  CA: { label: "多伦多", coord: [-79.38, 43.65] },
  GB: { label: "伦敦", coord: [-0.13, 51.51] },
  DE: { label: "法兰克福", coord: [8.68, 50.11] },
  FR: { label: "巴黎", coord: [2.35, 48.86] },
  NL: { label: "阿姆斯特丹", coord: [4.9, 52.37] },
  CH: { label: "苏黎世", coord: [8.54, 47.37] },
  SE: { label: "斯德哥尔摩", coord: [18.07, 59.33] },
  FI: { label: "赫尔辛基", coord: [24.94, 60.17] },
  RU: { label: "莫斯科", coord: [37.62, 55.76] },
  AU: { label: "悉尼", coord: [151.21, -33.87] },
  NZ: { label: "奥克兰", coord: [174.76, -36.85] },
  IN: { label: "孟买", coord: [72.88, 19.08] },
  BR: { label: "圣保罗", coord: [-46.63, -23.55] },
  AE: { label: "迪拜", coord: [55.27, 25.2] },
  LU: { label: "卢森堡", coord: [6.13, 49.61] },
  IE: { label: "都柏林", coord: [-6.26, 53.35] },
  IT: { label: "米兰", coord: [9.19, 45.46] },
  ES: { label: "马德里", coord: [-3.7, 40.42] },
  PL: { label: "华沙", coord: [21.01, 52.23] },
  AT: { label: "维也纳", coord: [16.37, 48.21] },
  TR: { label: "伊斯坦布尔", coord: [28.98, 41.01] },
  MY: { label: "吉隆坡", coord: [101.69, 3.14] },
  TH: { label: "曼谷", coord: [100.5, 13.75] },
  VN: { label: "河内", coord: [105.85, 21.03] },
  ID: { label: "雅加达", coord: [106.85, -6.2] },
  PH: { label: "马尼拉", coord: [120.98, 14.6] },
};

function parseLatLon(raw: string): [number, number] | null {
  const m = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lon, lat];
}

export function resolveGeoText(text?: string | null): { label: string; coord: [number, number] } | null {
  if (!text?.trim()) return null;
  const trimmed = text.trim();

  const direct = parseLatLon(trimmed);
  if (direct) return { label: trimmed, coord: direct };

  const lower = trimmed.toLowerCase();
  // Prefer longer / more specific city matches first
  for (const place of GEO_PLACES) {
    for (const alias of place.aliases) {
      if (alias.length <= 2) {
        // Avoid accidental substring match for 2-letter codes like "in", "us", "de"
        const pattern = new RegExp(`(^|[^a-z])${alias}($|[^a-z])`, "i");
        if (pattern.test(lower)) {
          return { label: place.label, coord: place.coord };
        }
      } else if (lower.includes(alias.toLowerCase())) {
        return { label: place.label, coord: place.coord };
      }
    }
  }
  return null;
}

export function resolveNodeGeo(node: { name: string; region: string; group?: string; tags?: string }): {
  label: string;
  coord: [number, number];
} {
  // 1. Check city name inside node name / group first (e.g. "US-LAX-01" -> Los Angeles)
  const fromName = resolveGeoText(`${node.name} ${node.group ?? ""}`);
  if (fromName) return fromName;

  // 2. Fallback to region country code
  const code = getRegionCode(node.region);
  if (code && COUNTRY_CODE_COORDS[code]) {
    return COUNTRY_CODE_COORDS[code];
  }

  // 3. Fallback to region text
  const fromRegion = resolveGeoText(node.region);
  if (fromRegion) return fromRegion;

  return { label: "未知", coord: [114.17, 22.32] };
}

export function resolvePingTargetGeo(
  taskName: string,
  explicitGeo?: string,
  defaultHub = "上海",
  labelHint?: string
): { label: string; coord: [number, number] } {
  if (explicitGeo?.trim()) {
    const resolved = resolveGeoText(explicitGeo);
    if (resolved) return resolved;
  }

  const fromTask = resolveGeoText(taskName);
  if (fromTask) return fromTask;

  if (labelHint?.trim() && labelHint.trim() !== taskName.trim()) {
    const fromLabel = resolveGeoText(labelHint);
    if (fromLabel) return fromLabel;
  }

  // Carrier keywords without city default to representative hubs
  const lower = taskName.toLowerCase();
  if (lower.includes("电信") || lower.includes("telecom") || lower.includes("ctcc")) {
    return { label: "上海电信", coord: [121.47, 31.23] };
  }
  if (lower.includes("移动") || lower.includes("mobile") || lower.includes("cmcc")) {
    return { label: "广州移动", coord: [113.26, 23.13] };
  }
  if (lower.includes("联通") || lower.includes("unicom") || lower.includes("cucc")) {
    return { label: "北京联通", coord: [116.4, 39.9] };
  }
  if (lower.includes("cloudflare") || lower.includes("1.1.1.1")) {
    return { label: "Cloudflare", coord: [-122.42, 37.77] };
  }
  if (lower.includes("google") || lower.includes("8.8.8.8")) {
    return { label: "Google", coord: [-122.08, 37.39] };
  }

  const fallback = resolveGeoText(defaultHub);
  return fallback ?? { label: "上海", coord: [121.47, 31.23] };
}

export const PRESET_GEO_OPTIONS = GEO_PLACES.slice(0, 42).map((p) => p.label);
