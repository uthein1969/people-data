import { AuditCategory, AuditLogEntry, AuditStatus, UserRole } from '../types';

function generateLogId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `log_${crypto.randomUUID()}`;
  }
  return `log_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export interface CreateAuditEntryInput {
  actorUsername: string;
  actorName: string;
  actorRole: UserRole | 'system';
  category: AuditCategory;
  action: string;
  target: string;
  details: string;
  status?: AuditStatus;
  syncedToSheet?: boolean;
}

export function createAuditEntry(input: CreateAuditEntryInput): AuditLogEntry {
  return {
    id: generateLogId(),
    timestamp: new Date().toISOString(),
    actorUsername: input.actorUsername,
    actorName: input.actorName,
    actorRole: input.actorRole,
    category: input.category,
    action: input.action,
    target: input.target,
    details: input.details,
    status: input.status ?? 'SUCCESS',
    syncedToSheet: input.syncedToSheet ?? false,
  };
}

function escapeCsvCell(value: string): string {
  let safe = (value ?? '').toString();
  if (/^[=+\-@\t\r]/.test(safe)) {
    safe = `'${safe}`;
  }
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportAuditLogsCsv(
  logs: AuditLogEntry[],
  spreadsheetTitle: string = 'People_Data'
): void {
  const headers = [
    'Log ID',
    'Timestamp',
    'Actor Username',
    'Actor Name',
    'Role',
    'Category',
    'Action',
    'Target',
    'Details',
    'Status',
  ];

  const lines = logs.map((entry) =>
    [
      entry.id,
      entry.timestamp,
      entry.actorUsername,
      entry.actorName,
      entry.actorRole,
      entry.category,
      entry.action,
      entry.target,
      entry.details,
      entry.status,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.join(','), ...lines].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const safeTitle = spreadsheetTitle
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeTitle || 'People_Data'}_Audit_Logs_${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
