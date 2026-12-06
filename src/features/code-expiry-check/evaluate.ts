// Pure rules that flag published discount codes that are probably expired or
// broken. No I/O here: callers pass in offers, feedback counts and the optional
// result of a store page check. Output is advice for a human, never an action.

import { calculateCouponSuccess } from "@/features/coupon-feedback/success";

export type Confidence = "high" | "medium" | "low";

export type CodeOffer = {
  id: string;
  title: string;
  storeName: string;
  code: string;
  status: string;
  endsAt: string | null;
  terms: string | null;
  description: string;
  lastVerifiedAt: string | null;
  feedbackPositive: number;
  feedbackTotal: number;
};

export type StorePageEvidence = {
  checkedUrl: string;
  httpStatus: number | null;
  /** Text found near the code that looks like an expiry notice, if any. */
  expiredSnippet: string | null;
  error: string | null;
};

export type Reason = {
  signal: "ends_at_passed" | "terms_date_passed" | "negative_feedback" | "store_page" | "never_verified";
  confidence: Confidence;
  evidence: string;
};

export type Suspect = {
  offer: CodeOffer;
  reasons: Reason[];
  confidence: Confidence;
};

export const STALE_VERIFICATION_DAYS = 30;

const RANK: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

const MONTHS_SV: Record<string, number> = {
  januari: 0, februari: 1, mars: 2, april: 3, maj: 4, juni: 5,
  juli: 6, augusti: 7, september: 8, oktober: 9, november: 10, december: 11,
};

/**
 * Finds the latest date written in free text, e.g. "Gäller t.o.m. 2026-03-31",
 * "giltig till 31 mars 2026". Returns null when no date is recognised.
 */
export function latestDateInText(text: string): Date | null {
  const dates: Date[] = [];

  for (const match of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    dates.push(new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], 23, 59, 59)));
  }

  const monthNames = Object.keys(MONTHS_SV).join("|");
  const written = new RegExp(`\\b(\\d{1,2})\\s+(${monthNames})\\s+(20\\d{2})\\b`, "gi");
  for (const match of text.matchAll(written)) {
    dates.push(new Date(Date.UTC(+match[3], MONTHS_SV[match[2].toLowerCase()], +match[1], 23, 59, 59)));
  }

  if (dates.length === 0) {
    return null;
  }

  return dates.reduce((latest, date) => (date > latest ? date : latest));
}

function daysBetween(from: Date, to: Date) {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

function dateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function evaluateOffer(
  offer: CodeOffer,
  now: Date,
  storePage?: StorePageEvidence,
): Suspect | null {
  const reasons: Reason[] = [];

  if (offer.endsAt && new Date(offer.endsAt).getTime() <= now.getTime()) {
    const days = daysBetween(new Date(offer.endsAt), now);
    reasons.push({
      signal: "ends_at_passed",
      confidence: "high",
      evidence: `ends_at ${dateOnly(new Date(offer.endsAt))} passed ${days} day(s) ago but offer is still published`,
    });
  }

  const textDate = latestDateInText(`${offer.terms ?? ""} ${offer.description}`);
  if (textDate && textDate.getTime() < now.getTime() && !reasons.some((r) => r.signal === "ends_at_passed")) {
    reasons.push({
      signal: "terms_date_passed",
      confidence: "medium",
      evidence: `terms/description mention date ${dateOnly(textDate)}, which has passed (ends_at is not set)`,
    });
  }

  const success = calculateCouponSuccess({ positive: offer.feedbackPositive, total: offer.feedbackTotal });
  if (success.hasEnoughData && success.rate !== null && success.rate < 40) {
    reasons.push({
      signal: "negative_feedback",
      confidence: "medium",
      evidence: `only ${offer.feedbackPositive} of ${offer.feedbackTotal} visitors say the code worked`,
    });
  }

  if (storePage?.expiredSnippet) {
    reasons.push({
      signal: "store_page",
      confidence: "medium",
      evidence: `store page ${storePage.checkedUrl} says: "${storePage.expiredSnippet}"`,
    });
  } else if (storePage && (storePage.httpStatus === 404 || storePage.httpStatus === 410)) {
    reasons.push({
      signal: "store_page",
      confidence: "low",
      evidence: `store page ${storePage.checkedUrl} returned HTTP ${storePage.httpStatus}`,
    });
  }

  const verifiedAge = offer.lastVerifiedAt ? daysBetween(new Date(offer.lastVerifiedAt), now) : null;
  if (reasons.length > 0 && (verifiedAge === null || verifiedAge > STALE_VERIFICATION_DAYS)) {
    reasons.push({
      signal: "never_verified",
      confidence: "low",
      evidence:
        verifiedAge === null
          ? "no human verification recorded (last_verified_at is empty)"
          : `last verified ${verifiedAge} days ago`,
    });
  }

  if (reasons.length === 0) {
    return null;
  }

  const confidence = reasons.reduce<Confidence>(
    (best, reason) => (RANK[reason.confidence] > RANK[best] ? reason.confidence : best),
    "low",
  );

  return { offer, reasons, confidence };
}

export function evaluateOffers(
  offers: CodeOffer[],
  now: Date,
  storePages: Map<string, StorePageEvidence> = new Map(),
): Suspect[] {
  return offers
    .map((offer) => evaluateOffer(offer, now, storePages.get(offer.id)))
    .filter((suspect): suspect is Suspect => suspect !== null)
    .sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || a.offer.storeName.localeCompare(b.offer.storeName));
}
