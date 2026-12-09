export interface DiffLine {
  type: 'add' | 'remove' | 'context' | 'meta';
  content: string;
  filePath: string;
  lineNumber: number;
}

export interface ParsedDiff {
  files: string[];
  addedLines: DiffLine[];
  removedLines: DiffLine[];
  contextLines: DiffLine[];
  allLines: DiffLine[];
  isUnifiedDiff: boolean;
  totalAdded: number;
  totalRemoved: number;
}

/**
 * Parses a unified diff (git diff / PR diff) into structured line records.
 * If the user pastes a raw code snippet without diff markers, treats all non-empty lines as added code.
 */
export function parseUnifiedDiff(raw: string): ParsedDiff {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const files: string[] = [];
  const addedLines: DiffLine[] = [];
  const removedLines: DiffLine[] = [];
  const contextLines: DiffLine[] = [];
  const allLines: DiffLine[] = [];

  const isUnifiedDiff = lines.some(
    (l) => l.startsWith('+++ ') || l.startsWith('--- ') || l.startsWith('@@ ') || l.startsWith('diff --git ')
  );

  let currentFile = 'snippet.ts';
  let newLineNum = 0;
  let oldLineNum = 0;

  if (!isUnifiedDiff) {
    lines.forEach((content, idx) => {
      const entry: DiffLine = {
        type: 'add',
        content,
        filePath: currentFile,
        lineNumber: idx + 1,
      };
      allLines.push(entry);
      if (content.trim().length > 0) {
        addedLines.push(entry);
      }
    });
    return {
      files: [currentFile],
      addedLines,
      removedLines,
      contextLines,
      allLines,
      isUnifiedDiff: false,
      totalAdded: addedLines.length,
      totalRemoved: 0,
    };
  }

  for (const line of lines) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).trim();
      if (!files.includes(currentFile)) files.push(currentFile);
      allLines.push({ type: 'meta', content: line, filePath: currentFile, lineNumber: 0 });
      continue;
    }
    if (line.startsWith('+++ ')) {
      currentFile = line.slice(4).trim();
      if (!files.includes(currentFile)) files.push(currentFile);
      allLines.push({ type: 'meta', content: line, filePath: currentFile, lineNumber: 0 });
      continue;
    }
    if (line.startsWith('--- ') || line.startsWith('diff --git ') || line.startsWith('index ')) {
      allLines.push({ type: 'meta', content: line, filePath: currentFile, lineNumber: 0 });
      continue;
    }
    if (line.startsWith('@@ ')) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (match) {
        oldLineNum = Number(match[1]) - 1;
        newLineNum = Number(match[2]) - 1;
      }
      allLines.push({ type: 'meta', content: line, filePath: currentFile, lineNumber: newLineNum });
      continue;
    }
    if (line.startsWith('+')) {
      newLineNum += 1;
      const entry: DiffLine = {
        type: 'add',
        content: line.slice(1),
        filePath: currentFile,
        lineNumber: newLineNum,
      };
      addedLines.push(entry);
      allLines.push(entry);
      continue;
    }
    if (line.startsWith('-')) {
      oldLineNum += 1;
      const entry: DiffLine = {
        type: 'remove',
        content: line.slice(1),
        filePath: currentFile,
        lineNumber: oldLineNum,
      };
      removedLines.push(entry);
      allLines.push(entry);
      continue;
    }

    oldLineNum += 1;
    newLineNum += 1;
    const entry: DiffLine = {
      type: 'context',
      content: line.startsWith(' ') ? line.slice(1) : line,
      filePath: currentFile,
      lineNumber: newLineNum,
    };
    contextLines.push(entry);
    allLines.push(entry);
  }

  if (files.length === 0) {
    files.push(currentFile);
  }

  return {
    files,
    addedLines,
    removedLines,
    contextLines,
    allLines,
    isUnifiedDiff: true,
    totalAdded: addedLines.length,
    totalRemoved: removedLines.length,
  };
}
