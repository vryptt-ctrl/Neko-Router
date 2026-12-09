// Helpers shared by both translation directions.

export function parseToolInput(raw: any): any {
  if (raw == null || raw === "") return {};
  if (typeof raw === "object") return raw;
  if (typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_e) {
    return { raw };
  }
}
