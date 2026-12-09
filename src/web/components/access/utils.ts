import type { BadgeTone } from "../ui";

export const roleBadgeTone = (role: string): BadgeTone => (role === "owner" ? "warning" : "info");
