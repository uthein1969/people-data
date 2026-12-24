import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudUpload,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AUDIT_LOGS_SHEET_TITLE,
  AuditCategory,
  AuditLogEntry,
  AuditStatus,
  USER_ACCOUNTS_SHEET_TITLE,
} from '../types';
import { ROLE_LABELS } from '../lib/users';

interface AuditLogViewProps {
  spreadsheetTitle: string | null;
  hasSystemSheets: boolean;
  logs: AuditLogEntry[];
  pendingCount: number;
  isAdmin: boolean;
  isLoading: boolean;
  onRefresh: () => void;
  onRequestInitSystemSheets: () => void;
  onExportCsv: (filteredLogs: AuditLogEntry[]) => void;
  onRequestSyncPendingLogs: () => void;
  onRequestClearLogs: () => void;
}

const CATEGORIES: Array<{ value: 'ALL' | AuditCategory; label: string }> = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'RECORD', label: 'Records' },
  { value: 'COLUMN', label: 'Columns' },
  { value: 'SPREADSHEET', label: 'Spreadsheet' },
  { value: 'USER', label: 'Users & Rights' },
  { value: 'AUTH', label: 'Authentication' },
  { value: 'EXPORT', label: 'Exports' },
];

export const AuditLogView: React.FC<AuditLogViewProps> = ({
  spreadsheetTitle,
  hasSystemSheets,
  logs,
  pendingCount,
  isAdmin,
  isLoading,
  onRefresh,
  onRequestInitSystemSheets,
  onExportCsv,
  onRequestSyncPendingLogs,
  onRequestClearLogs,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AuditCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AuditStatus>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (categoryFilter !== 'ALL' && entry.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && entry.status !== statusFilter) return false;
      if (!q) return true;
      return (
        entry.actorName.toLowerCase().includes(q) ||
        entry.actorUsername.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.target.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q)
      );
    });
  }, [logs, searchQuery, categoryFilter, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, statusFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const paginatedLogs = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, page, pageSize]);

  const startItem = filteredLogs.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, filteredLogs.length);

  if (!spreadsheetTitle) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-emerald-700">
          <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-display text-xl font-bold text-slate-900">
          Connect People_Data to View Audit Logs
        </h1>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          Action audit logs are stored directly in the <span className="font-mono text-slate-800">{AUDIT_LOGS_SHEET_TITLE}</span> sheet of your spreadsheet. Open or create <span className="font-mono text-slate-800">People_Data</span> first.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Action Audit Logs
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Stored in <span className="font-mono text-slate-800">{spreadsheetTitle} / {AUDIT_LOGS_SHEET_TITLE}</span> ·{' '}
            {isAdmin
              ? 'Complete history of all user logins, record edits, column changes, user updates, and exports.'
              : 'Timestamped history of your actions across this spreadsheet.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {hasSystemSheets && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 text-slate-500 shrink-0 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          )}

          {hasSystemSheets && pendingCount > 0 && (
            <button
              type="button"
              onClick={onRequestSyncPendingLogs}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
            >
              <CloudUpload className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>Save Pending ({pendingCount}) to {AUDIT_LOGS_SHEET_TITLE}</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onRequestClearLogs}
              disabled={logs.length === 0 || isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 hover:border-red-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Clear Logs</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onExportCsv(filteredLogs)}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Export Logs CSV</span>
          </button>
        </div>
      </div>

      {/* Missing System Sheets Notice */}
      {!hasSystemSheets && isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Initialize {USER_ACCOUNTS_SHEET_TITLE} &amp; {AUDIT_LOGS_SHEET_TITLE} Sheets
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 max-w-xl">
              Add the <span className="font-mono text-slate-800">{AUDIT_LOGS_SHEET_TITLE}</span> tab to <span className="font-mono text-slate-800">{spreadsheetTitle}</span> so every action is permanently stored in Google Sheets.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestInitSystemSheets}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Initialize Sheets</span>
          </button>
        </div>
      )}

      {/* Quiet metadata summary */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
        <span className="text-slate-700 font-medium">{logs.length} total events</span>
        <span aria-hidden="true">·</span>
        <span>{filteredLogs.length} shown</span>
        <span aria-hidden="true">·</span>
        <span>
          {logs.filter((l) => l.syncedToSheet).length} saved in {AUDIT_LOGS_SHEET_TITLE}
        </span>
        {pendingCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 font-medium">{pendingCount} pending sync</span>
          </>
        )}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by user, action, target, or details..."
            className="w-full h-10 pl-10 pr-9 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | AuditCategory)}
            aria-label="Filter by category"
            className="h-10 px-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg text-slate-700 focus:border-emerald-700 focus:outline-none"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | AuditStatus)}
            aria-label="Filter by status"
            className="h-10 px-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg text-slate-700 focus:border-emerald-700 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
            <option value="DENIED">Denied</option>
          </select>
        </div>
      </div>

      {/* Log Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3 whitespace-nowrap">Timestamp</th>
                <th className="px-4 py-3 whitespace-nowrap">User &amp; Role</th>
                <th className="px-4 py-3 whitespace-nowrap">Category</th>
                <th className="px-4 py-3 whitespace-nowrap">Action</th>
                <th className="px-4 py-3 whitespace-nowrap">Target</th>
                <th className="px-4 py-3">Details</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
                <th className="px-4 py-3 whitespace-nowrap">Sheet Sync</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                    No audit log entries found.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors align-top">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleString([], {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="text-xs font-semibold text-slate-900">
                        {entry.actorName}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        @{entry.actorUsername} ·{' '}
                        <span className="font-sans">
                          {entry.actorRole === 'system'
                            ? 'System'
                            : ROLE_LABELS[entry.actorRole]}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-600 whitespace-nowrap">
                      {entry.category}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td
                      className="px-4 py-3 text-xs text-slate-700 max-w-[200px] truncate"
                      title={entry.target}
                    >
                      {entry.target || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 min-w-[220px] max-w-[360px] break-words">
                      {entry.details || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {entry.status === 'SUCCESS' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Success</span>
                        </span>
                      ) : entry.status === 'DENIED' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Denied</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-red-600">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Failed</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {entry.syncedToSheet ? (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                          <span>Saved</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Pending</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span>
              Showing {startItem}–{endItem} / {filteredLogs.length}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <label className="inline-flex items-center gap-2 font-sans">
              <span>Per page</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="h-8 px-2 bg-white border border-slate-300 rounded-md text-xs font-mono text-slate-800 focus:border-emerald-700 focus:outline-none"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-45 whitespace-nowrap"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>

            <span className="px-2 font-mono tabular-nums text-slate-700">
              {page} / {totalPages}
            </span>

            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-45 whitespace-nowrap"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
