const REGION_FLAG_REGEX = /[\u{1F1E0}-\u{1F1FF}]{2}/gu;

export interface RegionInfo {
  code: string;
  zh: string;
  en: string;
  emoji: string;
}

const REGION_MAP: Record<string, Omit<RegionInfo, "emoji">> = {
  "🇭🇰": { code: "HK", zh: "香港", en: "Hong Kong" },
  "🇨🇳": { code: "CN", zh: "中国", en: "China" },
  "🇺🇸": { code: "US", zh: "美国", en: "United States" },
  "🇯🇵": { code: "JP", zh: "日本", en: "Japan" },
  "🇰🇷": { code: "KR", zh: "韩国", en: "South Korea" },
  "🇸🇬": { code: "SG", zh: "新加坡", en: "Singapore" },
  "🇹🇼": { code: "TW", zh: "台湾", en: "Taiwan" },
  "🇬🇧": { code: "GB", zh: "英国", en: "United Kingdom" },
  "🇩🇪": { code: "DE", zh: "德国", en: "Germany" },
  "🇫🇷": { code: "FR", zh: "法国", en: "France" },
  "🇨🇦": { code: "CA", zh: "加拿大", en: "Canada" },
  "🇦🇺": { code: "AU", zh: "澳大利亚", en: "Australia" },
  "🇳🇱": { code: "NL", zh: "荷兰", en: "Netherlands" },
  "🇷🇺": { code: "RU", zh: "俄罗斯", en: "Russia" },
  "🇮🇳": { code: "IN", zh: "印度", en: "India" },
  "🇧🇷": { code: "BR", zh: "巴西", en: "Brazil" },
  "🇻🇳": { code: "VN", zh: "越南", en: "Vietnam" },
  "🇹🇭": { code: "TH", zh: "泰国", en: "Thailand" },
  "🇲🇾": { code: "MY", zh: "马来西亚", en: "Malaysia" },
  "🇮🇩": { code: "ID", zh: "印尼", en: "Indonesia" },
  "🇵🇭": { code: "PH", zh: "菲律宾", en: "Philippines" },
  "🇹🇷": { code: "TR", zh: "土耳其", en: "Turkey" },
  "🇮🇹": { code: "IT", zh: "意大利", en: "Italy" },
  "🇪🇸": { code: "ES", zh: "西班牙", en: "Spain" },
  "🇨🇭": { code: "CH", zh: "瑞士", en: "Switzerland" },
  "🇸🇪": { code: "SE", zh: "瑞典", en: "Sweden" },
  "🇳🇴": { code: "NO", zh: "挪威", en: "Norway" },
  "🇫🇮": { code: "FI", zh: "芬兰", en: "Finland" },
  "🇵🇱": { code: "PL", zh: "波兰", en: "Poland" },
  "🇲🇴": { code: "MO", zh: "澳门", en: "Macau" },
  "🇳🇿": { code: "NZ", zh: "新西兰", en: "New Zealand" },
  "🇮🇪": { code: "IE", zh: "爱尔兰", en: "Ireland" },
  "🇦🇪": { code: "AE", zh: "阿联酋", en: "UAE" },
  "🇱🇺": { code: "LU", zh: "卢森堡", en: "Luxembourg" },
  "🇦🇹": { code: "AT", zh: "奥地利", en: "Austria" },
};

const ALIAS_TO_EMOJI: Record<string, string> = {};
for (const [emoji, info] of Object.entries(REGION_MAP)) {
  ALIAS_TO_EMOJI[info.code.toLowerCase()] = emoji;
  ALIAS_TO_EMOJI[info.en.toLowerCase()] = emoji;
  ALIAS_TO_EMOJI[info.zh] = emoji;
}
Object.assign(ALIAS_TO_EMOJI, {
  uk: "🇬🇧",
  usa: "🇺🇸",
  hongkong: "🇭🇰",
  korea: "🇰🇷",
  台灣: "🇹🇼",
  澳門: "🇲🇴",
});

export function resolveRegion(region?: string | null): RegionInfo | null {
  if (!region?.trim()) return null;
  const trimmed = region.trim();
  if (REGION_MAP[trimmed]) return { emoji: trimmed, ...REGION_MAP[trimmed] };

  const match = trimmed.match(REGION_FLAG_REGEX)?.[0];
  if (match && REGION_MAP[match]) return { emoji: match, ...REGION_MAP[match] };

  const lower = trimmed.toLowerCase();
  const byAlias = ALIAS_TO_EMOJI[lower];
  if (byAlias && REGION_MAP[byAlias]) {
    return { emoji: byAlias, ...REGION_MAP[byAlias] };
  }
  return null;
}

const REGIONAL_INDICATOR_A = 0x1f1e6;

/** 🇲🇽 → "MX": each regional indicator symbol maps onto a letter A–Z */
const flagToCode = (flag: string): string =>
  String.fromCharCode(...[...flag].map((ch) => ch.codePointAt(0)! - REGIONAL_INDICATOR_A + 65));

const codeFromFlag = (region: string): string | undefined =>
  region.match(REGION_FLAG_REGEX)?.map(flagToCode)[0];

const codeFromText = (region: string): string | undefined =>
  /^[a-z]{2}$/i.test(region) ? region.toUpperCase() : undefined;

export function getRegionCode(region?: string | null): string {
  const trimmed = region?.trim() ?? "";
  return resolveRegion(trimmed)?.code ?? codeFromFlag(trimmed) ?? codeFromText(trimmed) ?? "";
}

export function getRegionEmoji(region?: string | null): string {
  return resolveRegion(region)?.emoji || region?.trim() || "🌐";
}

export function getRegionLabel(region?: string | null): string {
  return resolveRegion(region)?.zh || region?.trim() || "未知地区";
}

export function getFlagImage(region?: string | null): string | null {
  const code = getRegionCode(region);
  return code ? `/images/flags/${code}.svg` : null;
}
