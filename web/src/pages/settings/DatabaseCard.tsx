import { AlertTriangle, CheckCircle2, Database, Download, Trash2, Upload } from "lucide-react";
import type React from "react";
import type { RefObject } from "react";
import { Button, Card, CardBody, CardHeader, CardTitle } from "../../components/ui";

interface DatabaseCardProps {
  importStatus: { success?: boolean; message?: string } | null;
  importing: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onExport: () => void;
  onImportFileChange: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void> | void;
  clearingErrorLogs: boolean;
  errorClearStatus: { success?: boolean; message?: string } | null;
  onClearErrorLogs: () => Promise<void> | void;
}

const StatusLine: React.FC<{ status: { success?: boolean; message?: string } }> = ({ status }) => (
  <div
    className={`flex items-start gap-2 text-micro ${
      status.success ? "text-success-fg" : "text-danger-fg"
    }`}
  >
    {status.success ? (
      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    ) : (
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    )}
    <span className="break-words">{status.message}</span>
  </div>
);

export const DatabaseCard: React.FC<DatabaseCardProps> = ({
  importStatus,
  importing,
  fileInputRef,
  onExport,
  onImportFileChange,
  clearingErrorLogs,
  errorClearStatus,
  onClearErrorLogs,
}) => (
  <Card>
    <CardHeader>
      <div className="flex items-center gap-2">
        <Database className="h-4 w-4 text-fg-subtle" />
        <CardTitle>Database Persistence</CardTitle>
      </div>
      <span className="font-mono text-micro uppercase tracking-wider text-fg-subtle">
        SQLite WAL
      </span>
    </CardHeader>
    <CardBody className="space-y-4">
      <p className="text-body-sm leading-relaxed text-fg-muted">
        Neko-Router runs on native <code className="font-mono text-micro text-fg">bun:sqlite</code>{" "}
        with Write-Ahead Logging (
        <code className="font-mono text-micro text-fg">PRAGMA journal_mode = WAL</code>) for high
        concurrent throughput.
      </p>

      {importStatus && <StatusLine status={importStatus} />}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onExport}
          className="h-auto items-start justify-start gap-2 px-3 py-2.5 text-left"
        >
          <Download className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
          <span className="min-w-0">
            <span className="block text-body-sm font-medium text-fg">Export Database</span>
            <span className="mt-0.5 block text-micro font-normal text-fg-subtle">
              Checkpoints WAL and downloads a full .sqlite snapshot.
            </span>
          </span>
        </Button>

        <div>
          <input
            type="file"
            ref={fileInputRef}
            accept=".sqlite,.db"
            onChange={onImportFileChange}
            className="hidden"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="h-full w-full items-start justify-start gap-2 border-danger-border px-3 py-2.5 text-left text-danger-fg hover:bg-danger-bg"
          >
            <Upload className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-body-sm font-medium">
                {importing ? "Validating DB..." : "Import Database"}
              </span>
              <span className="mt-0.5 block text-micro font-normal text-fg-subtle">
                Replaces current keys and logs after schema and integrity checks.
              </span>
            </span>
          </Button>
        </div>
      </div>

      <div className="space-y-2 border-t border-line pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-body-sm font-medium text-fg">Reset Model Health Status</p>
            <p className="mt-0.5 text-micro leading-relaxed text-fg-subtle">
              Deletes failed/error telemetry so success rates recalculate back toward 100%. HTTP 400
              responses are no longer counted in model health metrics.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClearErrorLogs}
            disabled={clearingErrorLogs}
            className="shrink-0 border-danger-border text-danger-fg hover:bg-danger-bg"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearingErrorLogs ? "Clearing..." : "Reset"}
          </Button>
        </div>
        {errorClearStatus && <StatusLine status={errorClearStatus} />}
      </div>
    </CardBody>
  </Card>
);
