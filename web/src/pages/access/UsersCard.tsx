import { KeyRound, Power, Trash2, Users } from "lucide-react";
import type React from "react";
import { Fragment } from "react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  IconButton,
  Input,
  Select,
  TableBody,
  TableHead,
  TableShell,
  Td,
  Th,
  Tr,
} from "../../components/ui";
import type { AuthUser } from "../../lib/api";
import { roleBadgeTone } from "./utils";

interface UsersCardProps {
  users: AuthUser[];
  currentUser: AuthUser;
  onUpdateUser: (
    id: string,
    patch: { role?: "owner" | "admin"; isActive?: boolean },
  ) => Promise<void> | void;
  onDeleteUser: (id: string, username: string) => Promise<void> | void;
  resetTarget: string | null;
  onResetTargetChange: (id: string | null) => void;
  resetPassword: string;
  onResetPasswordChange: (value: string) => void;
  onSubmitResetPassword: (id: string) => Promise<void> | void;
}

const StatusDot: React.FC<{ active: boolean }> = ({ active }) => (
  <span className="inline-flex items-center gap-1.5 text-meta text-fg-muted">
    <span
      className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-success-solid" : "bg-fg-disabled")}
    />
    {active ? "Active" : "Disabled"}
  </span>
);

const rowActionsClass =
  "flex items-center justify-end gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100";

export const UsersCard: React.FC<UsersCardProps> = ({
  users,
  currentUser,
  onUpdateUser,
  onDeleteUser,
  resetTarget,
  onResetTargetChange,
  resetPassword,
  onResetPasswordChange,
  onSubmitResetPassword,
}) => (
  <Card>
    <CardHeader>
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-fg-subtle" />
        <CardTitle>Dashboard Users</CardTitle>
      </div>
      <span className="text-meta text-fg-subtle">
        {users.length} {users.length === 1 ? "account" : "accounts"}
      </span>
    </CardHeader>

    {users.length === 0 ? (
      <EmptyState
        title="No dashboard users."
        description="Invite a member to give them dashboard access."
      />
    ) : (
      <TableShell>
        <TableHead>
          <tr>
            <Th>User</Th>
            <Th>Role</Th>
            <Th>Status</Th>
            <Th>Last login</Th>
            <Th className="text-right">Actions</Th>
          </tr>
        </TableHead>
        <TableBody>
          {users.map((u) => {
            const isSelf = u.id === currentUser.id;
            return (
              <Fragment key={u.id}>
                <Tr className="group">
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-fg">{u.username}</span>
                      {isSelf && <span className="text-micro text-fg-subtle">(you)</span>}
                    </div>
                  </Td>
                  <Td>
                    <Badge tone={roleBadgeTone(u.role)} className="uppercase tracking-wider">
                      {u.role}
                    </Badge>
                  </Td>
                  <Td>
                    <StatusDot active={u.isActive} />
                  </Td>
                  <Td>
                    <span className="text-meta text-fg-subtle">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                    </span>
                  </Td>
                  <Td>
                    {isSelf ? (
                      <div className="text-right text-meta text-fg-subtle">Current account</div>
                    ) : (
                      <div className={rowActionsClass}>
                        <Select
                          value={u.role}
                          onChange={(e) =>
                            onUpdateUser(u.id, {
                              role: e.target.value as "owner" | "admin",
                            })
                          }
                          aria-label={`Role for ${u.username}`}
                          className="h-7 w-auto px-2 text-micro"
                        >
                          <option value="admin">Admin</option>
                          <option value="owner">Owner</option>
                        </Select>

                        <IconButton
                          variant="secondary"
                          size="sm"
                          label={u.isActive ? "Disable user" : "Enable user"}
                          onClick={() => onUpdateUser(u.id, { isActive: !u.isActive })}
                          icon={
                            <Power
                              className={cn(
                                "h-3.5 w-3.5",
                                u.isActive ? "text-success-fg" : "text-fg-subtle",
                              )}
                            />
                          }
                        />

                        <IconButton
                          variant="secondary"
                          size="sm"
                          label="Reset password"
                          onClick={() => {
                            onResetTargetChange(resetTarget === u.id ? null : u.id);
                            onResetPasswordChange("");
                          }}
                          icon={<KeyRound className="h-3.5 w-3.5" />}
                        />

                        <IconButton
                          variant="secondary"
                          size="sm"
                          label="Delete user"
                          onClick={() => onDeleteUser(u.id, u.username)}
                          className="text-danger-fg"
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                        />
                      </div>
                    )}
                  </Td>
                </Tr>

                {resetTarget === u.id && (
                  <Tr className="bg-surface-2 hover:bg-surface-2">
                    <Td colSpan={5}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          type="password"
                          value={resetPassword}
                          onChange={(e) => onResetPasswordChange(e.target.value)}
                          placeholder="New password (min 8)"
                          aria-label={`New password for ${u.username}`}
                          className="min-w-0 flex-1"
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => onSubmitResetPassword(u.id)}
                        >
                          Save
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </TableShell>
    )}
  </Card>
);
