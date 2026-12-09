import { AlertTriangle, CheckCircle2, Database, Download, Trash2, Upload } from "lucide-react";
import type React from "react";
import type { RefObject } from "react";
import { Button, Card, CardTitle } from "../ui";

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
  <Card className="p-6 space-y-5">
    <div className="flex items-center space-x-2 pb-2 border-b border-line">
      <Database className="w-5 h-5 text-brand-400" />
      <CardTitle>Database Persistence & WAL</CardTitle>
    </div>

    <p className="text-xs text-fg-subtle leading-relaxed">
      Neko-Router runs on native <code className="font-mono text-fg">bun:sqlite</code> with
      Write-Ahead Logging (<code className="font-mono text-fg">PRAGMA journal_mode = WAL</code>) for
      high concurrent throughput.
    </p>

    {importStatus && (
      <div
        className={`p-3 rounded-md text-xs flex items-center space-x-2 ${importStatus.success ? "bg-success-bg border border-success-border text-success-fg" : "bg-danger-bg border border-danger-border text-danger-fg"}`}
      >
        {importStatus.success ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0" />
        )}
        <span>{importStatus.message}</span>
      </div>
    )}

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
      {/* Export Button */}
      <Button
        type="button"
        variant="secondary"
        onClick={onExport}
        className="h-auto flex-col items-stretch justify-start gap-0 p-4 text-left group"
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-fg">Export Database</span>
          <Download className="w-4 h-4 text-fg-muted group-hover:text-fg transition-colors" />
        </div>
        <p className="text-[11px] text-fg-subtle">
          Checkpoints WAL and downloads a full <code className="font-mono">.sqlite</code> binary
          snapshot.
        </p>
      </Button>

      {/* Import Button */}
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
          className="w-full h-full flex-col items-stretch justify-start gap-0 p-4 text-left group"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-fg">
              {importing ? "Validating DB..." : "Import Database"}
            </span>
            <Upload className="w-4 h-4 text-fg-muted group-hover:text-fg transition-colors" />
          </div>
          <p className="text-[11px] text-fg-subtle">
            Upload an existing database with schema and integrity verification.
          </p>
        </Button>
      </div>
    </div>

    {/* Model health reset */}
    <div className="pt-2 border-t border-line space-y-2">
      <Button
        type="button"
        variant="secondary"
        onClick={onClearErrorLogs}
        disabled={clearingErrorLogs}
        className="w-full h-auto flex-col items-stretch justify-start gap-0 p-4 text-left group border-danger-border"
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-danger-fg">
            {clearingErrorLogs ? "Clearing error records..." : "Reset Model Health Status"}
          </span>
          <Trash2 className="w-4 h-4 text-danger-fg group-hover:scale-110 transition-transform" />
        </div>
        <p className="text-[11px] text-fg-subtle">
          Deletes all failed/error telemetry records so model success rates recalculate back to
          100%. HTTP 400 (bad request) responses are no longer counted in model health metrics.
        </p>
      </Button>

      {errorClearStatus && (
        <div
          className={`p-3 rounded-md text-xs flex items-center space-x-2 ${errorClearStatus.success ? "bg-success-bg border border-success-border text-success-fg" : "bg-danger-bg border border-danger-border text-danger-fg"}`}
        >
          {errorClearStatus.success ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{errorClearStatus.message}</span>
        </div>
      )}
    </div>
  </Card>
);
