import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  X,
} from 'lucide-react';
import { ATTACHMENT_COLUMNS, AttachmentColumnKey } from '../types';
import {
  DriveFileError,
  DrivePreviewBlob,
  extractDriveFileId,
  fetchDriveFilePreview,
} from '../lib/driveFilesApi';

export interface PreviewDocumentItem {
  docType: AttachmentColumnKey;
  url: string;
}

interface DocumentPreviewModalProps {
  isOpen: boolean;
  recordLabel: string;
  documents: PreviewDocumentItem[];
  initialDocType: AttachmentColumnKey;
  googleToken: string | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  isOpen,
  recordLabel,
  documents,
  initialDocType,
  googleToken,
  onClose,
}) => {
  const [activeDocType, setActiveDocType] = useState<AttachmentColumnKey>(initialDocType);
  const [previewMap, setPreviewMap] = useState<Record<string, DrivePreviewBlob>>({});
  const [loadingUrl, setLoadingUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveDocType(initialDocType);
    setErrorMsg(null);
  }, [isOpen, initialDocType]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const orderedDocs = useMemo(() => {
    const byType = new Map<AttachmentColumnKey, PreviewDocumentItem>();
    documents.forEach((d) => {
      if (d.url.trim()) byType.set(d.docType, d);
    });
    return ATTACHMENT_COLUMNS.map((type) => byType.get(type)).filter(
      (item): item is PreviewDocumentItem => Boolean(item)
    );
  }, [documents]);

  const activeDoc =
    orderedDocs.find((d) => d.docType === activeDocType) || orderedDocs[0] || null;

  useEffect(() => {
    if (!isOpen || !activeDoc) return;
    const url = activeDoc.url.trim();
    const fileId = extractDriveFileId(url);
    if (!fileId || !googleToken) {
      setLoadingUrl(null);
      setErrorMsg(null);
      return;
    }

    if (previewMap[url]) {
      setLoadingUrl(null);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    setLoadingUrl(url);
    setErrorMsg(null);

    fetchDriveFilePreview(googleToken, fileId)
      .then((blobInfo) => {
        if (cancelled) return;
        setPreviewMap((prev) => ({ ...prev, [url]: blobInfo }));
      })
      .catch((err) => {
        if (cancelled) return;
        if (
          err instanceof DriveFileError &&
          (err.code === 'NOT_FOUND' || err.code === 'PERMISSION')
        ) {
          setErrorMsg(
            "This document has not been shared with your Google account yet. Ask an Admin User (the file owner) to open Users & Rights and click 'Sync Photo Access' or share the 'People_Data' folder in Google Drive."
          );
          return;
        }
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not load document preview from Google Drive.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeDoc, googleToken, previewMap]);

  if (!isOpen || !activeDoc) return null;

  const activePreview = previewMap[activeDoc.url.trim()] || null;
  const activeFileId = extractDriveFileId(activeDoc.url);
  const isPdf = activePreview?.mimeType === 'application/pdf';
  const isLoading = loadingUrl === activeDoc.url.trim();

  const handleDownload = () => {
    if (!activePreview) return;
    const link = document.createElement('a');
    link.href = activePreview.objectUrl;
    link.download = activePreview.fileName || `${activeDoc.docType.replace(/\s+/g, '_')}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="doc-preview-title"
              className="font-display text-base font-semibold text-slate-900 truncate"
            >
              Identity Documents · {recordLabel}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {activeDoc.docType}
              {activePreview?.fileName ? ` · ${activePreview.fileName}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activePreview && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
            )}
            <a
              href={activeDoc.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open in Drive</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              aria-label="Close document preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Document Switcher Tabs */}
        {orderedDocs.length > 1 && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0">
            {orderedDocs.map((doc) => {
              const isSelected = doc.docType === activeDoc.docType;
              return (
                <button
                  key={doc.docType}
                  type="button"
                  onClick={() => setActiveDocType(doc.docType)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{doc.docType}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Preview Stage */}
        <div className="flex-1 min-h-[340px] bg-slate-100 overflow-auto flex items-center justify-center p-6">
          {isLoading ? (
            <div className="text-center space-y-2.5">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-700 mx-auto" />
              <p className="text-xs font-medium text-slate-600">
                Loading {activeDoc.docType} from Google Drive...
              </p>
            </div>
          ) : errorMsg ? (
            <div className="max-w-md bg-white border border-red-200 rounded-xl p-5 text-center space-y-3">
              <AlertCircle className="h-6 w-6 text-red-600 mx-auto" />
              <p className="text-xs text-red-800 leading-relaxed">{errorMsg}</p>
              <a
                href={activeDoc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Directly in Google Drive</span>
              </a>
            </div>
          ) : activePreview ? (
            isPdf ? (
              <div className="w-full h-[65vh] flex flex-col items-center justify-center gap-3">
                <iframe
                  src={activePreview.objectUrl}
                  title={activeDoc.docType}
                  className="w-full h-full rounded-lg border border-slate-300 bg-white"
                />
              </div>
            ) : (
              <img
                src={activePreview.objectUrl}
                alt={`${recordLabel} - ${activeDoc.docType}`}
                className="max-h-[68vh] max-w-full object-contain rounded-lg shadow-sm border border-slate-200 bg-white"
              />
            )
          ) : !activeFileId ? (
            <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
              <FileText className="h-7 w-7 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-600 break-all">{activeDoc.url}</p>
              <a
                href={activeDoc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Link</span>
              </a>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Connect Google Sheets to load this document preview.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
