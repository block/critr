import { useEffect, useRef, useState } from 'react';
import { exportBoard } from '../lib/api.ts';
import { renderContactSheet } from '../lib/contactSheet.ts';
import { exportFolderName } from '../lib/exportPath.ts';
import { type Board, type ExportResult, errorMessage } from '../model.ts';
import { Check, Copy, FileText, FolderOpen, ImageIcon, X } from './icons.tsx';

interface ExportModalProps {
  board: Board;
  onClose: () => void;
  onExported: (board: Board, path: string) => void;
}

function useContactSheet(board: Board) {
  const [contactSheet, setContactSheet] = useState<string | null>(null);
  const [rendering, setRendering] = useState(true);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => {
    let alive = true;
    setRendering(true);
    setPreviewError(false);
    renderContactSheet(board)
      .then((dataUrl) => {
        if (alive) setContactSheet(dataUrl);
      })
      .catch(() => {
        if (alive) {
          setContactSheet(null);
          setPreviewError(true);
        }
      })
      .finally(() => {
        if (alive) setRendering(false);
      });
    return () => {
      alive = false;
    };
  }, [board]);
  return { contactSheet, rendering, previewError };
}

export default function ExportModal({ board, onClose, onExported }: ExportModalProps) {
  const { contactSheet, rendering, previewError } = useContactSheet(board);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const handleExport = async () => {
    setExporting(true);
    setError('');
    try {
      const res = await exportBoard(board.id, board, contactSheet);
      setResult(res);
      onExported(res.board, res.exportPath);
    } catch (err) {
      setError(`Could not export: ${errorMessage(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    setError('');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setError('Could not copy to the clipboard.');
    }
  };

  const handleClose = () => {
    if (exporting) return;
    dialogRef.current?.close();
    onClose();
  };

  const agentPrompt = result
    ? `Follow the creative direction in ${result.exportPath}/. Read DIRECTION.md and tokens.json, and inspect ${result.files.includes('contact-sheet.png') ? 'contact-sheet.png and any referenced files in refs/' : 'any referenced files in refs/'} before proposing or building designs.`
    : '';

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape uses the native dialog cancel event. Only a backdrop click needs this handler.
    <dialog
      ref={dialogRef}
      className="modal-backdrop"
      aria-labelledby="export-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal-card">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-1 font-mono text-[11px] tracking-[0.06em] text-muted slashed-zero">
              EXPORT PACK
            </div>
            <h2
              id="export-title"
              className="m-0 font-heading text-[20px] font-medium tracking-[-0.02em] text-ink"
            >
              Save Direction Pack to Local Folder
            </h2>
            <p className="mx-0 mt-[5px] mb-0 text-ui text-muted">
              Writes directly to{' '}
              <code className="rounded-md bg-[#efefef] px-[7px] py-0.5 font-mono text-ink">
                ~/moodboards/{exportFolderName(board)}/
              </code>{' '}
              for any agent to read.
            </p>
          </div>
          <button
            type="button"
            className="circle-btn"
            onClick={handleClose}
            disabled={exporting}
            aria-label="Close export modal"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 text-caption">
          <span className="hud-focus-pill">
            <FileText size={15} /> DIRECTION.md
          </span>
          <span className="hud-focus-pill">
            <FileText size={15} /> tokens.json
          </span>
          <span className="hud-focus-pill">
            <ImageIcon size={15} /> contact-sheet.png
          </span>
          <span className="hud-focus-pill">
            <FolderOpen size={15} /> refs/ ({board.items?.length || 0} assets)
          </span>
        </div>

        {/* Contact sheet preview */}
        <div>
          <div className="mb-2 text-caption text-muted">Annotated Contact Sheet Preview</div>
          {rendering ? (
            <div className="code-box">Rendering annotated contact-sheet.png…</div>
          ) : previewError ? (
            <p role="status">The contact sheet could not render. You can still export the pack.</p>
          ) : contactSheet ? (
            <div className="rounded-[18px] border border-solid border-hairline bg-white p-2">
              <img
                src={contactSheet}
                alt="Contact sheet preview"
                className="block max-h-80 w-full rounded-xl bg-canvas object-contain"
              />
            </div>
          ) : null}
        </div>

        {result && (
          <div className="flex flex-col gap-3">
            <div className="export-success-box">
              <div>
                <div className="text-ui font-semibold text-ink">Saved to local folder</div>
                <div className="mt-[3px] font-mono text-[11.5px] text-muted">
                  {result.exportPath}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyText('path', result.exportPath)}
                >
                  {copiedKey === 'path' ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copiedKey === 'path' ? 'Copied Path' : 'Copy Path'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => copyText('prompt', agentPrompt)}
                >
                  {copiedKey === 'prompt' ? <Check size={15} /> : <Copy size={15} />}
                  <span>
                    {copiedKey === 'prompt' ? 'Copied Prompt' : 'Copy Agent Handoff Prompt'}
                  </span>
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-caption text-muted">Generated DIRECTION.md</div>
              <div className="code-box">{result.markdown}</div>
            </div>
          </div>
        )}

        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2.5">
          <button type="button" className="btn" onClick={handleClose} disabled={exporting}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={exporting || rendering}
            onClick={handleExport}
          >
            <FolderOpen size={18} />
            <span>
              {exporting
                ? 'Writing to Disk…'
                : result
                  ? 'Re-Export Folder'
                  : 'Export to ~/moodboards/'}
            </span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
