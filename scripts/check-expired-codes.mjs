// Read-only report of published discount codes that look expired or broken.
// Usage: npm run check:expired-codes -- [--store-pages] [--input offers.json] [--out report.md]
// Never writes to Supabase, never requests affiliate links. Not scheduled anywhere.
import { readFileSync, writeFileSync } from "node:fs";
import { evaluateOffers } from "../src/features/code-expiry-check/evaluate.ts";
import { checkStorePage } from "../src/features/code-expiry-check/store-page.ts";
import { renderReport } from "../src/features/code-expiry-check/report.ts";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

async function loadFromSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (e.g. node --env-file=.env.local), or pass --input.");
  }

  const headers = { apikey: key, authorization: `Bearer ${key}` };
  const get = async (path) => {
    const res = await fetch(`${url}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`Supabase GET ${path.split("?")[0]} failed: HTTP ${res.status}`);
    return res.json();
  };

  const offers = await get(
    "offers?select=id,title,discount_code,status,ends_at,terms,description,last_verified_at,stores(name,website_url)&status=eq.published&discount_code=not.is.null",
  );
  const feedback = await get("coupon_feedback?select=offer_id,worked");
  const counts = new Map();
  for (const row of feedback) {
    const c = counts.get(row.offer_id) ?? { positive: 0, total: 0 };
    c.total += 1;
    if (row.worked) c.positive += 1;
    counts.set(row.offer_id, c);
  }

  return offers.map((o) => ({
    id: o.id,
    title: o.title,
    storeName: o.stores?.name ?? "?",
    storeUrl: o.stores?.website_url ?? null,
    code: o.discount_code,
    status: o.status,
    endsAt: o.ends_at,
    terms: o.terms,
    description: o.description ?? "",
    lastVerifiedAt: o.last_verified_at,
    feedbackPositive: counts.get(o.id)?.positive ?? 0,
    feedbackTotal: counts.get(o.id)?.total ?? 0,
  }));
}

const inputPath = value("--input");
const offers = (inputPath ? JSON.parse(readFileSync(inputPath, "utf8")) : await loadFromSupabase()).filter(
  (o) => o.status === "published" && o.code,
);

const storePages = new Map();
if (flag("--store-pages")) {
  // Sequential, one request per offer, to stay polite.
  for (const o of offers.filter((x) => x.storeUrl)) {
    storePages.set(o.id, await checkStorePage(o.storeUrl, o.code));
  }
}

const now = new Date();
const suspects = evaluateOffers(offers, now, storePages);
const report = renderReport(suspects, { now, checked: offers.length, storePagesChecked: storePages.size });

const out = value("--out");
if (out) writeFileSync(out, report);
console.log(report);
