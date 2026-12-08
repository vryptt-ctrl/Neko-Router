// Anthropic Messages request -> OpenAI Chat Completions request.

function asBlocks(content: any): any[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (Array.isArray(content)) return content;
  if (content == null) return [];
  return [{ type: "text", text: String(content) }];
}

function blockTextToPlain(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block: any) => {
        if (typeof block === "string") return block;
        if (typeof block?.text === "string") return block.text;
        if (typeof block?.content === "string") return block.content;
        return "";
      })
      .filter((part) => part.length > 0)
      .join("\n");
  }
  if (content == null) return "";
  return typeof content === "object" ? JSON.stringify(content) : String(content);
}

function toolResultText(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block: any) => {
        if (typeof block === "string") return block;
        if (typeof block?.text === "string") return block.text;
        return JSON.stringify(block);
      })
      .join("\n");
  }
  if (content == null) return "";
  return typeof content === "object" ? JSON.stringify(content) : String(content);
}

function imageBlockToOpenAI(block: any): any | null {
  const source = block?.source;
  if (!source) return null;
  if (source.type === "base64" && typeof source.data === "string") {
    const mediaType = source.media_type || "image/png";
    return {
      type: "image_url",
      image_url: { url: `data:${mediaType};base64,${source.data}` },
    };
  }
  if (source.type === "url" && typeof source.url === "string") {
    return { type: "image_url", image_url: { url: source.url } };
  }
  return null;
}

function decodeBase64Text(data: string): string | null {
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  } catch (_e) {
    return null;
  }
}

function documentBlockToOpenAI(block: any): any | null {
  const source = block?.source;
  if (!source) return null;
  const filename = block?.title || block?.filename || "document";

  if (source.type === "text" && typeof source.data === "string") {
    return { type: "text", text: source.data };
  }

  if (source.type === "content") {
    const text = blockTextToPlain(source.content);
    return text.length > 0 ? { type: "text", text } : null;
  }

  if (source.type === "base64" && typeof source.data === "string") {
    const mediaType = source.media_type || "application/pdf";
    if (
      mediaType.startsWith("text/") ||
      mediaType === "application/json" ||
      mediaType === "application/xml"
    ) {
      const text = decodeBase64Text(source.data);
      if (text !== null) return { type: "text", text };
    }
    return {
      type: "file",
      file: {
        filename,
        file_data: `data:${mediaType};base64,${source.data}`,
      },
    };
  }

  if (source.type === "url" && typeof source.url === "string") {
    return { type: "file", file: { filename, file_url: source.url } };
  }

  if (source.type === "file" && typeof source.file_id === "string") {
    return { type: "file", file: { filename, file_id: source.file_id } };
  }

  return null;
}

function convertTools(tools: any): any[] | undefined {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  const converted = tools
    .map((tool: any) => {
      if (!tool || typeof tool.name !== "string" || tool.name.length === 0) {
        return null;
      }
      return {
        type: "function",
        function: {
          name: tool.name,
          description: tool.description || "",
          parameters: tool.input_schema || { type: "object", properties: {} },
        },
      };
    })
    .filter(Boolean);
  return converted.length > 0 ? converted : undefined;
}

function convertToolChoice(choice: any): any {
  if (!choice) return undefined;
  if (typeof choice === "string") return choice;
  switch (choice.type) {
    case "auto":
      return "auto";
    case "any":
      return "required";
    case "none":
      return "none";
    case "tool":
      return choice.name ? { type: "function", function: { name: choice.name } } : "auto";
    default:
      return "auto";
  }
}

/**
 * Convert an Anthropic Messages request into an OpenAI Chat Completions body.
 */
export function anthropicToOpenAI(body: any): any {
  const source = body && typeof body === "object" ? body : {};
  const converted: any = { messages: [] };

  if (typeof source.model === "string" && source.model.length > 0) {
    converted.model = source.model;
  }

  const systemText = blockTextToPlain(source.system);
  if (systemText.trim().length > 0) {
    converted.messages.push({ role: "system", content: systemText });
  }

  for (const message of Array.isArray(source.messages) ? source.messages : []) {
    if (!message) continue;

    if (message.role === "assistant") {
      const textParts: string[] = [];
      const toolCalls: any[] = [];

      for (const block of asBlocks(message.content)) {
        if (!block) continue;
        if (block.type === "tool_use") {
          toolCalls.push({
            id: block.id || `call_${crypto.randomUUID().replace(/-/g, "")}`,
            type: "function",
            function: {
              name: block.name || "",
              arguments: JSON.stringify(block.input ?? {}),
            },
          });
        } else if (typeof block.text === "string") {
          textParts.push(block.text);
        }
      }

      const assistant: any = { role: "assistant" };
      const text = textParts.join("");
      assistant.content = text.length > 0 ? text : null;
      if (toolCalls.length > 0) assistant.tool_calls = toolCalls;
      if (assistant.content === null && toolCalls.length === 0) {
        assistant.content = "";
      }
      converted.messages.push(assistant);
      continue;
    }

    if (message.role === "user") {
      const toolMessages: any[] = [];
      const textParts: string[] = [];
      const userParts: any[] = [];

      for (const block of asBlocks(message.content)) {
        if (!block) continue;
        if (block.type === "tool_result") {
          toolMessages.push({
            role: "tool",
            tool_call_id: block.tool_use_id || "call_default",
            content: toolResultText(block.content),
          });
        } else if (block.type === "image") {
          const imagePart = imageBlockToOpenAI(block);
          if (imagePart) userParts.push(imagePart);
        } else if (block.type === "document") {
          const documentPart = documentBlockToOpenAI(block);
          if (documentPart) {
            userParts.push(documentPart);
          }
        } else if (typeof block.text === "string") {
          textParts.push(block.text);
        }
      }

      if (toolMessages.length > 0) converted.messages.push(...toolMessages);

      const text = textParts.join("");
      if (userParts.length > 0) {
        const parts: any[] = [];
        if (text.length > 0) parts.push({ type: "text", text });
        parts.push(...userParts);
        if (parts.length > 0) {
          converted.messages.push({ role: "user", content: parts });
        }
      } else if (text.length > 0) {
        converted.messages.push({ role: "user", content: text });
      }
      continue;
    }

    // Anthropic has no direct "system"/"tool" role inside messages, but accept
    // them defensively when a proxy forwards such payloads.
    if (message.role === "system" || message.role === "tool") {
      converted.messages.push({
        role: message.role,
        content: blockTextToPlain(message.content),
      });
    }
  }

  const tools = convertTools(source.tools);
  if (tools) converted.tools = tools;

  const toolChoice = convertToolChoice(source.tool_choice);
  if (toolChoice !== undefined) converted.tool_choice = toolChoice;

  if (
    source.tool_choice &&
    typeof source.tool_choice === "object" &&
    source.tool_choice.disable_parallel_tool_use === true
  ) {
    converted.parallel_tool_calls = false;
  }

  if (typeof source.max_tokens === "number") converted.max_tokens = source.max_tokens;
  if (typeof source.temperature === "number") converted.temperature = source.temperature;
  if (typeof source.top_p === "number") converted.top_p = source.top_p;
  if (typeof source.top_k === "number") converted.top_k = source.top_k;
  if (Array.isArray(source.stop_sequences) && source.stop_sequences.length > 0) {
    converted.stop = source.stop_sequences;
  }
  if (typeof source.stream === "boolean") converted.stream = source.stream;
  if (typeof source.service_tier === "string") {
    converted.service_tier =
      source.service_tier === "standard_only" ? "default" : source.service_tier;
  }

  if (
    source.thinking &&
    typeof source.thinking === "object" &&
    source.thinking.type === "enabled"
  ) {
    const modelName = String(source.model || "").toLowerCase();
    const reasoningCapable = /o1|o3|o4|gpt-5|deepseek|reason|thinking|qwq|r1/.test(modelName);
    if (reasoningCapable) {
      const budget = Number(source.thinking.budget_tokens) || 0;
      converted.reasoning_effort = budget >= 8192 ? "high" : budget >= 4096 ? "medium" : "low";
    }
  }

  if (
    source.metadata &&
    typeof source.metadata === "object" &&
    typeof source.metadata.user_id === "string"
  ) {
    converted.user = source.metadata.user_id;
  }
  if (converted.stream) {
    converted.stream_options = { include_usage: true };
  }

  return converted;
}
