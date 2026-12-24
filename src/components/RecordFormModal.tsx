import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ATTACHMENT_COLUMNS,
  AttachmentColumnKey,
  getColumnDisplayLabel,
  isNrcOrPassportColumn,
  PendingAttachmentsMap,
  SheetRecord,
} from '../types';
import {
  getNextSrNo,
  isBaseRequiredColumn,
  validateRecord,
} from '../lib/validation';
import {
  DrivePreviewBlob,
  extractDriveFileId,
  fetchDriveFilePreview,
  formatBytes,
  isAttachmentColumn,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '../lib/driveFilesApi';

interface RecordFormModalProps {
  isOpen: boolean;
  mode: 'add' | 'edit';
  headers: string[];
  records: SheetRecord[];
  editingRecord: SheetRecord | null;
  googleToken: string | null;
  onClose: () => void;
  onRequestSave: (
    values: Record<string, string>,
    changedFields: Array<{ label: string; value: string }>,
    pendingAttachments: PendingAttachmentsMap
  ) => void;
}

const ATTACHMENT_SLOT_META: Record<
  AttachmentColumnKey,
  { subtitle: string; badge: string }
> = {
  'NRC Front': {
    subtitle: 'Front side of NRC card',
    badge: 'NRC Photo 1',
  },
  'NRC Back': {
    subtitle: 'Back side of NRC card',
    badge: 'NRC Photo 2',
  },
  Passport: {
    subtitle: 'Passport bio-data page',
    badge: 'Passport Photo',
  },
};

function getFieldPlaceholder(header: string): string {
  if (isNrcOrPassportColumn(header)) {
    return 'e.g. 12/MaYaKa(N)123456 or MA123456';
  }
  const key = header.trim().toLowerCase();
  switch (key) {
    case 'sr no':
      return '1';
    case 'phone no':
      return '09791234567';
    case 'name':
      return 'e.g. Aung Aung';
    case 'father name':
      return 'e.g. U Ba';
    case 'address':
      return 'Street, Ward, Township, City';
    case 'remark1':
    case 'remark2':
      return 'Optional note';
    default:
      return `Enter ${header}`;
  }
}

function isMultilineColumn(header: string): boolean {
  const key = header.trim().toLowerCase();
  return key === 'address' || key === 'remark1' || key === 'remark2';
}

function isFullWidthColumn(header: string): boolean {
  const key = header.trim().toLowerCase();
  return key === 'father name' || key === 'address';
}

function isMonoColumn(header: string): boolean {
  const key = header.trim().toLowerCase();
  return key === 'sr no' || key === 'phone no' || isNrcOrPassportColumn(header);
}

function findMatchingHeaderName(
  headers: string[],
  docType: AttachmentColumnKey
): string | null {
  const target = docType.toLowerCase();
  return headers.find((h) => h.trim().toLowerCase() === target) ?? null;
}

export const RecordFormModal: React.FC<RecordFormModalProps> = ({
  isOpen,
  mode,
  headers,
  records,
  editingRecord,
  googleToken,
  onClose,
  onRequestSave,
}) => {
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);

  // Attachment state (NRC Front, NRC Back, Passport)
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachmentsMap>({});
  const [localPreviews, setLocalPreviews] = useState<
    Partial<Record<AttachmentColumnKey, string>>
  >({});
  const [savedDrivePreviews, setSavedDrivePreviews] = useState<
    Partial<Record<AttachmentColumnKey, DrivePreviewBlob>>
  >({});
  const [loadingSavedPreview, setLoadingSavedPreview] = useState<
    Partial<Record<AttachmentColumnKey, boolean>>
  >({});
  const [attachmentErrors, setAttachmentErrors] = useState<
    Partial<Record<AttachmentColumnKey, string>>
  >({});

  const fileInputRefs = useRef<Partial<Record<AttachmentColumnKey, HTMLInputElement | null>>>(
    {}
  );
  const localPreviewsRef = useRef<Partial<Record<AttachmentColumnKey, string>>>({});

  useEffect(() => {
    localPreviewsRef.current = localPreviews;
  }, [localPreviews]);

  // Text/data columns exclude the 3 dedicated attachment columns
  const regularHeaders = useMemo(
    () => headers.filter((h) => !isAttachmentColumn(h)),
    [headers]
  );

  // Revoke any local object URLs on close/unmount
  const clearAllLocalPreviews = () => {
    Object.values(localPreviewsRef.current).forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
    setLocalPreviews({});
  };

  useEffect(() => {
    if (!isOpen) {
      clearAllLocalPreviews();
      return;
    }
    const initial: Record<string, string> = {};
    if (mode === 'edit' && editingRecord) {
      headers.forEach((h) => {
        initial[h] = editingRecord.values[h] ?? '';
      });
    } else {
      const nextSr = getNextSrNo(headers, records);
      headers.forEach((h) => {
        initial[h] = h.trim().toLowerCase() === 'sr no' ? nextSr : '';
      });
    }
    setFormValues(initial);
    setTouched({});
    setHasSubmitted(false);
    setPendingAttachments({});
    setAttachmentErrors({});
    setSavedDrivePreviews({});
    setLoadingSavedPreview({});
    clearAllLocalPreviews();
  }, [isOpen, mode, editingRecord, headers, records]);

  // Load authenticated Drive thumbnails for existing attachments in edit mode
  useEffect(() => {
    if (!isOpen || mode !== 'edit' || !editingRecord || !googleToken) return;

    let cancelled = false;
    ATTACHMENT_COLUMNS.forEach((docType) => {
      const colName = findMatchingHeaderName(headers, docType);
      const savedUrl = colName ? (editingRecord.values[colName] ?? '').trim() : '';
      const fileId = extractDriveFileId(savedUrl);
      if (!fileId) return;

      setLoadingSavedPreview((prev) => ({ ...prev, [docType]: true }));
      fetchDriveFilePreview(googleToken, fileId)
        .then((blobInfo) => {
          if (cancelled) return;
          setSavedDrivePreviews((prev) => ({ ...prev, [docType]: blobInfo }));
        })
        .catch(() => {
          // Non-fatal: user can still open link directly in Drive
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingSavedPreview((prev) => ({ ...prev, [docType]: false }));
          }
        });
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, editingRecord, headers, googleToken]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const validation = useMemo(
    () =>
      validateRecord(
        headers,
        formValues,
        records,
        mode === 'edit' && editingRecord ? editingRecord.rowIndex : null
      ),
    [headers, formValues, records, mode, editingRecord]
  );

  if (!isOpen) return null;

  const handleFieldChange = (header: string, value: string) => {
    setFormValues((prev) => ({ ...prev, [header]: value }));
  };

  const handleFieldBlur = (header: string) => {
    setTouched((prev) => ({ ...prev, [header]: true }));
  };

  const handleSelectAttachment = (docType: AttachmentColumnKey, file: File | null) => {
    if (!file) return;

    const isAllowedType =
      file.type.startsWith('image/') || file.type === 'application/pdf';
    if (!isAllowedType) {
      setAttachmentErrors((prev) => ({
        ...prev,
        [docType]: 'Please select an image (JPG, PNG, WEBP) or PDF file.',
      }));
      return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setAttachmentErrors((prev) => ({
        ...prev,
        [docType]: `File is too large (${formatBytes(file.size)}). Maximum allowed size is 10 MB.`,
      }));
      return;
    }

    setAttachmentErrors((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });

    // Replace previous local preview URL if any
    const oldUrl = localPreviews[docType];
    if (oldUrl) URL.revokeObjectURL(oldUrl);

    const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : '';
    setLocalPreviews((prev) => ({ ...prev, [docType]: previewUrl }));
    setPendingAttachments((prev) => ({
      ...prev,
      [docType]: { file, removed: false },
    }));
  };

  const handleRemoveAttachment = (docType: AttachmentColumnKey) => {
    const oldUrl = localPreviews[docType];
    if (oldUrl) URL.revokeObjectURL(oldUrl);

    setLocalPreviews((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });
    setAttachmentErrors((prev) => {
      const next = { ...prev };
      delete next[docType];
      return next;
    });

    const inputEl = fileInputRefs.current[docType];
    if (inputEl) inputEl.value = '';

    const colName = findMatchingHeaderName(headers, docType);
    const hadExisting = Boolean(
      mode === 'edit' &&
        editingRecord &&
        colName &&
        (editingRecord.values[colName] ?? '').trim()
    );

    setPendingAttachments((prev) => {
      const next = { ...prev };
      if (hadExisting) {
        next[docType] = { removed: true };
      } else {
        delete next[docType];
      }
      return next;
    });
  };

  const hasPendingAttachmentChanges = ATTACHMENT_COLUMNS.some((docType) => {
    const change = pendingAttachments[docType];
    return Boolean(change?.file || change?.removed);
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setHasSubmitted(true);
    if (!validation.isValid) {
      return;
    }

    const trimmedValues: Record<string, string> = {};
    headers.forEach((h) => {
      trimmedValues[h] = (formValues[h] ?? '').trim();
    });

    let summaryDetails: Array<{ label: string; value: string }> = [];
    if (mode === 'edit' && editingRecord) {
      summaryDetails = regularHeaders
        .filter((h) => (editingRecord.values[h] ?? '').trim() !== trimmedValues[h])
        .map((h) => ({
          label: getColumnDisplayLabel(h),
          value: `${(editingRecord.values[h] ?? '').trim() || '—'} → ${trimmedValues[h] || '—'}`,
        }));
    } else {
      summaryDetails = regularHeaders
        .filter((h) => trimmedValues[h] !== '')
        .map((h) => ({
          label: getColumnDisplayLabel(h),
          value: trimmedValues[h],
        }));
    }

    // Add attachment change summary lines for ConfirmDialog
    ATTACHMENT_COLUMNS.forEach((docType) => {
      const change = pendingAttachments[docType];
      if (change?.file) {
        summaryDetails.push({
          label: docType,
          value: `Upload "${change.file.name}" (${formatBytes(change.file.size)}) to Drive / People_Data`,
        });
      } else if (change?.removed) {
        summaryDetails.push({
          label: docType,
          value: 'Remove link from record',
        });
      }
    });

    onRequestSave(trimmedValues, summaryDetails, pendingAttachments);
  };

  const errorEntries = Object.entries(validation.errors);
  const warningEntries = Object.entries(validation.warnings);

  const hasTextChanges =
    mode === 'add' ||
    (editingRecord != null &&
      regularHeaders.some(
        (h) => (editingRecord.values[h] ?? '').trim() !== (formValues[h] ?? '').trim()
      ));

  const hasChanges = hasTextChanges || hasPendingAttachmentChanges;

  const attachedCount = ATTACHMENT_COLUMNS.filter((docType) => {
    const change = pendingAttachments[docType];
    if (change?.file) return true;
    if (change?.removed) return false;
    const colName = findMatchingHeaderName(headers, docType);
    return Boolean(
      mode === 'edit' &&
        editingRecord &&
        colName &&
        (editingRecord.values[colName] ?? '').trim()
    );
  }).length;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-form-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="record-form-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              {mode === 'add' ? 'Add Record' : `Edit Record · Row ${editingRecord?.rowIndex}`}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {regularHeaders.length} fields · {attachedCount}/3 documents attached
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Close form"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0" noValidate>
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            {hasSubmitted && errorEntries.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
                  <span>Please fix the highlighted validation errors before saving.</span>
                </div>
                <ul className="mt-2 space-y-1 pl-6 list-disc">
                  {errorEntries.map(([field, msg]) => (
                    <li key={field}>
                      <span className="font-medium">{getColumnDisplayLabel(field)}:</span> {msg}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {warningEntries.length > 0 && (
              <div
                role="status"
                className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                  <span>Potential Duplicate Notice</span>
                </div>
                <ul className="mt-1.5 space-y-1 pl-6 list-disc">
                  {warningEntries.map(([field, msg]) => (
                    <li key={field}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Regular Record Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {regularHeaders.map((header) => {
                const required = isBaseRequiredColumn(header);
                const multiline = isMultilineColumn(header);
                const fullWidth = isFullWidthColumn(header);
                const mono = isMonoColumn(header);
                const displayLabel = getColumnDisplayLabel(header);
                const fieldError =
                  touched[header] || hasSubmitted ? validation.errors[header] : undefined;
                const fieldWarning =
                  touched[header] || hasSubmitted ? validation.warnings[header] : undefined;
                const fieldId = `field-${header.replace(/\s+/g, '-').toLowerCase()}`;

                return (
                  <div
                    key={header}
                    className={fullWidth ? 'sm:col-span-2' : ''}
                  >
                    <div className="flex items-baseline justify-between gap-2 mb-1.5">
                      <label
                        htmlFor={fieldId}
                        className="text-xs font-semibold text-slate-800"
                      >
                        {displayLabel}
                        {required && (
                          <span className="text-red-600 ml-1" aria-hidden="true">
                            *
                          </span>
                        )}
                      </label>
                      <span className="text-[11px] text-slate-400">
                        {required ? 'Required' : 'Optional'}
                      </span>
                    </div>

                    {multiline ? (
                      <textarea
                        id={fieldId}
                        rows={2}
                        value={formValues[header] ?? ''}
                        onChange={(e) => handleFieldChange(header, e.target.value)}
                        onBlur={() => handleFieldBlur(header)}
                        placeholder={getFieldPlaceholder(header)}
                        aria-invalid={Boolean(fieldError)}
                        className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors ${
                          fieldError
                            ? 'border-red-400 bg-red-50/30 focus:border-red-600'
                            : 'border-slate-300 focus:border-emerald-700'
                        }`}
                      />
                    ) : (
                      <input
                        id={fieldId}
                        type={header.trim().toLowerCase() === 'phone no' ? 'tel' : 'text'}
                        value={formValues[header] ?? ''}
                        onChange={(e) => handleFieldChange(header, e.target.value)}
                        onBlur={() => handleFieldBlur(header)}
                        placeholder={getFieldPlaceholder(header)}
                        aria-invalid={Boolean(fieldError)}
                        className={`w-full h-10 px-3.5 text-sm bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors ${
                          mono ? 'font-mono tabular-nums placeholder:font-sans' : ''
                        } ${
                          fieldError
                            ? 'border-red-400 bg-red-50/30 focus:border-red-600'
                            : fieldWarning
                            ? 'border-amber-400 focus:border-amber-600'
                            : 'border-slate-300 focus:border-emerald-700'
                        }`}
                      />
                    )}

                    {fieldError && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{fieldError}</span>
                      </p>
                    )}

                    {!fieldError && fieldWarning && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{fieldWarning}</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Identity Document Attachments: NRC Front, NRC Back, Passport */}
            <div className="pt-5 border-t border-slate-200 space-y-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                    Identity Document Attachments
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Attach NRC Front, NRC Back (2 photos), and Passport (1 photo). Files are saved in your Google Drive &ldquo;People_Data&rdquo; folder and linked in Google Sheets.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-400 shrink-0">
                  Max 10 MB
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {ATTACHMENT_COLUMNS.map((docType) => {
                  const meta = ATTACHMENT_SLOT_META[docType];
                  const pending = pendingAttachments[docType];
                  const colName = findMatchingHeaderName(headers, docType);
                  const existingSavedUrl =
                    mode === 'edit' && editingRecord && colName && !pending?.removed
                      ? (editingRecord.values[colName] ?? '').trim()
                      : '';
                  const localFile = pending?.file ?? null;
                  const localPreviewUrl = localPreviews[docType] || '';
                  const savedPreview = savedDrivePreviews[docType] || null;
                  const isLoadingSaved = Boolean(loadingSavedPreview[docType]);
                  const slotError = attachmentErrors[docType];

                  const hasAttachment = Boolean(localFile || existingSavedUrl);
                  const isLocalPdf = Boolean(localFile && localFile.type === 'application/pdf');
                  const isSavedPdf = Boolean(
                    !localFile && savedPreview?.mimeType === 'application/pdf'
                  );

                  return (
                    <div
                      key={docType}
                      className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                        slotError
                          ? 'border-red-300 bg-red-50/30'
                          : hasAttachment
                          ? 'border-emerald-200 bg-emerald-50/20'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-slate-900">
                            {docType}
                          </span>
                          <span className="text-[10px] font-medium text-slate-400">
                            {meta.badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {meta.subtitle}
                        </p>
                      </div>

                      {/* Hidden native file input */}
                      <input
                        ref={(el) => {
                          fileInputRefs.current[docType] = el;
                        }}
                        type="file"
                        accept="image/*,.pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          handleSelectAttachment(docType, file);
                        }}
                      />

                      {/* Preview / Drop Box */}
                      {hasAttachment ? (
                        <div className="space-y-2">
                          <div className="relative h-28 w-full rounded-lg border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                            {localFile ? (
                              isLocalPdf ? (
                                <div className="flex flex-col items-center gap-1 text-slate-600 px-2 text-center">
                                  <FileText className="h-7 w-7 text-emerald-700" />
                                  <span className="text-[11px] font-medium truncate max-w-full">
                                    PDF Ready
                                  </span>
                                </div>
                              ) : (
                                <img
                                  src={localPreviewUrl}
                                  alt={`${docType} preview`}
                                  className="h-full w-full object-cover"
                                />
                              )
                            ) : isLoadingSaved ? (
                              <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
                            ) : savedPreview ? (
                              isSavedPdf ? (
                                <div className="flex flex-col items-center gap-1 text-slate-600 px-2 text-center">
                                  <FileText className="h-7 w-7 text-emerald-700" />
                                  <span className="text-[11px] font-medium">PDF Saved</span>
                                </div>
                              ) : (
                                <img
                                  src={savedPreview.objectUrl}
                                  alt={`${docType} saved`}
                                  className="h-full w-full object-cover"
                                />
                              )
                            ) : (
                              <div className="flex flex-col items-center gap-1 text-slate-500 px-2 text-center">
                                <ImageIcon className="h-6 w-6 text-emerald-700" />
                                <span className="text-[11px]">Saved in Drive</span>
                              </div>
                            )}
                          </div>

                          <p
                            className="text-[11px] text-slate-600 truncate"
                            title={localFile?.name || savedPreview?.fileName || existingSavedUrl}
                          >
                            {localFile
                              ? `${localFile.name} (${formatBytes(localFile.size)})`
                              : savedPreview?.fileName || 'Attached in Drive'}
                          </p>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => fileInputRefs.current[docType]?.click()}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
                            >
                              <Upload className="h-3 w-3 shrink-0" />
                              <span>Replace</span>
                            </button>

                            {!localFile && existingSavedUrl && (
                              <a
                                href={existingSavedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open saved document in Google Drive"
                                className="p-1.5 text-slate-600 bg-white border border-slate-300 rounded-md hover:text-emerald-700 hover:border-emerald-300 transition-colors"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => handleRemoveAttachment(docType)}
                              title={`Remove ${docType}`}
                              className="p-1.5 text-slate-500 bg-white border border-slate-300 rounded-md hover:text-red-700 hover:border-red-300 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRefs.current[docType]?.click()}
                          className="h-28 w-full rounded-lg border border-dashed border-slate-300 bg-white hover:border-emerald-600 hover:bg-emerald-50/30 transition-colors flex flex-col items-center justify-center gap-1.5 px-2 text-center cursor-pointer"
                        >
                          <div className="h-8 w-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
                            <Upload className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <span className="text-xs font-medium text-slate-700">
                            Attach Photo
                          </span>
                          <span className="text-[10px] text-slate-400">
                            JPG, PNG, WEBP, PDF
                          </span>
                        </button>
                      )}

                      {slotError && (
                        <p className="text-[11px] text-red-600 leading-snug">{slotError}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Drawer Footer */}
          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-4 shrink-0">
            <span className="text-xs text-slate-500">
              {mode === 'edit' && !hasChanges ? 'No changes detected.' : ''}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={mode === 'edit' && !hasChanges}
                className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {mode === 'add' ? 'Add to Sheet' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
