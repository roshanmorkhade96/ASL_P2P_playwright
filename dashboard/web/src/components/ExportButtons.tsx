// Two buttons shown on the Plan, Cases and Analysis panels: Download the exact markdown file, and Copy-for-Jira which
// converts the markdown to HTML (Jira Cloud's rich text editor accepts HTML paste) and writes both the HTML and the
// plain text to the clipboard. No network call; everything runs in the browser.
import { Check, ClipboardCopy, Download } from 'lucide-react';
import { useState } from 'react';
import { markdownToHtml } from '../lib/markdownToHtml';
import { Button } from './ui/primitives';

export function ExportButtons({
  content,
  filename,
  title,
}: {
  /** The markdown text to download / convert. */
  content: string;
  /** Suggested download filename (without directory). */
  filename: string;
  /** Optional title put at the top of the HTML copied to the clipboard. */
  title?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = () => {
    try {
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const copyForJira = async () => {
    try {
      const body = markdownToHtml(content);
      const html = title ? `<h1>${title}</h1>\n${body}` : body;
      if (navigator.clipboard && 'ClipboardItem' in window) {
        const item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([content], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([item]);
      } else {
        await navigator.clipboard.writeText(html);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="ghost" onClick={download} aria-label={`Download ${filename}`}>
        {downloaded ? (
          <Check className="h-4 w-4 text-good" aria-hidden />
        ) : (
          <Download className="h-4 w-4" aria-hidden />
        )}
        <span>{downloaded ? 'Downloaded' : 'Download'}</span>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          void copyForJira();
        }}
        aria-label="Copy as rich HTML for Jira"
      >
        {copied ? (
          <Check className="h-4 w-4 text-good" aria-hidden />
        ) : (
          <ClipboardCopy className="h-4 w-4" aria-hidden />
        )}
        <span>{copied ? 'Copied for Jira' : 'Copy for Jira'}</span>
      </Button>
      {error && (
        <span role="alert" className="text-xs text-critical-ink">
          {error}
        </span>
      )}
    </div>
  );
}
