export const DEFAULT_SPREADSHEET_TITLE = 'People_Data';
export const DEFAULT_DATA_SHEET_TITLE = 'Records';
export const USER_ACCOUNTS_SHEET_TITLE = 'User_Accounts';
export const AUDIT_LOGS_SHEET_TITLE = 'Audit_Logs';

export const ATTACHMENT_COLUMNS = [
  'NRC Front',
  'NRC Back',
  'Passport',
] as const;

export type AttachmentColumnKey = (typeof ATTACHMENT_COLUMNS)[number];

export interface PendingAttachmentChange {
  /** New file selected for upload to Google Drive */
  file?: File;
  /** True if the user explicitly removed an existing saved attachment */
  removed?: boolean;
}

export type PendingAttachmentsMap = Partial<
  Record<AttachmentColumnKey, PendingAttachmentChange>
>;

export const DEFAULT_BASE_COLUMNS: readonly string[] = [
  'Sr No',
  'Phone No',
  'Name',
  'NRC No / Passport',
  'Father Name',
  'Address',
  'Remark1',
  'Remark2',
  'NRC Front',
  'NRC Back',
  'Passport',
] as const;

export function isNrcOrPassportColumn(header: string): boolean {
  const key = header.trim().toLowerCase();
  return key === 'nrc no' || key === 'nrc no / passport' || key === 'nrc/passport';
}

export function getColumnDisplayLabel(header: string): string {
  if (isNrcOrPassportColumn(header)) {
    return 'NRC No / Passport';
  }
  return header;
}

export const USER_ACCOUNTS_HEADERS: readonly string[] = [
  'User ID',
  'Username',
  'Full Name',
  'Email',
  'Role',
  'Status',
  'Password Hash',
  'Password Salt',
  'Created At',
  'Created By',
  'Last Login At',
  'Primary Owner',
] as const;

export const AUDIT_LOGS_HEADERS: readonly string[] = [
  'Log ID',
  'Timestamp',
  'Actor Username',
  'Actor Name',
  'Actor Role',
  'Category',
  'Action',
  'Target',
  'Details',
  'Status',
] as const;

export type UserRole = 'viewer' | 'editor' | 'admin';

export type UserStatus = 'active' | 'disabled';

export interface AppUser {
  id: string;
  /** Exact 1-based row number in the User_Accounts sheet tab */
  rowIndex?: number;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  createdBy: string;
  lastLoginAt?: string;
  isPrimaryOwner?: boolean;
}

export interface RolePermissions {
  canViewRecords: boolean;
  canSearchRecords: boolean;
  canExportCsv: boolean;
  canCreateRecord: boolean;
  canEditRecord: boolean;
  canDeleteRecord: boolean;
  canAddColumn: boolean;
  canCreateSpreadsheet: boolean;
  canManageUsers: boolean;
  canViewAllAuditLogs: boolean;
  canSyncAuditToSheet: boolean;
}

export type AuditCategory =
  | 'AUTH'
  | 'SPREADSHEET'
  | 'RECORD'
  | 'COLUMN'
  | 'EXPORT'
  | 'USER';

export type AuditStatus = 'SUCCESS' | 'FAILED' | 'DENIED';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorUsername: string;
  actorName: string;
  actorRole: UserRole | 'system';
  category: AuditCategory;
  action: string;
  target: string;
  details: string;
  status: AuditStatus;
  /** True once persisted to the Audit_Logs sheet tab in People_Data */
  syncedToSheet?: boolean;
}

export type WorkspaceSection = 'records' | 'users' | 'audit';

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetInfo {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabInfo[];
}

export interface SheetRecord {
  /** Exact 1-based row number in Google Sheets (row 1 is headers, data starts at row 2) */
  rowIndex: number;
  /** Map of column header name -> cell string value */
  values: Record<string, string>;
}

export interface RecentSpreadsheet {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  lastOpenedAt: string;
}

export interface ValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
  warnings: Record<string, string>;
}

export interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  description: string;
  details?: Array<{ label: string; value: string }>;
  confirmLabel: string;
  cancelLabel: string;
  variant: 'primary' | 'danger';
  onConfirm: () => Promise<void>;
}

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  column: string;
  direction: SortDirection;
}
