import { Elysia, t } from "elysia";
import { authMiddleware } from "../middleware/auth";
import {
  listUsers,
  findUserById,
  countOwners,
  updateUser,
  deleteUser,
  updateUserPassword,
  toPublicUser,
  type UserRole,
} from "../services/auth";

export const usersRoutes = new Elysia({ prefix: "/api/users" })
  .use(authMiddleware)
  .onBeforeHandle(({ isOwner, set }) => {
    if (!isOwner) {
      set.status = 403;
      return { error: "Owner access required" };
    }
  })
  .get("/", () => {
    return { success: true, users: listUsers().map(toPublicUser) };
  })
  .patch(
    "/:id",
    ({ params, body, currentUser, set }) => {
      const target = findUserById(params.id);
      if (!target) {
        set.status = 404;
        return { success: false, message: "User not found" };
      }

      if (currentUser?.id === target.id) {
        set.status = 400;
        return {
          success: false,
          message: "You cannot change your own role or active status",
        };
      }

      const nextRole = (body.role ?? target.role) as UserRole;
      const nextActive =
        body.isActive === undefined ? Boolean(target.isActive) : body.isActive;

      const losesOwner =
        target.role === "owner" &&
        (nextRole !== "owner" || !nextActive);

      if (losesOwner && countOwners() <= 1) {
        set.status = 400;
        return {
          success: false,
          message: "The last active owner cannot be demoted or deactivated",
        };
      }

      updateUser(target.id, {
        role: body.role,
        isActive: body.isActive,
      });

      return {
        success: true,
        user: toPublicUser(findUserById(target.id)!),
      };
    },
    {
      body: t.Object({
        role: t.Optional(
          t.Union([t.Literal("owner"), t.Literal("admin")])
        ),
        isActive: t.Optional(t.Boolean()),
      }),
    }
  )
  .post(
    "/:id/reset-password",
    async ({ params, body, set }) => {
      const target = findUserById(params.id);
      if (!target) {
        set.status = 404;
        return { success: false, message: "User not found" };
      }

      const result = await updateUserPassword(target.id, body.newPassword);
      if (!result.success) {
        set.status = 400;
        return { success: false, message: result.error };
      }

      return { success: true, message: "Password reset successfully" };
    },
    {
      body: t.Object({
        newPassword: t.String({ minLength: 8 }),
      }),
    }
  )
  .delete("/:id", ({ params, currentUser, set }) => {
    const target = findUserById(params.id);
    if (!target) {
      set.status = 404;
      return { success: false, message: "User not found" };
    }

    if (currentUser?.id === target.id) {
      set.status = 400;
      return { success: false, message: "You cannot delete your own account" };
    }

    if (target.role === "owner" && countOwners() <= 1) {
      set.status = 400;
      return { success: false, message: "The last active owner cannot be deleted" };
    }

    deleteUser(target.id);
    return { success: true };
  });
