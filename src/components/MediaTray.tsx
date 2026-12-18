import type React from 'react';
import { useRef, useState } from 'react';
import { ArrowRight, Link, Sparkle, UploadSimple, X } from './icons.tsx';

export interface MediaTrayProps {
  loadingDemo: boolean;
  onUploadFiles: (files: File[]) => void;
  onImportUrl: (url: string) => Promise<boolean>;
  onLoadDemo: () => void;
}

function focusInput(input: HTMLInputElement | null) {
  input?.focus();
}

export function useMediaTray(onImportUrl: MediaTrayProps['onImportUrl']) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [trayOpen, setTrayOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlVal, setUrlVal] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlVal.trim()) return;
    setImportingUrl(true);
    try {
      if (await onImportUrl(urlVal.trim())) {
        setUrlVal('');
        setUrlOpen(false);
        setTrayOpen(false);
      }
    } finally {
      setImportingUrl(false);
    }
  };
  return {
    fileInputRef,
    trayOpen,
    setTrayOpen,
    urlOpen,
    setUrlOpen,
    urlVal,
    setUrlVal,
    importingUrl,
    handleUrlSubmit
  };
}

export type Tray = ReturnType<typeof useMediaTray>;

export function MediaTray({
  tray,
  loadingDemo,
  onLoadDemo,
  onUploadFiles
}: { tray: Tray } & Pick<MediaTrayProps, 'loadingDemo' | 'onLoadDemo' | 'onUploadFiles'>) {
  const {
    fileInputRef,
    trayOpen,
    setTrayOpen,
    urlOpen,
    setUrlOpen,
    urlVal,
    setUrlVal,
    importingUrl,
    handleUrlSubmit
  } = tray;
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onUploadFiles(Array.from(e.target.files));
            setTrayOpen(false);
          }
          e.target.value = '';
        }}
      />

      {/* Staggered frosted action tiles (animation ref homage) */}
      {trayOpen && !urlOpen && (
        <div className="flex flex-wrap items-stretch justify-center gap-2.5">
          <button
            type="button"
            className="action-tile"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadSimple size={32} />
            <span className="font-heading text-[13.5px] leading-tight font-medium tracking-[-0.01em]">
              Add
              <br />
              Media
            </span>
          </button>

          <button type="button" className="action-tile" onClick={() => setUrlOpen(true)}>
            <Link size={32} />
            <span className="font-heading text-[13.5px] leading-tight font-medium tracking-[-0.01em]">
              Clip
              <br />
              URL
            </span>
          </button>

          <button
            type="button"
            className="action-tile"
            disabled={loadingDemo}
            onClick={() => {
              onLoadDemo();
              setTrayOpen(false);
            }}
          >
            <Sparkle size={32} />
            <span className="font-heading text-[13.5px] leading-tight font-medium tracking-[-0.01em]">
              {loadingDemo ? (
                'Loading…'
              ) : (
                <>
                  Sample
                  <br />
                  Assets
                </>
              )}
            </span>
          </button>
        </div>
      )}

      {/* Clean inline URL clipper pill */}
      {urlOpen && (
        <form className="action-url-pop" onSubmit={handleUrlSubmit}>
          <Link size={18} color="#777777" />
          <input
            ref={focusInput}
            className="hud-input"
            readOnly={importingUrl}
            aria-label="Media URL"
            value={urlVal}
            onChange={(e) => setUrlVal(e.target.value)}
            placeholder="Paste image, video, or audio URL…"
          />
          <button
            className="circle-btn circle-btn-dark circle-btn-sm"
            type="submit"
            disabled={importingUrl || !urlVal.trim()}
            aria-label="Clip URL"
          >
            <ArrowRight size={16} />
          </button>
          <button
            className="circle-btn circle-btn-sm"
            type="button"
            onClick={() => setUrlOpen(false)}
            aria-label="Cancel URL clip"
          >
            <X size={16} />
          </button>
        </form>
      )}
    </>
  );
}
