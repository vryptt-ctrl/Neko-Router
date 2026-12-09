import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Badge } from "../src/web/components/ui/Badge";
import { Button } from "../src/web/components/ui/Button";
import { ConfirmDialog, ConfirmProvider, useConfirm } from "../src/web/components/ui/ConfirmDialog";
import { EmptyState } from "../src/web/components/ui/EmptyState";
import { Field, Input } from "../src/web/components/ui/Input";
import { Modal } from "../src/web/components/ui/Modal";
import { Skeleton } from "../src/web/components/ui/Skeleton";
import { TableBody, TableHead, TableShell, Td, Th, Tr } from "../src/web/components/ui/Table";
import { ToastProvider, useToast } from "../src/web/components/ui/Toast";
import { Toggle } from "../src/web/components/ui/Toggle";

describe("Button", () => {
  test("defaults to type=button and renders its label", () => {
    const html = renderToStaticMarkup(<Button>Save</Button>);
    expect(html).toContain('type="button"');
    expect(html).toContain("Save");
  });

  test("keeps an explicit submit type", () => {
    const html = renderToStaticMarkup(<Button type="submit">Send</Button>);
    expect(html).toContain('type="submit"');
  });

  test("loading disables the button and shows a spinner", () => {
    const html = renderToStaticMarkup(<Button loading>Saving</Button>);
    expect(html).toContain("disabled");
    expect(html).toContain("animate-spin");
  });
});

describe("Badge", () => {
  test("applies the requested tone", () => {
    expect(renderToStaticMarkup(<Badge tone="success">active</Badge>)).toContain("text-success-fg");
    expect(renderToStaticMarkup(<Badge>neutral</Badge>)).toContain("text-fg-muted");
  });
});

describe("Field", () => {
  test("links the label to the input and shows the error", () => {
    const html = renderToStaticMarkup(
      <Field label="API key" htmlFor="api-key" error="Required">
        <Input id="api-key" />
      </Field>
    );
    expect(html).toContain('for="api-key"');
    expect(html).toContain('id="api-key"');
    expect(html).toContain("Required");
  });

  test("shows the hint when there is no error", () => {
    const html = renderToStaticMarkup(
      <Field label="Name" hint="Friendly label">
        <Input />
      </Field>
    );
    expect(html).toContain("Friendly label");
  });
});

describe("Toggle", () => {
  test("exposes switch semantics", () => {
    const html = renderToStaticMarkup(<Toggle checked onChange={() => {}} label="Enable" />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Enable"');
  });
});

describe("Modal", () => {
  test("renders nothing when closed", () => {
    expect(renderToStaticMarkup(<Modal open={false} onClose={() => {}}>Content</Modal>)).toBe("");
  });

  test("renders an accessible dialog when open", () => {
    const html = renderToStaticMarkup(
      <Modal open onClose={() => {}} title="Edit provider">
        <p>Body</p>
      </Modal>
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Edit provider");
    expect(html).toContain("Body");
    expect(html).toContain('aria-label="Close dialog"');
  });

  test("uses ariaLabel when there is no visible title", () => {
    const html = renderToStaticMarkup(
      <Modal open onClose={() => {}} ariaLabel="Provider permissions">
        <p>Body</p>
      </Modal>
    );
    expect(html).toContain('aria-label="Provider permissions"');
    expect(html).not.toContain("Close dialog");
  });
});

describe("ConfirmDialog", () => {
  test("renders message and action buttons", () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog
        open
        title="Delete key?"
        message="This cannot be undone."
        confirmLabel="Delete"
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    expect(html).toContain("Delete key?");
    expect(html).toContain("This cannot be undone.");
    expect(html).toContain("Delete");
    expect(html).toContain("Cancel");
  });
});

describe("ConfirmProvider", () => {
  test("renders children and nothing else while idle", () => {
    const html = renderToStaticMarkup(
      <ConfirmProvider>
        <span>app</span>
      </ConfirmProvider>
    );
    expect(html).toContain("app");
    expect(html).not.toContain('role="dialog"');
  });

  test("useConfirm outside a provider throws", () => {
    const Probe = () => {
      useConfirm();
      return null;
    };
    expect(() => renderToStaticMarkup(<Probe />)).toThrow("ConfirmProvider");
  });
});

describe("EmptyState & Skeleton", () => {
  test("renders title, description and action", () => {
    const html = renderToStaticMarkup(
      <EmptyState
        title="No models"
        description="Enable a provider first."
        action={<Button>Go to providers</Button>}
      />
    );
    expect(html).toContain("No models");
    expect(html).toContain("Enable a provider first.");
    expect(html).toContain("Go to providers");
  });

  test("skeleton is decorative", () => {
    expect(renderToStaticMarkup(<Skeleton className="h-4" />)).toContain('aria-hidden="true"');
  });
});

describe("Table", () => {
  test("renders semantic table markup", () => {
    const html = renderToStaticMarkup(
      <TableShell>
        <TableHead>
          <Tr>
            <Th>Model</Th>
            <Th className="text-right">Tokens</Th>
          </Tr>
        </TableHead>
        <TableBody>
          <Tr>
            <Td>gpt-4o</Td>
            <Td className="text-right">42</Td>
          </Tr>
        </TableBody>
      </TableShell>
    );
    expect(html).toContain("<table");
    expect(html).toContain("<thead");
    expect(html).toContain('scope="col"');
    expect(html).toContain("gpt-4o");
    expect(html).toContain("42");
  });
});

describe("Toast", () => {
  test("provider renders children", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <span>child</span>
      </ToastProvider>
    );
    expect(html).toContain("child");
    expect(html).toContain('aria-live="polite"');
  });

  test("useToast outside a provider throws", () => {
    const Probe = () => {
      useToast();
      return null;
    };
    expect(() => renderToStaticMarkup(<Probe />)).toThrow("ToastProvider");
  });
});
