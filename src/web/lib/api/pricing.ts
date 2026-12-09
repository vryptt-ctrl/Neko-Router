export { calculateTokenCost } from "../../../shared/token-pricing";

export function formatCost(cost: number | undefined | null): string {
  if (cost === undefined || cost === null || Number.isNaN(cost) || cost <= 0) return "$0.00";
  if (cost < 0.0001) return `<$0.0001`;
  if (cost < 0.001) return `~$${cost.toFixed(4)}`;
  if (cost < 0.01) return `~$${cost.toFixed(4)}`;
  if (cost < 1) return `~$${cost.toFixed(3)}`;
  return `~$${cost.toFixed(2)}`;
}
