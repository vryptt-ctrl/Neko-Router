import { Elysia, t } from "elysia";
import { authMiddleware } from "../middleware/auth";
import {
  createInvite,
  listInvites,
  revokeInvite,
  findUserById,
} from "../services/auth";

function inviteStatus(invite: {
  usedAt: number | null;
  expiresAt: number;
}): "active" | "used" | "expired" {
  if (invite.usedAt) return "used";
  if (invite.expiresAt <= Date.now()) return "expired";
  return "active";
}

function serializeInvite(invite: {
  id: string;
  role: string;
  createdBy: string;
  expiresAt: number;
  usedBy: string | null;
  usedAt: number | null;
  createdAt: number;
}) {
  const usedByUser = invite.usedBy ? findUserById(invite.usedBy) : null;
  return {
    id: invite.id,
    role: invite.role,
    createdBy: invite.createdBy,
    createdByName: findUserById(invite.createdBy)?.username || null,
    expiresAt: invite.expiresAt,
    usedBy: invite.usedBy,
    usedByName: usedByUser?.username || null,
    usedAt: invite.usedAt,
    createdAt: invite.createdAt,
    status: inviteStatus(invite),
  };
}

export const invitesRoutes = new Elysia({ prefix: "/api/invites" })
  .use(authMiddleware)
  .onBeforeHandle(({ isOwner, set }) => {
    if (!isOwner) {
      set.status = 403;
      return { error: "Owner access required" };
    }
  })
  .get("/", () => {
    return {
      success: true,
      invites: listInvites().map(serializeInvite),
    };
  })
  .post(
    "/",
    ({ body, currentUser, set }) => {
      if (!currentUser) {
        set.status = 401;
        return { success: false, message: "Unauthorized" };
      }

      const { code, invite } = createInvite(
        currentUser.id,
        body.role ?? "admin",
        body.expiresInHours ?? 48
      );

      return {
        success: true,
        code,
        invite: serializeInvite(invite),
      };
    },
    {
      body: t.Object({
        role: t.Optional(t.Union([t.Literal("owner"), t.Literal("admin")])),
        expiresInHours: t.Optional(t.Number({ minimum: 1, maximum: 720 })),
      }),
    }
  )
  .delete("/:id", ({ params, set }) => {
    revokeInvite(params.id);
    return { success: true };
  });
