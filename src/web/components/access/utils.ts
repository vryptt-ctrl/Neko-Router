export const roleBadge = (role: string) =>
  role === "owner"
    ? "bg-warning-bg text-warning-fg border border-warning-border"
    : "bg-info-bg text-info-fg border border-info-border";
