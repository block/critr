import React, { useEffect, useState } from 'react';
import { X, FolderOutput, Copy, Check, FileText, Image as ImageIcon } from 'lucide-react';
import { renderContactSheet } from '../lib/contactSheet.js';
import { exportBoard } from '../lib/api.js';

export default function ExportModal({ board, onClose, onExported }) {
  const [contactSheet, setContactSheet] = useState(null);
  const [rendering, setRendering] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  useEffect(() => {
    let alive = true;
    setRendering(true);
    renderContactSheet(board)
      .then((dataUrl) => {
        if (alive) setContactSheet(dataUrl);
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
    try {
      const res = await exportBoard(board.id, board, contactSheet);
      setResult(res);
      onExported(res.board, res.exportPath);
    } finally {
      setExporting(false);
    }
  };

  const copyText = async (key, text) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const slug =
    (board.title || 'untitled-board')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'untitled-board';

  const agentPrompt = result
    ? `Follow the creative direction in ${result.exportPath}/ — read DIRECTION.md and tokens.json, and inspect contact-sheet.png (plus any referenced files in refs/) before proposing or building designs.`
    : '';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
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
                ~/moodboards/{slug}/
              </code>{' '}
              for any agent to read.
            </p>
          </div>
          <button
            className="circle-btn"
            onClick={onClose}
            aria-label="Close export modal"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
          <span className="hud-focus-pill">
            <FileText size={12} /> DIRECTION.md
          </span>
          <span className="hud-focus-pill">
            <FileText size={12} /> tokens.json
          </span>
          <span className="hud-focus-pill">
            <ImageIcon size={12} /> contact-sheet.png
          </span>
          <span className="hud-focus-pill">
            <FolderOutput size={12} /> refs/ ({board.items?.length || 0} assets)
          </span>
        </div>

        {/* Contact sheet preview */}
        <div>
          <div style={{ fontSize: 12, color: 'var(--studio-muted)', marginBottom: 8 }}>
            Annotated Contact Sheet Preview
          </div>
          {rendering ? (
            <div className="code-box">Rendering annotated contact-sheet.png…</div>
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
                  {copiedKey === 'path' ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedKey === 'path' ? 'Copied Path' : 'Copy Path'}</span>
                </button>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => copyText('prompt', agentPrompt)}
                >
                  {copiedKey === 'prompt' ? <Check size={12} /> : <Copy size={12} />}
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

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button className="btn" onClick={onClose}>
            Close
          </button>
          <button
            className="btn btn-primary"
            disabled={exporting || rendering}
            onClick={handleExport}
          >
            <FolderOutput size={14} />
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
    </div>
  );
}
