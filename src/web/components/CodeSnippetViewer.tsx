import type React from "react";

interface CodeSnippetViewerProps {
  code: string;
  language: "openai" | "anthropic" | "curl";
}

export const CodeSnippetViewer: React.FC<CodeSnippetViewerProps> = ({ code, language }) => {
  const isCurl = language === "curl";

  const renderHighlightedLine = (line: string) => {
    if (!line) return "\n";

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;

    const regex = isCurl
      ? /(#[^\n]*)|("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*')|(\bcurl\b)|(-[a-zA-Z]+)|(https?:\/\/[^\s\\]+)/g
      : /(\/\/[^\n]*)|("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*')|(\b(?:import|from|const|let|var|new|await|async|for|of|in|if|return)\b)|(\b(?:true|false|null|undefined|\d+)\b)|(\b[a-zA-Z_$][a-zA-Z0-9_$]*(?=\s*:))|(\b(?:OpenAI|Anthropic)\b)|(\b[a-zA-Z_$][a-zA-Z0-9_$]*(?=\s*\())/g;

    let match: RegExpExecArray | null = regex.exec(line);

    while (match !== null) {
      if (match.index > lastIndex) {
        parts.push(
          <span key={`text-${lastIndex}`} className="text-fg-muted">
            {line.substring(lastIndex, match.index)}
          </span>,
        );
      }

      const token = match[0];
      const key = `token-${match.index}`;

      if (isCurl) {
        if (match[1]) {
          parts.push(
            <span key={key} className="text-fg-muted italic">
              {token}
            </span>,
          );
        } else if (match[2]) {
          parts.push(
            <span key={key} className="text-success-fg font-medium">
              {token}
            </span>,
          );
        } else if (match[3]) {
          parts.push(
            <span key={key} className="text-info-fg font-bold">
              {token}
            </span>,
          );
        } else if (match[4]) {
          parts.push(
            <span key={key} className="text-warning-fg font-medium">
              {token}
            </span>,
          );
        } else if (match[5]) {
          parts.push(
            <span key={key} className="text-info-fg underline underline-offset-2">
              {token}
            </span>,
          );
        } else {
          parts.push(
            <span key={key} className="text-fg">
              {token}
            </span>,
          );
        }
      } else {
        if (match[1]) {
          parts.push(
            <span key={key} className="text-fg-muted italic">
              {token}
            </span>,
          );
        } else if (match[2]) {
          parts.push(
            <span key={key} className="text-success-fg">
              {token}
            </span>,
          );
        } else if (match[3]) {
          parts.push(
            <span key={key} className="text-brand-300 font-semibold">
              {token}
            </span>,
          );
        } else if (match[4]) {
          parts.push(
            <span key={key} className="text-warning-fg">
              {token}
            </span>,
          );
        } else if (match[5]) {
          parts.push(
            <span key={key} className="text-info-fg font-medium">
              {token}
            </span>,
          );
        } else if (match[6]) {
          parts.push(
            <span key={key} className="text-warning-fg font-semibold">
              {token}
            </span>,
          );
        } else if (match[7]) {
          parts.push(
            <span key={key} className="text-info-fg">
              {token}
            </span>,
          );
        } else {
          parts.push(
            <span key={key} className="text-fg">
              {token}
            </span>,
          );
        }
      }

      lastIndex = regex.lastIndex;
      match = regex.exec(line);
    }

    if (lastIndex < line.length) {
      parts.push(
        <span key={`text-tail-${lastIndex}`} className="text-fg">
          {line.substring(lastIndex)}
        </span>,
      );
    }

    return parts;
  };

  const lines = code.split("\n");

  return (
    <pre className="text-xs font-mono overflow-x-auto leading-relaxed text-fg selection:bg-surface-4">
      <code>
        {lines.map((line, idx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines are static per render
          <div key={idx} className="table-row">
            <span className="table-cell pr-4 select-none text-fg-muted text-right text-[11px] w-7 font-mono">
              {idx + 1}
            </span>
            <span className="table-cell whitespace-pre">{renderHighlightedLine(line)}</span>
          </div>
        ))}
      </code>
    </pre>
  );
};
