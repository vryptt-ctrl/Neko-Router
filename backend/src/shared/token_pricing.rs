//! Token cost estimate, ported 1:1 from `src/shared/token-pricing.ts`.
//! Rates are USD per 1M tokens.

pub fn calculate_token_cost(
    model: &str,
    prompt_tokens: f64,
    completion_tokens: f64,
    cached_tokens: f64,
) -> f64 {
    let m = model.to_lowercase();

    let mut prompt_rate = 0.5;
    let mut completion_rate = 1.5;
    let mut cached_rate = 0.25;

    if m.contains("gpt-4o-mini") {
        prompt_rate = 0.15;
        completion_rate = 0.6;
        cached_rate = 0.075;
    } else if m.contains("gpt-4o") {
        prompt_rate = 2.5;
        completion_rate = 10.0;
        cached_rate = 1.25;
    } else if m.contains("o1-mini") {
        prompt_rate = 3.0;
        completion_rate = 12.0;
        cached_rate = 1.5;
    } else if m.contains("o3-mini") {
        prompt_rate = 1.1;
        completion_rate = 4.4;
        cached_rate = 0.55;
    } else if m.contains("o1") {
        prompt_rate = 15.0;
        completion_rate = 60.0;
        cached_rate = 7.5;
    } else if m.contains("gpt-4") {
        prompt_rate = 10.0;
        completion_rate = 30.0;
        cached_rate = 5.0;
    } else if m.contains("gpt-3.5") {
        prompt_rate = 0.5;
        completion_rate = 1.5;
        cached_rate = 0.25;
    } else if m.contains("claude-3-5-sonnet")
        || m.contains("claude-3-7-sonnet")
        || m.contains("claude-3-sonnet")
    {
        prompt_rate = 3.0;
        completion_rate = 15.0;
        cached_rate = 0.3;
    } else if m.contains("claude-3-5-haiku") || m.contains("claude-3-haiku") {
        prompt_rate = 0.8;
        completion_rate = 4.0;
        cached_rate = 0.08;
    } else if m.contains("claude-3-opus") || m.contains("claude-opus") {
        prompt_rate = 15.0;
        completion_rate = 75.0;
        cached_rate = 3.75;
    } else if m.contains("deepseek-reasoner") || m.contains("deepseek-r1") {
        prompt_rate = 0.55;
        completion_rate = 2.19;
        cached_rate = 0.14;
    } else if m.contains("deepseek-chat") || m.contains("deepseek-v3") || m.contains("deepseek") {
        prompt_rate = 0.14;
        completion_rate = 0.28;
        cached_rate = 0.014;
    } else if m.contains("kimi") || m.contains("moonshot") {
        prompt_rate = 0.2;
        completion_rate = 0.6;
        cached_rate = 0.1;
    } else if m.contains("glm") && (m.contains("flash") || m.contains("air")) {
        prompt_rate = 0.05;
        completion_rate = 0.1;
        cached_rate = 0.025;
    } else if m.contains("glm") {
        prompt_rate = 1.0;
        completion_rate = 1.0;
        cached_rate = 0.5;
    } else if m.contains("qwen") && m.contains("turbo") {
        prompt_rate = 0.04;
        completion_rate = 0.08;
        cached_rate = 0.02;
    } else if m.contains("qwen") && m.contains("plus") {
        prompt_rate = 0.11;
        completion_rate = 0.28;
        cached_rate = 0.05;
    } else if m.contains("qwen") && m.contains("max") {
        prompt_rate = 1.6;
        completion_rate = 6.4;
        cached_rate = 0.8;
    } else if m.contains("flash")
        || m.contains("mini")
        || m.contains("small")
        || m.contains("haiku")
    {
        prompt_rate = 0.15;
        completion_rate = 0.6;
        cached_rate = 0.075;
    } else if m.contains("code") || m.contains("coder") {
        prompt_rate = 0.25;
        completion_rate = 0.75;
        cached_rate = 0.12;
    }

    let effective_prompt = (prompt_tokens - cached_tokens).max(0.0);
    (effective_prompt / 1_000_000.0) * prompt_rate
        + (cached_tokens / 1_000_000.0) * cached_rate
        + (completion_tokens / 1_000_000.0) * completion_rate
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_models_match_reference_rates() {
        // gpt-4o: 2.5 prompt / 10 completion / 1.25 cached per 1M.
        let cost = calculate_token_cost("gpt-4o", 1_000_000.0, 1_000_000.0, 0.0);
        assert!((cost - 12.5).abs() < 1e-9);

        // Cached tokens are billed at the cached rate and removed from prompt.
        let cost = calculate_token_cost("gpt-4o", 1_000_000.0, 0.0, 1_000_000.0);
        assert!((cost - 1.25).abs() < 1e-9);
    }

    #[test]
    fn unknown_model_uses_default_rates() {
        let cost = calculate_token_cost("mystery-model", 1_000_000.0, 1_000_000.0, 0.0);
        assert!((cost - 2.0).abs() < 1e-9);
    }
}
