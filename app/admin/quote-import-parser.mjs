const serviceHeaderKeywords = ["服務項目", "設計項目", "工作項目", "品項名稱", "項目名稱", "服務內容", "內容說明", "項目", "品項", "服務"];
const priceHeaderKeywords = ["總金額", "總價", "小計", "金額", "報價", "費用", "價格", "單價"];
const ignoredServiceKeywords = ["合計", "小計", "總計", "未稅", "稅額", "營業稅", "含稅", "折扣", "總金額", "應付金額", "備註", "說明", "付款方式", "有效期限", "報價日期", "項次", "編號", "序號"];

function cellText(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
}

function headerText(value) {
  return cellText(value).replace(/[\s:：()（）【】\[\]]+/g, "").toLocaleLowerCase("zh-Hant");
}

function headerScore(value, keywords) {
  const normalized = headerText(value);
  if (!normalized) return 0;
  return keywords.reduce((best, keyword, index) => {
    const normalizedKeyword = headerText(keyword);
    if (normalized === normalizedKeyword) return Math.max(best, 100 - index);
    if (normalized.includes(normalizedKeyword)) return Math.max(best, 60 - index);
    return best;
  }, 0);
}

function parsePrice(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? Math.min(99_999_999, Math.round(value)) : null;
  }
  const text = cellText(value);
  if (!text) return null;
  const matched = text.replace(/[，]/g, ",").match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!matched) return null;
  const amount = Number(matched[0].replaceAll(",", ""));
  return Number.isFinite(amount) && amount >= 0 ? Math.min(99_999_999, Math.round(amount)) : null;
}

function cleanService(value) {
  const service = cellText(value).replace(/^\s*\d+[.、)）\-]\s*/, "").slice(0, 80).trim();
  const normalized = headerText(service);
  if (!service || /^\d+(?:\.\d+)?$/.test(service) || ignoredServiceKeywords.some((keyword) => normalized.startsWith(headerText(keyword)))) return "";
  if (serviceHeaderKeywords.some((keyword) => headerText(service) === headerText(keyword))) return "";
  return service;
}

export function quoteServiceKey(value) {
  return cellText(value).replace(/\s+/g, "").replace(/[／/]/g, "/").toLocaleLowerCase("zh-Hant");
}

function combineItems(items) {
  const combined = new Map();
  for (const item of items) {
    if (!item.service || item.price === null) continue;
    const key = quoteServiceKey(item.service);
    const existing = combined.get(key);
    if (existing) existing.price = Math.min(99_999_999, existing.price + item.price);
    else combined.set(key, { service: item.service, price: item.price });
    if (combined.size >= 30) break;
  }
  return Array.from(combined.values());
}

function findHeader(rows) {
  let best = null;
  rows.slice(0, 40).forEach((row, rowIndex) => {
    if (!Array.isArray(row)) return;
    let serviceIndex = -1;
    let serviceScore = 0;
    let priceIndex = -1;
    let priceScore = 0;
    row.slice(0, 40).forEach((cell, columnIndex) => {
      const nextServiceScore = headerScore(cell, serviceHeaderKeywords);
      if (nextServiceScore > serviceScore) {
        serviceScore = nextServiceScore;
        serviceIndex = columnIndex;
      }
      const nextPriceScore = headerScore(cell, priceHeaderKeywords);
      if (nextPriceScore > priceScore) {
        priceScore = nextPriceScore;
        priceIndex = columnIndex;
      }
    });
    if (serviceIndex < 0 || priceIndex < 0 || serviceIndex === priceIndex) return;
    const score = serviceScore + priceScore;
    if (!best || score > best.score) best = { rowIndex, serviceIndex, priceIndex, score };
  });
  return best;
}

function parseWithHeader(rows, header) {
  const items = [];
  for (const row of rows.slice(header.rowIndex + 1, header.rowIndex + 301)) {
    if (!Array.isArray(row)) continue;
    const service = cleanService(row[header.serviceIndex]);
    const price = parsePrice(row[header.priceIndex]);
    if (service && price !== null) items.push({ service, price });
  }
  return combineItems(items);
}

function parseWithoutHeader(rows) {
  const items = [];
  for (const row of rows.slice(0, 300)) {
    if (!Array.isArray(row)) continue;
    const cells = row.slice(0, 40);
    let priceIndex = -1;
    let price = null;
    for (let index = cells.length - 1; index >= 0; index -= 1) {
      const candidate = parsePrice(cells[index]);
      if (candidate !== null) {
        priceIndex = index;
        price = candidate;
        break;
      }
    }
    if (priceIndex <= 0 || price === null) continue;
    const service = cells.slice(0, priceIndex)
      .map(cleanService)
      .find((value) => value && /[\p{L}\p{Script=Han}]/u.test(value));
    if (service) items.push({ service, price });
  }
  return combineItems(items);
}

export function parseQuoteRows(rows) {
  if (!Array.isArray(rows)) return [];
  const header = findHeader(rows);
  const headerItems = header ? parseWithHeader(rows, header) : [];
  return headerItems.length ? headerItems : parseWithoutHeader(rows);
}
