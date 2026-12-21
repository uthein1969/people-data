import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, X } from 'lucide-react';
import { SheetRecord } from '../types';
import {
  getNextSrNo,
  isBaseRequiredColumn,
  validateRecord,
} from '../lib/validation';

interface RecordFormModalProps {
  isOpen: boolean;
  mode: 'add' | 'edit';
  headers: string[];
  records: SheetRecord[];
  editingRecord: SheetRecord | null;
  onClose: () => void;
  onRequestSave: (
    values: Record<string, string>,
    changedFields: Array<{ label: string; value: string }>
  ) => void;
}

function getFieldPlaceholder(header: string): string {
  const key = header.trim().toLowerCase();
  switch (key) {
    case 'sr no':
      return '1';
    case 'phone no':
      return '09791234567';
    case 'name':
      return 'e.g. Aung Aung';
    case 'nrc no':
      return '12/MaYaKa(N)123456';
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

function isMonoColumn(header: string): boolean {
  const key = header.trim().toLowerCase();
  return key === 'sr no' || key === 'phone no' || key === 'nrc no';
}

export const RecordFormModal: React.FC<RecordFormModalProps> = ({
  isOpen,
  mode,
  headers,
  records,
  editingRecord,
  onClose,
  onRequestSave,
}) => {
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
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
  }, [isOpen, mode, editingRecord, headers, records]);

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
      summaryDetails = headers
        .filter((h) => (editingRecord.values[h] ?? '').trim() !== trimmedValues[h])
        .map((h) => ({
          label: h,
          value: `${(editingRecord.values[h] ?? '').trim() || '—'} → ${trimmedValues[h] || '—'}`,
        }));
    } else {
      summaryDetails = headers
        .filter((h) => trimmedValues[h] !== '')
        .map((h) => ({
          label: h,
          value: trimmedValues[h],
        }));
    }

    onRequestSave(trimmedValues, summaryDetails);
  };

  const errorEntries = Object.entries(validation.errors);
  const warningEntries = Object.entries(validation.warnings);

  const hasChanges =
    mode === 'add' ||
    (editingRecord != null &&
      headers.some(
        (h) => (editingRecord.values[h] ?? '').trim() !== (formValues[h] ?? '').trim()
      ));

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-form-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="record-form-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              {mode === 'add' ? 'Add Record' : `Edit Record · Row ${editingRecord?.rowIndex}`}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {headers.length} columns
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
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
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
                      <span className="font-medium">{field}:</span> {msg}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {headers.map((header) => {
                const required = isBaseRequiredColumn(header);
                const multiline = isMultilineColumn(header);
                const mono = isMonoColumn(header);
                const fieldError =
                  touched[header] || hasSubmitted ? validation.errors[header] : undefined;
                const fieldWarning =
                  touched[header] || hasSubmitted ? validation.warnings[header] : undefined;
                const fieldId = `field-${header.replace(/\s+/g, '-').toLowerCase()}`;

                return (
                  <div
                    key={header}
                    className={multiline || header.trim().toLowerCase() === 'nrc no' ? 'sm:col-span-2' : ''}
                  >
                    <div className="flex items-baseline justify-between gap-2 mb-1.5">
                      <label
                        htmlFor={fieldId}
                        className="text-xs font-semibold text-slate-800"
                      >
                        {header}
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
