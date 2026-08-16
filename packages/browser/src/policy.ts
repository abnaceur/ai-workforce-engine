import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import type { BrowserPolicy } from "./contracts.js";
import { BrowserCapabilityError } from "./errors.js";

export interface NormalizedBrowserPolicy {
  readonly allowedDomains: readonly string[];
  readonly allowPrivateNetworks: boolean;
  readonly timeoutMs: number;
  readonly maxPageBytes: number;
  readonly maxArtifactBytes: number;
}

function privateAddress(address: string): boolean {
  if (address === "::1" || address === "::" || address.startsWith("fe80:"))
    return true;
  if (address.startsWith("fc") || address.startsWith("fd")) return true;
  if (!address.includes(".")) return false;
  const values = address.split(".").map(Number);
  const [a, b] = values;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b !== undefined && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b !== undefined && b >= 64 && b <= 127) ||
    (a !== undefined && a >= 224)
  );
}

function domain(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/\.$/, "");
  const name = normalized.startsWith("*.") ? normalized.slice(2) : normalized;
  if (
    !name ||
    name.length > 253 ||
    name.includes("/") ||
    name.includes(":") ||
    !/^[a-z0-9.-]+$/.test(name) ||
    name.split(".").some((label) => !label || label.length > 63)
  )
    throw new BrowserCapabilityError(
      "BROWSER_POLICY_INVALID",
      "Browser allowed domain is invalid",
    );
  return normalized;
}

function bounded(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum)
    throw new BrowserCapabilityError(
      "BROWSER_POLICY_INVALID",
      "Browser policy limit is invalid",
    );
  return result;
}

export function normalizeBrowserPolicy(
  value: BrowserPolicy,
): NormalizedBrowserPolicy {
  if (
    !Array.isArray(value.allowedDomains) ||
    value.allowedDomains.length === 0 ||
    value.allowedDomains.length > 100
  )
    throw new BrowserCapabilityError(
      "BROWSER_POLICY_INVALID",
      "At least one allowed browser domain is required",
    );
  const domains = value.allowedDomains.map(domain);
  if (new Set(domains).size !== domains.length)
    throw new BrowserCapabilityError(
      "BROWSER_POLICY_INVALID",
      "Browser allowed domains must be unique",
    );
  return Object.freeze({
    allowedDomains: Object.freeze(domains),
    allowPrivateNetworks: value.allowPrivateNetworks ?? false,
    timeoutMs: bounded(value.timeoutMs, 30_000, 100, 120_000),
    maxPageBytes: bounded(value.maxPageBytes, 1_048_576, 1_024, 10_485_760),
    maxArtifactBytes: bounded(
      value.maxArtifactBytes,
      10_485_760,
      1_024,
      10_485_760,
    ),
  });
}

function domainAllowed(hostname: string, allowed: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return allowed.some((entry) =>
    entry.startsWith("*.")
      ? host.endsWith(`.${entry.slice(2)}`) && host !== entry.slice(2)
      : host === entry,
  );
}

export async function assertBrowserUrlAllowed(
  value: string,
  policy: NormalizedBrowserPolicy,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BrowserCapabilityError(
      "BROWSER_REQUEST_INVALID",
      "Browser URL is invalid",
    );
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !domainAllowed(url.hostname, policy.allowedDomains)
  )
    throw new BrowserCapabilityError(
      "BROWSER_NAVIGATION_DENIED",
      "Browser navigation is outside the allowed domains",
    );
  if (!policy.allowPrivateNetworks) {
    try {
      const addresses = isIP(url.hostname)
        ? [{ address: url.hostname }]
        : await lookup(url.hostname, { all: true, verbatim: true });
      if (
        addresses.length === 0 ||
        addresses.some(({ address }) => privateAddress(address))
      )
        throw new BrowserCapabilityError(
          "BROWSER_NAVIGATION_DENIED",
          "Browser navigation to private networks is forbidden",
        );
    } catch (error) {
      if (error instanceof BrowserCapabilityError) throw error;
      throw new BrowserCapabilityError(
        "BROWSER_NETWORK_FAILURE",
        "Browser destination could not be resolved",
      );
    }
  }
  return url;
}
