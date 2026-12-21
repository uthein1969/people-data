import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  FilePlus2,
  Link2,
  Loader2,
  Lock,
  Trash2,
} from 'lucide-react';
import {
  AUDIT_LOGS_SHEET_TITLE,
  DEFAULT_DATA_SHEET_TITLE,
  DEFAULT_SPREADSHEET_TITLE,
  RecentSpreadsheet,
  USER_ACCOUNTS_SHEET_TITLE,
} from '../types';
import { extractSpreadsheetId } from '../lib/sheetsApi';

interface SpreadsheetConnectViewProps {
  canCreateSpreadsheet: boolean;
  recentSheets: RecentSpreadsheet[];
  onCreateSpreadsheet: (title: string) => Promise<void>;
  onConnectSpreadsheet: (spreadsheetId: string) => Promise<void>;
  onRemoveRecent: (spreadsheetId: string) => void;
  error: string | null;
  onClearError: () => void;
}

export const SpreadsheetConnectView: React.FC<SpreadsheetConnectViewProps> = ({
  canCreateSpreadsheet,
  recentSheets,
  onCreateSpreadsheet,
  onConnectSpreadsheet,
  onRemoveRecent,
  error,
  onClearError,
}) => {
  const [newTitle, setNewTitle] = useState(DEFAULT_SPREADSHEET_TITLE);
  const [urlInput, setUrlInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateSpreadsheet) return;
    setLocalError(null);
    onClearError();
    setIsCreating(true);
    try {
      const titleToUse = newTitle.trim() || DEFAULT_SPREADSHEET_TITLE;
      await onCreateSpreadsheet(titleToUse);
    } finally {
      setIsCreating(false);
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();
    const id = extractSpreadsheetId(urlInput);
    if (!id) {
      setLocalError('Please enter a valid Google Sheets URL or Spreadsheet ID.');
      return;
    }
    setIsConnecting(true);
    try {
      await onConnectSpreadsheet(id);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleOpenRecent = async (spreadsheetId: string) => {
    setLocalError(null);
    onClearError();
    setIsConnecting(true);
    try {
      await onConnectSpreadsheet(spreadsheetId);
    } finally {
      setIsConnecting(false);
    }
  };

  const displayError = localError || error;

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <div className="max-w-2xl">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
          Connect {DEFAULT_SPREADSHEET_TITLE} Spreadsheet
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {canCreateSpreadsheet
            ? `Create a new ${DEFAULT_SPREADSHEET_TITLE} spreadsheet with ${DEFAULT_DATA_SHEET_TITLE}, ${USER_ACCOUNTS_SHEET_TITLE}, and ${AUDIT_LOGS_SHEET_TITLE} sheets, or connect your existing ${DEFAULT_SPREADSHEET_TITLE} Google Sheet by URL or ID.`
            : `Paste your ${DEFAULT_SPREADSHEET_TITLE} Google Sheets URL or open a recent spreadsheet below.`}
        </p>
      </div>

      {displayError && (
        <div
          role="alert"
          className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{displayError}</span>
        </div>
      )}

      <div
        className={`mt-8 grid grid-cols-1 ${
          canCreateSpreadsheet ? 'lg:grid-cols-2' : ''
        } gap-6 items-stretch`}
      >
        {/* Create New People_Data Spreadsheet */}
        {canCreateSpreadsheet && (
          <form
            onSubmit={handleCreateSubmit}
            className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center gap-2.5">
                <FilePlus2 className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Create New {DEFAULT_SPREADSHEET_TITLE} Spreadsheet
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Automatically sets up 3 sheets: <span className="font-mono text-slate-800">{DEFAULT_DATA_SHEET_TITLE}</span> (8 base columns), <span className="font-mono text-slate-800">{USER_ACCOUNTS_SHEET_TITLE}</span> (login accounts &amp; roles), and <span className="font-mono text-slate-800">{AUDIT_LOGS_SHEET_TITLE}</span> (action history).
              </p>

              <div className="mt-5">
                <label
                  htmlFor="new-sheet-title"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Spreadsheet Title
                </label>
                <input
                  id="new-sheet-title"
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={DEFAULT_SPREADSHEET_TITLE}
                  className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6">
              <button
                type="submit"
                disabled={isCreating || isConnecting}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {isCreating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{isCreating ? 'Creating...' : `Create ${newTitle.trim() || DEFAULT_SPREADSHEET_TITLE}`}</span>
              </button>
            </div>
          </form>
        )}

        {/* Connect Existing People_Data Spreadsheet */}
        <form
          onSubmit={handleConnectSubmit}
          className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center gap-2.5">
              <Link2 className="h-5 w-5 text-slate-700 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Open Existing {DEFAULT_SPREADSHEET_TITLE} Spreadsheet
              </h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Paste the URL or ID of your existing <span className="font-mono text-slate-800">{DEFAULT_SPREADSHEET_TITLE}</span> Google Sheet. If <span className="font-mono text-slate-800">{USER_ACCOUNTS_SHEET_TITLE}</span> or <span className="font-mono text-slate-800">{AUDIT_LOGS_SHEET_TITLE}</span> sheets are missing, you can add them in one click.
            </p>

            {!canCreateSpreadsheet && (
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Signed in with View &amp; Search User access (read-only).</span>
              </div>
            )}

            <div className="mt-5">
              <label
                htmlFor="existing-sheet-url"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Google Sheets URL / Spreadsheet ID
              </label>
              <input
                id="existing-sheet-url"
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/... or Spreadsheet ID"
                className="w-full h-10 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-6">
            <button
              type="submit"
              disabled={isConnecting || isCreating || !urlInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {isConnecting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isConnecting ? 'Connecting...' : 'Connect Sheet'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Recent Spreadsheets */}
      <section className="mt-10">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-3">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Recent Spreadsheets</span>
        </div>

        {recentSheets.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-8 text-center text-sm text-slate-500">
            No spreadsheets opened in this browser yet.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
            {recentSheets.map((item) => (
              <div
                key={item.spreadsheetId}
                className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handleOpenRecent(item.spreadsheetId)}
                  disabled={isConnecting || isCreating}
                  className="flex-1 min-w-0 text-left group"
                >
                  <div className="text-sm font-semibold text-slate-900 group-hover:text-emerald-700 truncate transition-colors">
                    {item.title}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 font-mono truncate">
                    <span className="truncate">{item.spreadsheetId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans shrink-0">
                      {new Date(item.lastOpenedAt).toLocaleDateString()}
                    </span>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenRecent(item.spreadsheetId)}
                    disabled={isConnecting || isCreating}
                    className="px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap"
                  >
                    Connect Sheet
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRecent(item.spreadsheetId)}
                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                    title="Remove from recent list"
                    aria-label="Remove from recent list"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
