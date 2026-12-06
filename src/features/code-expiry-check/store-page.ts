// Optional, opt-in check of the store's own public page (stores.website_url).
// We never request offers.affiliate_url: that would register fake affiliate clicks.

import type { StorePageEvidence } from "./evaluate";

type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

const EXPIRED_PHRASES = /(utg[åa]ngen|har g[åa]tt ut|ej l[äa]ngre giltig|inte l[äa]ngre giltig|ogiltig kod|expired|no longer valid|invalid code)/i;
const WINDOW = 160;

/** Returns text around the code if an expiry phrase appears close to it. */
export function findExpiredSnippet(html: string, code: string): string | null {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ");
  const lowerText = text.toLowerCase();
  const needle = code.toLowerCase();

  let from = 0;
  while (from < lowerText.length) {
    const at = lowerText.indexOf(needle, from);
    if (at === -1) {
      return null;
    }

    const window = text.slice(Math.max(0, at - WINDOW), at + needle.length + WINDOW);
    if (EXPIRED_PHRASES.test(window)) {
      return window.trim();
    }

    from = at + needle.length;
  }

  return null;
}

export async function checkStorePage(
  url: string,
  code: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = 10_000,
): Promise<StorePageEvidence> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "user-agent": "braerbjudanden-code-expiry-check/1.0 (read-only)" },
    });
    const body = response.status < 400 ? await response.text() : "";

    return {
      checkedUrl: url,
      httpStatus: response.status,
      expiredSnippet: findExpiredSnippet(body, code),
      error: null,
    };
  } catch (error) {
    return {
      checkedUrl: url,
      httpStatus: null,
      expiredSnippet: null,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}
