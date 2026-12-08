import type { UpstreamKey } from "../../db/schema";
import { parseUpstreamModels } from "../router";

export function resolveCompatModel(upstream: UpstreamKey, requestedModel: string): string {
  const requested = (requestedModel || "").trim();

  if ((upstream as any).followUpstream) return requested;

  const models = parseUpstreamModels((upstream as any).models).filter((model) => model.enabled);

  if (models.length === 0) return requested;

  const target = requested.toLowerCase();
  const cleanTarget = target.includes("/") ? target.split("/").slice(1).join("/") : target;

  if (!cleanTarget || cleanTarget === "unknown") return models[0]!.id;

  const found = models.find((model) => {
    const id = model.id.toLowerCase();
    const cleanId = id.includes("/") ? id.split("/").slice(1).join("/") : id;
    return id === target || id === cleanTarget || cleanId === cleanTarget;
  });

  return found ? found.id : models[0]!.id;
}
