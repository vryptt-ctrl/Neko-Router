// Many OpenAI-compatible upstreams only accept the legacy "system" role and
// reject the newer "developer" role (400 unknown variant `developer`).
// Clients such as Android Studio's agent send "developer" system prompts.
export function normalizeDeveloperRole(body: any): any {
  if (!body || typeof body !== "object" || !Array.isArray(body.messages)) {
    return body;
  }

  let changed = false;
  const messages = body.messages.map((msg: any) => {
    if (msg && typeof msg === "object" && msg.role === "developer") {
      changed = true;
      return { ...msg, role: "system" };
    }
    return msg;
  });

  return changed ? { ...body, messages } : body;
}
