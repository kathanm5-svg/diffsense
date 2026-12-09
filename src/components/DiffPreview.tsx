import { parseUnifiedDiff } from '../engine/diffParser';

interface DiffPreviewProps {
  diff: string;
}

export function DiffPreview({ diff }: DiffPreviewProps) {
  const parsed = parseUnifiedDiff(diff);

  return (
    <div className="diff-preview" role="region" aria-label="Highlighted code diff preview">
      {parsed.allLines.map((line, idx) => {
        const prefix =
          line.type === 'add'
            ? '+'
            : line.type === 'remove'
              ? '-'
              : line.type === 'context'
                ? ' '
                : '';
        return (
          <div key={idx} className={`diff-line ${line.type}`}>
            <span>
              {prefix}
              {line.content}
            </span>
          </div>
        );
      })}
    </div>
  );
}
