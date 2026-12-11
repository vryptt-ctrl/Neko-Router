export function calculateTokenCost(
  model: string,
  promptTokens: number,
  completionTokens: number,
  cachedTokens = 0,
): number {
  const m = (model || "").toLowerCase();
  let promptRate = 0.5; // per 1M tokens USD
  let completionRate = 1.5; // per 1M tokens USD
  let cachedRate = 0.25; // per 1M tokens USD

  if (m.includes("gpt-4o-mini")) {
    promptRate = 0.15;
    completionRate = 0.6;
    cachedRate = 0.075;
  } else if (m.includes("gpt-4o")) {
    promptRate = 2.5;
    completionRate = 10.0;
    cachedRate = 1.25;
  } else if (m.includes("o1-mini")) {
    promptRate = 3.0;
    completionRate = 12.0;
    cachedRate = 1.5;
  } else if (m.includes("o3-mini")) {
    promptRate = 1.1;
    completionRate = 4.4;
    cachedRate = 0.55;
  } else if (m.includes("o1")) {
    promptRate = 15.0;
    completionRate = 60.0;
    cachedRate = 7.5;
  } else if (m.includes("gpt-4")) {
    promptRate = 10.0;
    completionRate = 30.0;
    cachedRate = 5.0;
  } else if (m.includes("gpt-3.5")) {
    promptRate = 0.5;
    completionRate = 1.5;
    cachedRate = 0.25;
  } else if (
    m.includes("claude-3-5-sonnet") ||
    m.includes("claude-3-7-sonnet") ||
    m.includes("claude-3-sonnet")
  ) {
    promptRate = 3.0;
    completionRate = 15.0;
    cachedRate = 0.3;
  } else if (m.includes("claude-3-5-haiku") || m.includes("claude-3-haiku")) {
    promptRate = 0.8;
    completionRate = 4.0;
    cachedRate = 0.08;
  } else if (m.includes("claude-3-opus") || m.includes("claude-opus")) {
    promptRate = 15.0;
    completionRate = 75.0;
    cachedRate = 3.75;
  } else if (m.includes("deepseek-reasoner") || m.includes("deepseek-r1")) {
    promptRate = 0.55;
    completionRate = 2.19;
    cachedRate = 0.14;
  } else if (m.includes("deepseek-chat") || m.includes("deepseek-v3") || m.includes("deepseek")) {
    promptRate = 0.14;
    completionRate = 0.28;
    cachedRate = 0.014;
  } else if (m.includes("kimi") || m.includes("moonshot")) {
    promptRate = 0.2;
    completionRate = 0.6;
    cachedRate = 0.1;
  } else if (m.includes("glm") && (m.includes("flash") || m.includes("air"))) {
    promptRate = 0.05;
    completionRate = 0.1;
    cachedRate = 0.025;
  } else if (m.includes("glm")) {
    promptRate = 1.0;
    completionRate = 1.0;
    cachedRate = 0.5;
  } else if (m.includes("qwen") && m.includes("turbo")) {
    promptRate = 0.04;
    completionRate = 0.08;
    cachedRate = 0.02;
  } else if (m.includes("qwen") && m.includes("plus")) {
    promptRate = 0.11;
    completionRate = 0.28;
    cachedRate = 0.05;
  } else if (m.includes("qwen") && m.includes("max")) {
    promptRate = 1.6;
    completionRate = 6.4;
    cachedRate = 0.8;
  } else if (
    m.includes("flash") ||
    m.includes("mini") ||
    m.includes("small") ||
    m.includes("haiku")
  ) {
    promptRate = 0.15;
    completionRate = 0.6;
    cachedRate = 0.075;
  } else if (m.includes("code") || m.includes("coder")) {
    promptRate = 0.25;
    completionRate = 0.75;
    cachedRate = 0.12;
  }

  const effectivePrompt = Math.max(0, promptTokens - cachedTokens);
  const cost =
    (effectivePrompt / 1_000_000) * promptRate +
    (cachedTokens / 1_000_000) * cachedRate +
    (completionTokens / 1_000_000) * completionRate;

  return cost;
}
