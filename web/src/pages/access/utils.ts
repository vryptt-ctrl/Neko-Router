import type { BadgeTone } from "../../components/ui";

export const roleBadgeTone = (role: string): BadgeTone => (role === "owner" ? "warning" : "info");
