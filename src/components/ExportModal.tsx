import { errorMessage, type Board, type ExportResult } from '../model.ts';
import React, { useEffect, useRef, useState } from 'react';
import { X, FolderOpen, Copy, Check, FileText, ImageIcon } from './icons.tsx';
import { renderContactSheet } from '../lib/contactSheet.ts';
import { exportFolderName } from '../lib/exportPath.ts';
import { exportBoard } from '../lib/api.ts';

interface ExportModalProps {
  board: Board;
  onClose: () => void;
  onExported: (board: Board, path: string) => void;
}

export default function ExportModal({ board, onClose, onExported }: ExportModalProps) {
  const [contactSheet, setContactSheet] = useState<string | null>(null);
  const [rendering, setRendering] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [previewError, setPreviewError] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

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
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontVariantNumeric: 'slashed-zero',
                fontSize: 11,
                color: 'var(--studio-muted)',
                letterSpacing: '0.06em',
                marginBottom: 4
              }}
            >
              EXPORT PACK
            </div>
            <h2
              id="export-title"
              style={{
                margin: 0,
                fontFamily: 'var(--font-heading)',
                fontSize: 20,
                fontWeight: 500,
                letterSpacing: '-0.02em',
                color: 'var(--studio-ink-strong)'
              }}
            >
              Save Direction Pack to Local Folder
            </h2>
            <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--studio-muted)' }}>
              Writes directly to{' '}
              <code
                style={{
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--studio-ink-strong)',
                  background: '#efefef',
                  padding: '2px 7px',
                  borderRadius: 6
                }}
              >
                ~/moodboards/{exportFolderName(board)}/
              </code>{' '}
              for any agent to read.
            </p>
          </div>
          <button
            className="circle-btn"
            onClick={handleClose}
            disabled={exporting}
            aria-label="Close export modal"
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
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
          <div style={{ fontSize: 12, color: 'var(--studio-muted)', marginBottom: 8 }}>
            Annotated Contact Sheet Preview
          </div>
          {rendering ? (
            <div className="code-box">Rendering annotated contact-sheet.png…</div>
          ) : previewError ? (
            <p role="status">The contact sheet could not render. You can still export the pack.</p>
          ) : contactSheet ? (
            <div
              style={{
                padding: 8,
                borderRadius: 18,
                background: '#ffffff',
                border: '1px solid var(--studio-border)'
              }}
            >
              <img
                src={contactSheet}
                alt="Contact sheet preview"
                style={{
                  display: 'block',
                  width: '100%',
                  borderRadius: 12,
                  maxHeight: 320,
                  objectFit: 'contain',
                  background: '#f1f1f1'
                }}
              />
            </div>
          ) : null}
        </div>

        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="export-success-box">
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--studio-ink-strong)' }}>
                  Saved to local folder
                </div>
                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11.5,
                    color: 'var(--studio-muted)',
                    marginTop: 3
                  }}
                >
                  {result.exportPath}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-sm" onClick={() => copyText('path', result.exportPath)}>
                  {copiedKey === 'path' ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copiedKey === 'path' ? 'Copied Path' : 'Copy Path'}</span>
                </button>
                <button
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
              <div style={{ fontSize: 12, color: 'var(--studio-muted)', marginBottom: 6 }}>
                Generated DIRECTION.md
              </div>
              <div className="code-box">{result.markdown}</div>
            </div>
          </div>
        )}

        {error && <p role="alert">{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" onClick={handleClose} disabled={exporting}>
            Close
          </button>
          <button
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
