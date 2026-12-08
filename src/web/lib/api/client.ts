import { treaty } from "@elysiajs/eden";
import type { App } from "../../../index";

// Initialize Eden Treaty client pointing to origin (window.location.origin)
export const edenClient = treaty<App>(
  typeof window !== "undefined" ? window.location.origin : "http://localhost:3000",
);

export async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const url = path.startsWith("http")
    ? path
    : `${typeof window !== "undefined" ? window.location.origin : ""}${path}`;

  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    credentials: "include",
  });

  const contentType = res.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }

  return res as unknown as T;
}
