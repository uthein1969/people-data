import React, { useEffect, useState } from 'react';
import { AlertCircle, Columns3, X } from 'lucide-react';
import { validateNewColumnName } from '../lib/validation';

interface AddColumnModalProps {
  isOpen: boolean;
  existingHeaders: string[];
  onClose: () => void;
  onRequestAddColumn: (columnName: string) => void;
}

const SUGGESTED_COLUMNS = [
  'Email',
  'Township',
  'Department',
  'Join Date',
  'Status',
  'Remark3',
];

export const AddColumnModal: React.FC<AddColumnModalProps> = ({
  isOpen,
  existingHeaders,
  onClose,
  onRequestAddColumn,
}) => {
  const [columnName, setColumnName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setColumnName('');
    setError(null);

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const availableSuggestions = SUGGESTED_COLUMNS.filter(
    (sug) =>
      !existingHeaders.some((h) => h.trim().toLowerCase() === sug.toLowerCase())
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateNewColumnName(columnName, existingHeaders);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    onRequestAddColumn(columnName.trim());
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-column-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Columns3 className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
            <h2
              id="add-column-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Add New Column
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="px-6 py-5">
            <p className="text-xs leading-relaxed text-slate-600">
              Adds a new column header to Row 1 of the active Google Sheet tab so you can immediately record values in it.
            </p>

            <div className="mt-4">
              <label
                htmlFor="new-column-input"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Column Name
                <span className="text-red-600 ml-1" aria-hidden="true">*</span>
              </label>
              <input
                id="new-column-input"
                type="text"
                autoFocus
                value={columnName}
                onChange={(e) => {
                  setColumnName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Email, Township, Join Date, Remark3"
                className={`w-full h-10 px-3.5 text-sm bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none ${
                  error
                    ? 'border-red-400 bg-red-50/30 focus:border-red-600'
                    : 'border-slate-300 focus:border-emerald-700'
                }`}
              />
              {error && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </p>
              )}
            </div>

            {availableSuggestions.length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-medium text-slate-500 mb-2">
                  Quick presets
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {availableSuggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => {
                        setColumnName(sug);
                        setError(null);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      + {sug}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              Add Column
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
