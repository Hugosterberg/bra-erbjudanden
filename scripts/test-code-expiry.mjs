import assert from "node:assert/strict";
import test from "node:test";

import { evaluateOffer, evaluateOffers, latestDateInText } from "../src/features/code-expiry-check/evaluate.ts";
import { checkStorePage, findExpiredSnippet } from "../src/features/code-expiry-check/store-page.ts";
import { renderReport } from "../src/features/code-expiry-check/report.ts";

const NOW = new Date("2026-12-06T12:00:00Z");

const base = {
  id: "o1",
  title: "10 % rabatt",
  storeName: "Butik",
  code: "SAVE10",
  status: "published",
  endsAt: null,
  terms: null,
  description: "",
  lastVerifiedAt: "2026-12-01T00:00:00Z",
  feedbackPositive: 0,
  feedbackTotal: 0,
};

test("healthy offer is not flagged", () => {
  assert.equal(evaluateOffer(base, NOW), null);
  assert.equal(evaluateOffer({ ...base, endsAt: "2027-01-01T00:00:00Z" }, NOW), null);
});

test("passed ends_at is high confidence", () => {
  const s = evaluateOffer({ ...base, endsAt: "2026-11-30T00:00:00Z" }, NOW);
  assert.equal(s.confidence, "high");
  assert.match(s.reasons[0].evidence, /2026-11-30 passed 6 day/);
});

test("date in terms is medium, only when ends_at is unset", () => {
  const s = evaluateOffer({ ...base, terms: "Gäller t.o.m. 31 mars 2026" }, NOW);
  assert.equal(s.confidence, "medium");
  assert.equal(s.reasons[0].signal, "terms_date_passed");
  assert.equal(evaluateOffer({ ...base, terms: "Gäller till 2027-03-01" }, NOW), null);
});

test("latestDateInText handles ISO and Swedish dates", () => {
  assert.equal(latestDateInText("ingen"), null);
  assert.equal(latestDateInText("2026-01-05 och 3 februari 2026").toISOString().slice(0, 10), "2026-02-03");
});

test("negative feedback needs enough votes", () => {
  assert.equal(evaluateOffer({ ...base, feedbackPositive: 0, feedbackTotal: 4 }, NOW), null);
  const s = evaluateOffer({ ...base, feedbackPositive: 1, feedbackTotal: 8 }, NOW);
  assert.equal(s.reasons[0].signal, "negative_feedback");
  assert.equal(evaluateOffer({ ...base, feedbackPositive: 7, feedbackTotal: 8 }, NOW), null);
});

test("store page evidence and stale verification add reasons", () => {
  const page = { checkedUrl: "https://x.se", httpStatus: 200, expiredSnippet: "SAVE10 har gått ut", error: null };
  const s = evaluateOffer({ ...base, lastVerifiedAt: null }, NOW, page);
  assert.deepEqual(s.reasons.map((r) => r.signal), ["store_page", "never_verified"]);
  assert.equal(evaluateOffer({ ...base, lastVerifiedAt: null }, NOW), null, "stale alone is not a suspect");
});

test("findExpiredSnippet needs the phrase near the code", () => {
  assert.match(findExpiredSnippet("<p>Koden <b>SAVE10</b> har gått ut</p>", "save10"), /har gått ut/);
  assert.equal(findExpiredSnippet(`<p>SAVE10 ger rabatt</p>${"<p>fyll</p>".repeat(100)}<p>Kampanjen X är utgången</p>`, "SAVE10"), null);
  assert.equal(findExpiredSnippet("<script>SAVE10 expired</script>", "SAVE10"), null);
});

test("checkStorePage uses injected fetch and survives errors", async () => {
  const ok = await checkStorePage("https://x.se", "SAVE10", async () => ({ status: 200, text: async () => "SAVE10 expired" }));
  assert.equal(ok.httpStatus, 200);
  assert.ok(ok.expiredSnippet);
  const gone = await checkStorePage("https://x.se", "SAVE10", async () => ({ status: 404, text: async () => "" }));
  assert.equal(gone.httpStatus, 404);
  const bad = await checkStorePage("https://x.se", "SAVE10", async () => { throw new Error("boom"); });
  assert.equal(bad.error, "boom");
});

test("evaluateOffers sorts high first and report lists reasons", () => {
  const offers = [
    { ...base, id: "a", storeName: "A", terms: "till 2026-01-01" },
    { ...base, id: "b", storeName: "B", endsAt: "2026-11-01T00:00:00Z" },
  ];
  const suspects = evaluateOffers(offers, NOW);
  assert.deepEqual(suspects.map((s) => s.offer.id), ["b", "a"]);
  const report = renderReport(suspects, { now: NOW, checked: 2, storePagesChecked: 0 });
  assert.match(report, /ends_at_passed/);
  assert.match(report, /Suspects: 2/);
  assert.match(renderReport([], { now: NOW, checked: 0, storePagesChecked: 0 }), /No suspected/);
});
