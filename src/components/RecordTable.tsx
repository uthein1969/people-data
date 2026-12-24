import React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Image as ImageIcon,
  Pencil,
  Plus,
  SearchX,
  TableProperties,
  Trash2,
} from 'lucide-react';
import {
  AttachmentColumnKey,
  getColumnDisplayLabel,
  isNrcOrPassportColumn,
  RolePermissions,
  SheetRecord,
  SortState,
  ValidationResult,
} from '../types';
import { isHttpUrl, matchAttachmentColumnKey } from '../lib/driveFilesApi';

interface RecordTableProps {
  headers: string[];
  visibleHeaders: string[];
  records: SheetRecord[];
  totalFilteredCount: number;
  totalSheetCount: number;
  page: number;
  pageSize: number;
  sort: SortState | null;
  selectedRows: Set<number>;
  validationMap: Map<number, ValidationResult>;
  permissions: RolePermissions;
  isLoading: boolean;
  hasActiveSearch: boolean;
  onToggleSort: (column: string) => void;
  onToggleSelectRow: (rowIndex: number) => void;
  onToggleSelectAllPage: (rowIndices: number[]) => void;
  onEditRecord: (record: SheetRecord) => void;
  onDeleteRecord: (record: SheetRecord) => void;
  onViewDocument: (record: SheetRecord, docType: AttachmentColumnKey) => void;
  onAddFirstRecord: () => void;
  onInitializeHeaders: () => void;
  onClearSearch: () => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

function isMonoColumn(header: string): boolean {
  const key = header.trim().toLowerCase();
  return key === 'sr no' || key === 'phone no' || isNrcOrPassportColumn(header);
}

function isNumericRightAligned(header: string): boolean {
  return header.trim().toLowerCase() === 'sr no';
}

export const RecordTable: React.FC<RecordTableProps> = ({
  headers,
  visibleHeaders,
  records,
  totalFilteredCount,
  totalSheetCount,
  page,
  pageSize,
  sort,
  selectedRows,
  validationMap,
  permissions,
  isLoading,
  hasActiveSearch,
  onToggleSort,
  onToggleSelectRow,
  onToggleSelectAllPage,
  onEditRecord,
  onDeleteRecord,
  onViewDocument,
  onAddFirstRecord,
  onInitializeHeaders,
  onClearSearch,
  onPageChange,
  onPageSizeChange,
}) => {
  const canModifyRows = permissions.canEditRecord || permissions.canDeleteRecord;

  // Loading Skeleton (geometry matches 44px table rows)
  if (isLoading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="h-11 bg-slate-50 border-b border-slate-200 px-4 flex items-center gap-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-3.5 bg-slate-200 rounded animate-pulse"
              style={{ width: idx === 0 ? '48px' : '112px' }}
            />
          ))}
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: 7 }).map((_, rowIdx) => (
            <div key={rowIdx} className="h-11 px-4 flex items-center gap-6">
              {Array.from({ length: 6 }).map((__, colIdx) => (
                <div
                  key={colIdx}
                  className="h-3.5 bg-slate-100 rounded animate-pulse"
                  style={{ width: colIdx === 0 ? '48px' : '112px' }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Empty Sheet Tab (Row 1 has no headers yet)
  if (headers.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-emerald-700">
          <TableProperties className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="mt-4 font-display text-base font-semibold text-slate-900">
          No header row found
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          {permissions.canAddColumn
            ? 'This sheet tab is empty. Initialize the base columns (including NRC Front, NRC Back, and Passport) into Row 1 to start managing data.'
            : 'This sheet tab is empty. An Edit User or Admin User must initialize the header row first.'}
        </p>
        {permissions.canAddColumn && (
          <div className="mt-6">
            <button
              type="button"
              onClick={onInitializeHeaders}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Initialize Base Columns</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // Empty Records State (Headers exist, 0 data rows)
  if (totalSheetCount === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-emerald-700">
          <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="mt-4 font-display text-base font-semibold text-slate-900">
          No records yet
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          {permissions.canCreateRecord
            ? 'This sheet has headers ready, but no rows yet. Add your first record to begin.'
            : 'This sheet currently has no records to display.'}
        </p>
        {permissions.canCreateRecord && (
          <div className="mt-6">
            <button
              type="button"
              onClick={onAddFirstRecord}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add First Record</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // No Search / Filter Matches
  if (records.length === 0 && hasActiveSearch) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="mt-4 font-display text-base font-semibold text-slate-900">
          No matching records
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
          Try a different keyword or clear the active search filter.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={onClearSearch}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            Clear Search
          </button>
        </div>
      </div>
    );
  }

  const pageRowIndices = records.map((r) => r.rowIndex);
  const allPageSelected =
    pageRowIndices.length > 0 && pageRowIndices.every((idx) => selectedRows.has(idx));
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
  const startItem = totalFilteredCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalFilteredCount);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              {permissions.canDeleteRecord && (
                <th className="w-11 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={() => onToggleSelectAllPage(pageRowIndices)}
                    aria-label="Select all rows on page"
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700 accent-emerald-700 cursor-pointer"
                  />
                </th>
              )}

              {visibleHeaders.map((header) => {
                const isSorted = sort?.column === header;
                const rightAlign = isNumericRightAligned(header);
                return (
                  <th
                    key={header}
                    className={`px-3.5 py-3 text-xs font-semibold text-slate-600 whitespace-nowrap select-none ${
                      rightAlign ? 'text-right' : 'text-left'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleSort(header)}
                      className={`inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors whitespace-nowrap ${
                        rightAlign ? 'flex-row-reverse' : ''
                      }`}
                    >
                      <span>{getColumnDisplayLabel(header)}</span>
                      {isSorted ? (
                        sort.direction === 'asc' ? (
                          <ArrowUp className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3 text-slate-400 shrink-0" />
                      )}
                    </button>
                  </th>
                );
              })}

              {canModifyRows && (
                <th className="sticky right-0 bg-slate-50 px-4 py-3 text-right text-xs font-semibold text-slate-600 whitespace-nowrap border-l border-slate-200">
                  Actions
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {records.map((record) => {
              const isSelected = selectedRows.has(record.rowIndex);
              const rowAudit = validationMap.get(record.rowIndex);
              const errorCount = rowAudit ? Object.keys(rowAudit.errors).length : 0;
              const warningCount = rowAudit ? Object.keys(rowAudit.warnings).length : 0;
              const issueSummary = rowAudit
                ? [
                    ...Object.values(rowAudit.errors),
                    ...Object.values(rowAudit.warnings),
                  ].join(' | ')
                : '';

              return (
                <tr
                  key={record.rowIndex}
                  className={`transition-colors ${
                    isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50/80'
                  }`}
                >
                  {permissions.canDeleteRecord && (
                    <td className="px-3 py-2.5 text-center align-middle">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectRow(record.rowIndex)}
                        aria-label={`Select row ${record.rowIndex}`}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-700 accent-emerald-700 cursor-pointer"
                      />
                    </td>
                  )}

                  {visibleHeaders.map((header) => {
                    const cellVal = record.values[header] ?? '';
                    const mono = isMonoColumn(header);
                    const rightAlign = isNumericRightAligned(header);
                    const fieldError = rowAudit?.errors[header];
                    const fieldWarning = rowAudit?.warnings[header];
                    const attachmentDocType = matchAttachmentColumnKey(header);

                    if (attachmentDocType) {
                      const trimmedUrl = cellVal.trim();
                      return (
                        <td
                          key={header}
                          className="px-3.5 py-2.5 align-middle whitespace-nowrap text-left"
                        >
                          {trimmedUrl && isHttpUrl(trimmedUrl) ? (
                            <button
                              type="button"
                              onClick={() => onViewDocument(record, attachmentDocType)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap"
                              title={`View ${attachmentDocType}`}
                            >
                              <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>View</span>
                            </button>
                          ) : trimmedUrl ? (
                            <span className="text-xs text-slate-600 truncate max-w-[160px] inline-block">
                              {trimmedUrl}
                            </span>
                          ) : (
                            <span className="text-slate-300 select-none">—</span>
                          )}
                        </td>
                      );
                    }

                    return (
                      <td
                        key={header}
                        className={`px-3.5 py-2.5 align-middle max-w-[260px] ${
                          rightAlign ? 'text-right' : 'text-left'
                        } ${mono ? 'font-mono text-xs tabular-nums' : 'text-sm'} ${
                          fieldError
                            ? 'text-red-700 bg-red-50/40'
                            : fieldWarning
                            ? 'text-amber-800 bg-amber-50/40'
                            : 'text-slate-800'
                        }`}
                        title={fieldError || fieldWarning || cellVal}
                      >
                        <div
                          className={`truncate ${
                            rightAlign
                              ? 'flex justify-end items-center gap-1'
                              : 'flex items-center gap-1.5'
                          }`}
                        >
                          {cellVal ? (
                            <span className="truncate">{cellVal}</span>
                          ) : (
                            <span className="text-slate-300 select-none">—</span>
                          )}
                          {(fieldError || fieldWarning) && (
                            <AlertTriangle
                              className={`h-3.5 w-3.5 shrink-0 ${
                                fieldError ? 'text-red-600' : 'text-amber-600'
                              }`}
                              aria-label={fieldError || fieldWarning}
                            />
                          )}
                        </div>
                      </td>
                    );
                  })}

                  {canModifyRows && (
                    <td
                      className={`sticky right-0 px-3.5 py-2 text-right whitespace-nowrap border-l border-slate-100 ${
                        isSelected ? 'bg-emerald-50/70' : 'bg-white'
                      }`}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        {(errorCount > 0 || warningCount > 0) && (
                          <span
                            title={issueSummary}
                            className={`inline-flex items-center gap-1 text-xs font-medium mr-1.5 ${
                              errorCount > 0 ? 'text-red-600' : 'text-amber-700'
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="font-mono tabular-nums">
                              {errorCount + warningCount}
                            </span>
                          </span>
                        )}

                        {permissions.canEditRecord && (
                          <button
                            type="button"
                            onClick={() => onEditRecord(record)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-emerald-800 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap"
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="hidden sm:inline">Edit</span>
                          </button>
                        )}

                        {permissions.canDeleteRecord && (
                          <button
                            type="button"
                            onClick={() => onDeleteRecord(record)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="hidden sm:inline">Delete</span>
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <span>
            Showing {startItem}–{endItem} / {totalFilteredCount}
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <label className="inline-flex items-center gap-2 font-sans">
            <span>Per page</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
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
            onClick={() => onPageChange(page - 1)}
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
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors disabled:opacity-45 whitespace-nowrap"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
