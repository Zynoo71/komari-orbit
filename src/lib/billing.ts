import type { AssetCurrency, DisplayNode } from "@/types/komari";

const CURRENCY_SYMBOLS: Record<AssetCurrency, string> = {
  CNY: "¥",
  USD: "$",
  HKD: "HK$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  RUB: "₽",
  CHF: "CHF",
  INR: "₹",
  VND: "₫",
  THB: "฿",
  CAD: "C$",
};

const SYMBOL_TO_CODE: Record<string, AssetCurrency> = {
  "¥": "CNY",
  "￥": "CNY",
  cny: "CNY",
  rmb: "CNY",
  $: "USD",
  usd: "USD",
  hk$: "HKD",
  hkd: "HKD",
  "€": "EUR",
  eur: "EUR",
  "£": "GBP",
  gbp: "GBP",
  jpy: "JPY",
  "₽": "RUB",
  rub: "RUB",
  chf: "CHF",
  "₹": "INR",
  inr: "INR",
  "₫": "VND",
  vnd: "VND",
  "฿": "THB",
  thb: "THB",
  c$: "CAD",
  cad: "CAD",
};

/** Fallback rates relative to USD */
const RATES_TO_USD: Record<AssetCurrency, number> = {
  USD: 1,
  CNY: 7.22,
  HKD: 7.8,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 153,
  RUB: 92,
  CHF: 0.88,
  INR: 84,
  VND: 25400,
  THB: 34.5,
  CAD: 1.38,
};

export function normalizeCurrency(raw?: string): AssetCurrency {
  if (!raw?.trim()) return "CNY";
  return SYMBOL_TO_CODE[raw.trim().toLowerCase()] ?? "CNY";
}

export function convertCurrency(
  amount: number,
  fromRaw: string | undefined,
  to: AssetCurrency
): number {
  const from = normalizeCurrency(fromRaw);
  if (from === to) return amount;
  const inUsd = amount / (RATES_TO_USD[from] || 1);
  return inUsd * (RATES_TO_USD[to] || 1);
}

export function formatMoney(amount: number, currency: AssetCurrency): string {
  const sym = CURRENCY_SYMBOLS[currency] ?? currency;
  const formatted =
    Math.abs(amount) >= 1000
      ? amount.toLocaleString("zh-CN", { maximumFractionDigits: 0 })
      : amount.toFixed(1).replace(/\.0$/, "");
  return `${sym}${formatted}`;
}

export function isPaidPrice(price: number): boolean {
  return Number.isFinite(price) && price > 0;
}

export function getDaysUntilExpired(expiredAt: string | null): number | null {
  if (!expiredAt) return null;
  const ts = new Date(expiredAt).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return null;
  // Far future dates (> 2099) mean long-term / permanent
  if (new Date(ts).getUTCFullYear() >= 2099) return Infinity;
  return Math.ceil((ts - Date.now()) / 86_400_000);
}

export function getRemainingValue(
  price: number,
  billingCycle: number,
  expiredAt: string | null
): number {
  if (!isPaidPrice(price) || billingCycle <= 0) return 0;
  const days = getDaysUntilExpired(expiredAt);
  if (days === null || days === Infinity) return price;
  if (days <= 0) return 0;
  return price * Math.min(1, days / billingCycle);
}

export function formatPriceCycle(
  price: number,
  cycle: number,
  currencyRaw?: string
): string {
  if (price === -1) return "免费";
  if (!isPaidPrice(price)) return "";
  const code = normalizeCurrency(currencyRaw);
  const sym = CURRENCY_SYMBOLS[code] ?? currencyRaw ?? "¥";
  const unit =
    cycle >= 360
      ? "年"
      : cycle >= 175
        ? "半年"
        : cycle >= 85
          ? "季"
          : cycle >= 28
            ? "月"
            : `${cycle}天`;
  return `${sym}${Number(price.toFixed(2))}/${unit}`;
}

export function calcAssetTotals(
  nodes: DisplayNode[],
  targetCurrency: AssetCurrency
) {
  let totalValue = 0;
  let remainingValue = 0;
  let monthlyEquivalent = 0;
  let paidCount = 0;

  for (const node of nodes) {
    if (!isPaidPrice(node.price)) continue;
    paidCount += 1;
    const price = convertCurrency(node.price, node.currency, targetCurrency);
    totalValue += price;
    const rem = getRemainingValue(node.price, node.billing_cycle, node.expired_at);
    remainingValue += convertCurrency(rem, node.currency, targetCurrency);
    if (node.billing_cycle > 0) {
      monthlyEquivalent += (price / node.billing_cycle) * 30;
    }
  }

  return {
    totalValue,
    remainingValue,
    monthlyEquivalent,
    paidCount,
    currency: targetCurrency,
  };
}
