export function usageStatId(
  clientKeyId: string | null | undefined,
  provider: string,
  model: string,
): string {
  return `${clientKeyId ?? "__none__"}|${provider}|${model}`;
}
