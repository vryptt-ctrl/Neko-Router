// OpenAI Chat Completions request -> Anthropic Messages request.

import { parseToolInput } from "./shared";

function openAIContentToText(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        return "";
      })
      .filter((part) => part.length > 0)
      .join("\n");
  }
  if (content == null) return "";
  return typeof content === "object" ? JSON.stringify(content) : String(content);
}

function openAIImagePartToAnthropic(part: any): any | null {
  const url = part?.image_url?.url || part?.image_url;
  if (typeof url !== "string" || url.length === 0) return null;

  const dataMatch = /^data:([^;]+);base64,(.*)$/s.exec(url);
  if (dataMatch) {
    return {
      type: "image",
      source: {
        type: "base64",
        media_type: dataMatch[1],
        data: dataMatch[2],
      },
    };
  }
  return { type: "image", source: { type: "url", url } };
}

function openAIFilePartToAnthropic(part: any): any | null {
  const file = part?.file || part;
  if (!file) return null;
  const title = file.filename || part?.filename || "document";
  const fileData = file.file_data || file.data || file.file_url;

  if (typeof fileData === "string" && fileData.length > 0) {
    const dataMatch = /^data:([^;]+);base64,(.*)$/s.exec(fileData);
    if (dataMatch) {
      return {
        type: "document",
        source: {
          type: "base64",
          media_type: dataMatch[1],
          data: dataMatch[2],
        },
        title,
      };
    }
    if (/^https?:\/\//i.test(fileData)) {
      return { type: "document", source: { type: "url", url: fileData }, title };
    }
    return {
      type: "document",
      source: { type: "text", media_type: "text/plain", data: fileData },
      title,
    };
  }

  if (typeof file.text === "string") {
    return {
      type: "document",
      source: { type: "text", media_type: "text/plain", data: file.text },
      title,
    };
  }

  if (typeof file.file_id === "string") {
    return {
      type: "document",
      source: { type: "file", file_id: file.file_id },
      title,
    };
  }

  if (typeof part?.text === "string") {
    return { type: "text", text: part.text };
  }

  return null;
}

function openAIContentToAnthropicBlocks(content: any): any[] {
  if (typeof content === "string") {
    return content.length > 0 ? [{ type: "text", text: content }] : [];
  }
  if (!Array.isArray(content)) {
    if (content == null) return [];
    const text = openAIContentToText(content);
    return text.length > 0 ? [{ type: "text", text }] : [];
  }

  const blocks: any[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      if (part.length > 0) blocks.push({ type: "text", text: part });
      continue;
    }
    if (!part) continue;
    if (part.type === "image_url" || part.type === "input_image") {
      const image = openAIImagePartToAnthropic(part);
      if (image) blocks.push(image);
      continue;
    }
    if (part.type === "file" || part.type === "input_file") {
      const document = openAIFilePartToAnthropic(part);
      if (document) blocks.push(document);
      continue;
    }
    if (typeof part.text === "string" && part.text.length > 0) {
      blocks.push({ type: "text", text: part.text });
    }
  }
  return blocks;
}

/**
 * Convert an OpenAI Chat Completions request into an Anthropic Messages
 * request. This is the inverse of `anthropicToOpenAI`.
 */
export function openAIToAnthropicRequest(body: any): any {
  const source = body && typeof body === "object" ? body : {};
  const result: any = { messages: [] };

  if (typeof source.model === "string" && source.model.length > 0) {
    result.model = source.model;
  }

  const systemParts: string[] = [];
  const messages = Array.isArray(source.messages) ? source.messages : [];

  for (const message of messages) {
    if (!message) continue;

    if (message.role === "system" || message.role === "developer") {
      const text = openAIContentToText(message.content);
      if (text.length > 0) systemParts.push(text);
      continue;
    }

    if (message.role === "assistant") {
      const blocks: any[] = [];
      const text = openAIContentToText(message.content);
      if (text.length > 0) blocks.push({ type: "text", text });

      for (const call of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
        blocks.push({
          type: "tool_use",
          id: call?.id || `toolu_${crypto.randomUUID().replace(/-/g, "")}`,
          name: call?.function?.name || "",
          input: parseToolInput(call?.function?.arguments),
        });
      }

      if (message.function_call) {
        blocks.push({
          type: "tool_use",
          id: `toolu_${crypto.randomUUID().replace(/-/g, "")}`,
          name: message.function_call.name || "",
          input: parseToolInput(message.function_call.arguments),
        });
      }

      if (blocks.length === 0) blocks.push({ type: "text", text: "" });
      result.messages.push({ role: "assistant", content: blocks });
      continue;
    }

    if (message.role === "tool") {
      const block = {
        type: "tool_result",
        tool_use_id: message.tool_call_id || message.name || "call_default",
        content: openAIContentToText(message.content),
      };
      const previous = result.messages[result.messages.length - 1];
      if (
        previous &&
        previous.role === "user" &&
        Array.isArray(previous.content) &&
        previous.content.some((candidate: any) => candidate?.type === "tool_result")
      ) {
        previous.content.push(block);
      } else {
        result.messages.push({ role: "user", content: [block] });
      }
      continue;
    }

    const blocks = openAIContentToAnthropicBlocks(message.content);
    result.messages.push({
      role: "user",
      content: blocks.length > 0 ? blocks : [{ type: "text", text: "" }],
    });
  }

  const responseFormat = source.response_format;
  if (responseFormat && typeof responseFormat === "object") {
    if (responseFormat.type === "json_object") {
      systemParts.push(
        "Respond with a valid JSON object only. Do not include markdown fences or any explanatory text.",
      );
    } else if (responseFormat.type === "json_schema") {
      const schema = responseFormat.json_schema;
      const schemaName = schema?.name || "response";
      systemParts.push(
        `Respond with a valid JSON object matching the following schema (${schemaName}). Do not include markdown fences or any explanatory text.\n${JSON.stringify(
          schema?.schema ?? schema,
        )}`,
      );
    }
  }

  const enablePromptCaching = /claude/i.test(String(result.model || ""));

  if (systemParts.length > 0) {
    const systemBlock: any = {
      type: "text",
      text: systemParts.join("\n\n"),
    };
    if (enablePromptCaching) {
      systemBlock.cache_control = { type: "ephemeral" };
    }
    result.system = [systemBlock];
  }

  if (Array.isArray(source.tools) && source.tools.length > 0) {
    const tools = source.tools
      .map((tool: any) => {
        if (!tool || tool.type !== "function" || !tool.function?.name) return null;
        return {
          name: tool.function.name,
          description: tool.function.description || "",
          input_schema: tool.function.parameters || { type: "object", properties: {} },
        };
      })
      .filter(Boolean);
    if (tools.length > 0) {
      if (enablePromptCaching) {
        const lastTool: any = tools[tools.length - 1];
        if (lastTool) lastTool.cache_control = { type: "ephemeral" };
      }
      result.tools = tools;
    }
  }

  if (enablePromptCaching) {
    const lastMessage = result.messages[result.messages.length - 1];
    if (lastMessage && Array.isArray(lastMessage.content) && lastMessage.content.length > 0) {
      const lastBlock = lastMessage.content[lastMessage.content.length - 1];
      if (lastBlock && typeof lastBlock === "object") {
        lastBlock.cache_control = { type: "ephemeral" };
      }
    }
  }

  const toolChoice = source.tool_choice;
  if (toolChoice !== undefined && toolChoice !== null) {
    if (toolChoice === "auto") {
      result.tool_choice = { type: "auto" };
    } else if (toolChoice === "required") {
      result.tool_choice = { type: "any" };
    } else if (toolChoice === "none") {
      delete result.tools;
    } else if (
      typeof toolChoice === "object" &&
      toolChoice.type === "function" &&
      toolChoice.function?.name
    ) {
      result.tool_choice = { type: "tool", name: toolChoice.function.name };
    }
  }

  if (source.parallel_tool_calls === false) {
    if (Array.isArray(result.tools) && result.tools.length > 0) {
      if (!result.tool_choice) result.tool_choice = { type: "auto" };
      if (result.tool_choice && typeof result.tool_choice === "object") {
        result.tool_choice.disable_parallel_tool_use = true;
      }
    }
  }

  const maxTokens = source.max_completion_tokens ?? source.max_tokens;
  result.max_tokens = typeof maxTokens === "number" ? maxTokens : 4096;
  if (typeof source.temperature === "number") {
    result.temperature = source.temperature;
  }
  if (typeof source.top_p === "number") result.top_p = source.top_p;
  if (typeof source.top_k === "number") result.top_k = source.top_k;

  const effort =
    typeof source.reasoning_effort === "string" ? source.reasoning_effort.toLowerCase() : "";
  const effortBudgets: Record<string, number> = {
    minimal: 1024,
    low: 2048,
    medium: 4096,
    high: 8192,
    xhigh: 16384,
  };
  const desiredBudget = effortBudgets[effort];
  if (desiredBudget && result.max_tokens > 1536) {
    const budget = Math.min(desiredBudget, result.max_tokens - 1024);
    if (budget >= 1024) {
      result.thinking = { type: "enabled", budget_tokens: budget };
      delete result.temperature;
      delete result.top_p;
    }
  }
  if (typeof source.stop === "string") {
    result.stop_sequences = [source.stop];
  } else if (Array.isArray(source.stop)) {
    result.stop_sequences = source.stop;
  }
  if (typeof source.stream === "boolean") result.stream = source.stream;
  if (typeof source.service_tier === "string") {
    result.service_tier =
      source.service_tier === "default" || source.service_tier === "flex"
        ? "standard_only"
        : "auto";
  }
  if (typeof source.user === "string" && source.user.length > 0) {
    result.metadata = { user_id: source.user };
  }

  return result;
}
