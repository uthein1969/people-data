import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Columns3,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderSync,
  KeyRound,
  Loader2,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  AppUser,
  ATTACHMENT_COLUMNS,
  AttachmentColumnKey,
  AUDIT_LOGS_SHEET_TITLE,
  AuditCategory,
  AuditLogEntry,
  AuditStatus,
  ConfirmDialogState,
  DEFAULT_BASE_COLUMNS,
  DEFAULT_DATA_SHEET_TITLE,
  getColumnDisplayLabel,
  isNrcOrPassportColumn,
  PendingAttachmentsMap,
  RecentSpreadsheet,
  SheetRecord,
  SheetTabInfo,
  SortState,
  SpreadsheetInfo,
  USER_ACCOUNTS_SHEET_TITLE,
  UserRole,
  UserStatus,
  WorkspaceSection,
} from '../types';
import {
  addColumn,
  appendAuditLogRows,
  appendRow,
  appendUserAccountRow,
  clearAuditLogsSheet,
  createSpreadsheet,
  deleteRows,
  deleteUserAccountRow,
  ensureSystemSheets,
  getSpreadsheetMetadata,
  initializeHeaders,
  isSystemSheetTab,
  readAuditLogsSheet,
  readSheetData,
  readUserAccountsSheet,
  SheetsApiError,
  updateRow,
  updateUserAccountRow,
} from '../lib/sheetsApi';
import { auditAllRecords } from '../lib/validation';
import { downloadCsvFile } from '../lib/csv';
import {
  buildNewAppUser,
  buildUpdatedAppUser,
  getRolePermissions,
  matchUserInSheet,
  ROLE_LABELS,
} from '../lib/users';
import { createAuditEntry, exportAuditLogsCsv } from '../lib/auditLog';
import {
  buildDirectAppShareLink,
  getDriveRoleForAppRole,
  sendShareInviteEmail,
  ShareApiError,
  shareSpreadsheetWithEmail,
} from '../lib/shareApi';
import {
  DriveFileError,
  ensureAttachmentsFolder,
  extractDriveFileId,
  findPeopleDataSpreadsheetId,
  isHttpUrl,
  matchAttachmentColumnKey,
  shareAttachmentsFolderIfExists,
  syncAllAttachmentsPermissions,
  uploadRecordAttachment,
} from '../lib/driveFilesApi';
import { GoogleSignInButton } from './GoogleSignInButton';
import { SpreadsheetConnectView } from './SpreadsheetConnectView';
import { RecordTable } from './RecordTable';
import { RecordFormModal } from './RecordFormModal';
import { AddColumnModal } from './AddColumnModal';
import { ConfirmDialog } from './ConfirmDialog';
import { UserManagementView } from './UserManagementView';
import { AuditLogView } from './AuditLogView';
import { UserLoginModal } from './UserLoginModal';
import { DocumentPreviewModal, PreviewDocumentItem } from './DocumentPreviewModal';

const RECENT_SHEETS_STORAGE_KEY = 'sheetledger_recent_sheets_v1';

function loadRecentSheets(): RecentSpreadsheet[] {
  try {
    const raw = localStorage.getItem(RECENT_SHEETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentSheets(list: RecentSpreadsheet[]): void {
  try {
    localStorage.setItem(RECENT_SHEETS_STORAGE_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // Ignore storage quota errors
  }
}

interface WorkspaceViewProps {
  activeUser: AppUser;
  appUsers: AppUser[];
  defaultSpreadsheetId: string | null;
  onSetDefaultSpreadsheetId: (spreadsheetId: string | null) => void;
  onSetAppUsers: (users: AppUser[]) => void;
  onSetActiveUser: (user: AppUser) => void;
  onLogoutAppUser: (notice?: string, options?: { skipLog?: boolean }) => void;
  pendingAuthLogs: AuditLogEntry[];
  onConsumePendingAuthLogs: () => void;
  googleUser: User | null;
  googleToken: string | null;
  isConnectingGoogle: boolean;
  googleAuthNotice: string | null;
  onConnectGoogle: () => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onGoogleSessionExpired: () => void;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  activeUser,
  appUsers,
  defaultSpreadsheetId,
  onSetDefaultSpreadsheetId,
  onSetAppUsers,
  onSetActiveUser,
  onLogoutAppUser,
  pendingAuthLogs,
  onConsumePendingAuthLogs,
  googleUser,
  googleToken,
  isConnectingGoogle,
  googleAuthNotice,
  onConnectGoogle,
  onDisconnectGoogle,
  onGoogleSessionExpired,
}) => {
  // Switch User modal & Audit Logs (from People_Data -> Audit_Logs + local pending)
  const [switchUserOpen, setSwitchUserOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isLoadingSystemData, setIsLoadingSystemData] = useState(false);
  const [section, setSection] = useState<WorkspaceSection>('records');

  // Spreadsheet & Sheet state
  const [recentSheets, setRecentSheets] = useState<RecentSpreadsheet[]>(() => loadRecentSheets());
  const [spreadsheet, setSpreadsheet] = useState<SpreadsheetInfo | null>(null);
  const [activeSheet, setActiveSheet] = useState<SheetTabInfo | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [records, setRecords] = useState<SheetRecord[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isAutoOpeningSheet, setIsAutoOpeningSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  // Search, Filter, Sort, Pagination, Selection
  const [searchQuery, setSearchQuery] = useState('');
  const [searchColumn, setSearchColumn] = useState<string>('ALL');
  const [issueFilter, setIssueFilter] = useState<'all' | 'issues'>('all');
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());

  // Modals, Menus & Toast
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [csvMenuOpen, setCsvMenuOpen] = useState(false);
  const [recordModal, setRecordModal] = useState<{
    isOpen: boolean;
    mode: 'add' | 'edit';
    record: SheetRecord | null;
  }>({ isOpen: false, mode: 'add', record: null });
  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [docPreview, setDocPreview] = useState<{
    isOpen: boolean;
    recordLabel: string;
    documents: PreviewDocumentItem[];
    initialDocType: AttachmentColumnKey;
  }>({
    isOpen: false,
    recordLabel: '',
    documents: [],
    initialDocType: 'NRC Front',
  });
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const csvMenuRef = useRef<HTMLDivElement>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);
  const auditLogsRef = useRef<AuditLogEntry[]>([]);
  const flushingAuditIdsRef = useRef<Set<string>>(new Set());
  const skipAutoOpenRef = useRef(false);
  const autoOpenAttemptedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    auditLogsRef.current = auditLogs;
  }, [auditLogs]);

  const usersSheetTab = useMemo(
    () =>
      spreadsheet?.sheets.find(
        (s) => s.title.toLowerCase() === USER_ACCOUNTS_SHEET_TITLE.toLowerCase()
      ) ?? null,
    [spreadsheet]
  );

  const auditSheetTab = useMemo(
    () =>
      spreadsheet?.sheets.find(
        (s) => s.title.toLowerCase() === AUDIT_LOGS_SHEET_TITLE.toLowerCase()
      ) ?? null,
    [spreadsheet]
  );

  const hasSystemSheets = Boolean(usersSheetTab && auditSheetTab);

  const dataSheetTabs = useMemo(() => {
    if (!spreadsheet) return [];
    const regular = spreadsheet.sheets.filter((s) => !isSystemSheetTab(s.title));
    return regular.length > 0 ? regular : spreadsheet.sheets;
  }, [spreadsheet]);

  const permissions = useMemo(
    () => getRolePermissions(activeUser.role),
    [activeUser.role]
  );

  // Absorb pre-workspace login/logout events emitted by App.tsx
  useEffect(() => {
    if (pendingAuthLogs.length === 0) return;
    setAuditLogs((prev) => {
      const existingIds = new Set(prev.map((entry) => entry.id));
      const fresh = pendingAuthLogs.filter((entry) => !existingIds.has(entry.id));
      if (fresh.length === 0) return prev;
      const merged = [...fresh, ...prev].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      auditLogsRef.current = merged;
      return merged;
    });
    onConsumePendingAuthLogs();
  }, [pendingAuthLogs, onConsumePendingAuthLogs]);

  // Clear open spreadsheet state if Google Sheets is disconnected or token expires
  useEffect(() => {
    if (!googleToken) {
      setSpreadsheet(null);
      setActiveSheet(null);
      setHeaders([]);
      setRecords([]);
      setSheetError(null);
    }
  }, [googleToken]);

  // Redirect away from restricted tabs if role changes
  useEffect(() => {
    if (section === 'users' && !permissions.canManageUsers) {
      setSection('records');
    } else if (section === 'audit' && activeUser.role === 'viewer') {
      setSection('records');
    }
  }, [section, permissions.canManageUsers, activeUser.role]);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Close dropdown popovers on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (csvMenuRef.current && !csvMenuRef.current.contains(e.target as Node)) {
        setCsvMenuOpen(false);
      }
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setColumnMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard shortcut "/" to focus search input in Records view
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        section === 'records' &&
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT' &&
        !recordModal.isOpen &&
        !addColumnOpen &&
        !confirmDialog?.isOpen &&
        !switchUserOpen
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    section,
    recordModal.isOpen,
    addColumnOpen,
    confirmDialog?.isOpen,
    switchUserOpen,
  ]);

  const buildEntry = useCallback(
    (
      category: AuditCategory,
      action: string,
      target: string,
      details: string,
      status: AuditStatus = 'SUCCESS',
      syncedToSheet = false,
      overrideActor?: { username: string; fullName: string; role: UserRole | 'system' }
    ): AuditLogEntry => {
      const actor = overrideActor || {
        username: activeUser.username,
        fullName: activeUser.fullName,
        role: activeUser.role,
      };
      return createAuditEntry({
        actorUsername: actor.username,
        actorName: actor.fullName,
        actorRole: actor.role,
        category,
        action,
        target,
        details,
        status,
        syncedToSheet,
      });
    },
    [activeUser]
  );

  const pushLocalPendingAudit = useCallback(
    (
      category: AuditCategory,
      action: string,
      target: string,
      details: string,
      status: AuditStatus = 'SUCCESS',
      overrideActor?: { username: string; fullName: string; role: UserRole | 'system' },
      overrideTarget?: { spreadsheetId: string; auditTabTitle: string }
    ) => {
      const entry = buildEntry(category, action, target, details, status, false, overrideActor);
      setAuditLogs((prev) => {
        const next = [entry, ...prev];
        auditLogsRef.current = next;
        return next;
      });

      const targetSpreadsheetId = overrideTarget?.spreadsheetId ?? spreadsheet?.spreadsheetId;
      const targetAuditTab = overrideTarget?.auditTabTitle ?? auditSheetTab?.title;

      if (targetSpreadsheetId && targetAuditTab && googleToken) {
        flushingAuditIdsRef.current.add(entry.id);
        appendAuditLogRows(googleToken, targetSpreadsheetId, [entry], targetAuditTab)
          .then(() => {
            setAuditLogs((prev) => {
              const next = prev.map((item) =>
                item.id === entry.id ? { ...item, syncedToSheet: true } : item
              );
              auditLogsRef.current = next;
              return next;
            });
          })
          .catch(() => {
            // Keep as pending if transient network/API failure occurs so no event is lost
          })
          .finally(() => {
            flushingAuditIdsRef.current.delete(entry.id);
          });
      }

      return entry;
    },
    [buildEntry, spreadsheet?.spreadsheetId, auditSheetTab?.title, googleToken]
  );

  const appendConfirmedAuditToSheet = useCallback(
    async (
      targetSpreadsheetId: string,
      targetAuditTabTitle: string | null,
      category: AuditCategory,
      action: string,
      target: string,
      details: string,
      status: AuditStatus = 'SUCCESS',
      overrideActor?: { username: string; fullName: string; role: UserRole | 'system' }
    ) => {
      const entry = buildEntry(
        category,
        action,
        target,
        details,
        status,
        Boolean(targetAuditTabTitle && googleToken),
        overrideActor
      );

      if (targetAuditTabTitle && googleToken) {
        try {
          await appendAuditLogRows(
            googleToken,
            targetSpreadsheetId,
            [entry],
            targetAuditTabTitle
          );
          setAuditLogs((prev) => [{ ...entry, syncedToSheet: true }, ...prev]);
          return;
        } catch {
          // If appending audit log fails, keep it in local pending list so no event is lost
        }
      }
      setAuditLogs((prev) => [{ ...entry, syncedToSheet: false }, ...prev]);
    },
    [buildEntry, googleToken]
  );

  const handleApiError = useCallback(
    (err: unknown, context: 'connect' | 'sheet' = 'sheet') => {
      if (err instanceof DriveFileError) {
        if (err.code === 'AUTH') {
          onGoogleSessionExpired();
          return;
        }
        if (context === 'connect') setConnectError(err.message);
        else setSheetError(err.message);
        return;
      }
      if (err instanceof SheetsApiError) {
        if (err.code === 'AUTH') {
          onGoogleSessionExpired();
          return;
        }
        const msg =
          err.code === 'PERMISSION'
            ? 'Access denied. Ensure your Google account has Editor access to this spreadsheet.'
            : err.code === 'NOT_FOUND'
            ? 'Spreadsheet not found. Double-check the URL or Spreadsheet ID.'
            : err.message;
        if (context === 'connect') setConnectError(msg);
        else setSheetError(msg);
        return;
      }
      const fallback =
        err instanceof Error ? err.message : 'Could not load data from Google Sheets.';
      if (context === 'connect') setConnectError(fallback);
      else setSheetError(fallback);
    },
    [onGoogleSessionExpired]
  );

  const upsertRecentSheet = useCallback((info: SpreadsheetInfo) => {
    setRecentSheets((prev) => {
      const next: RecentSpreadsheet[] = [
        {
          spreadsheetId: info.spreadsheetId,
          title: info.title,
          spreadsheetUrl: info.spreadsheetUrl,
          lastOpenedAt: new Date().toISOString(),
        },
        ...prev.filter((r) => r.spreadsheetId !== info.spreadsheetId),
      ].slice(0, 8);
      saveRecentSheets(next);
      return next;
    });
  }, []);

  const loadTabRecords = useCallback(
    async (spreadsheetId: string, sheetTab: SheetTabInfo) => {
      if (!googleToken) return;
      setIsLoadingData(true);
      setSheetError(null);
      try {
        const result = await readSheetData(googleToken, spreadsheetId, sheetTab.title);
        setHeaders(result.headers);
        setRecords(result.records);
        setSelectedRows(new Set());
        setLastSyncedAt(new Date());
      } catch (err) {
        handleApiError(err, 'sheet');
      } finally {
        setIsLoadingData(false);
      }
    },
    [googleToken, handleApiError]
  );

  const loadSystemSheetsData = useCallback(
    async (info: SpreadsheetInfo, currentActor: AppUser = activeUser): Promise<boolean> => {
      if (!googleToken) return false;
      const uTab = info.sheets.find(
        (s) => s.title.toLowerCase() === USER_ACCOUNTS_SHEET_TITLE.toLowerCase()
      );
      const aTab = info.sheets.find(
        (s) => s.title.toLowerCase() === AUDIT_LOGS_SHEET_TITLE.toLowerCase()
      );

      setIsLoadingSystemData(true);
      try {
        if (uTab) {
          const sheetUsers = await readUserAccountsSheet(
            googleToken,
            info.spreadsheetId,
            uTab.title
          );
          if (sheetUsers.length > 0) {
            onSetAppUsers(sheetUsers);
            const matched = matchUserInSheet(sheetUsers, currentActor);
            if (matched && matched.status === 'active') {
              onSetActiveUser(matched);
            } else if (matched && matched.status !== 'active') {
              onLogoutAppUser(
                'Your account is disabled in People_Data / User_Accounts. Contact an Admin User.'
              );
              return false;
            } else if (currentActor.createdBy === 'bootstrap') {
              onLogoutAppUser(
                'People_Data user accounts are now synced. Please sign in with your People_Data User ID and Password.'
              );
              return false;
            } else {
              onLogoutAppUser(
                'Your account was not found in People_Data / User_Accounts. Please sign in again.'
              );
              return false;
            }
          }
        }

        if (aTab) {
          const sheetLogs = await readAuditLogsSheet(
            googleToken,
            info.spreadsheetId,
            aTab.title
          );
          const sheetIds = new Set(sheetLogs.map((l) => l.id));
          const toAutoFlush = auditLogsRef.current
            .filter(
              (p) =>
                !p.syncedToSheet &&
                !sheetIds.has(p.id) &&
                !flushingAuditIdsRef.current.has(p.id)
            )
            .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

          let flushedIds = new Set<string>();
          if (toAutoFlush.length > 0) {
            toAutoFlush.forEach((entry) => flushingAuditIdsRef.current.add(entry.id));
            try {
              await appendAuditLogRows(
                googleToken,
                info.spreadsheetId,
                toAutoFlush,
                aTab.title
              );
              flushedIds = new Set(toAutoFlush.map((entry) => entry.id));
            } catch {
              // Keep unsynced entries pending if auto-flush fails
            } finally {
              toAutoFlush.forEach((entry) => flushingAuditIdsRef.current.delete(entry.id));
            }
          }

          setAuditLogs((prev) => {
            const flushedEntries = toAutoFlush
              .filter((entry) => flushedIds.has(entry.id))
              .map((entry) => ({ ...entry, syncedToSheet: true }));
            const mergedIds = new Set([
              ...sheetLogs.map((l) => l.id),
              ...flushedEntries.map((l) => l.id),
            ]);
            const stillPending = prev.filter(
              (p) => !p.syncedToSheet && !mergedIds.has(p.id)
            );
            const merged = [...stillPending, ...flushedEntries, ...sheetLogs].sort(
              (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
            auditLogsRef.current = merged;
            return merged;
          });
        } else {
          setAuditLogs((prev) => {
            const next = prev.filter((p) => !p.syncedToSheet);
            auditLogsRef.current = next;
            return next;
          });
        }
        return true;
      } catch (err) {
        handleApiError(err, 'sheet');
        return true;
      } finally {
        setIsLoadingSystemData(false);
      }
    },
    [
      googleToken,
      activeUser,
      onSetAppUsers,
      onSetActiveUser,
      onLogoutAppUser,
      handleApiError,
    ]
  );

  const handleConnectSpreadsheet = useCallback(
    async (spreadsheetId: string) => {
      if (!googleToken) return;
      skipAutoOpenRef.current = false;
      setConnectError(null);
      try {
        const info = await getSpreadsheetMetadata(googleToken, spreadsheetId);
        if (info.sheets.length === 0) {
          throw new Error('This spreadsheet has no sheets.');
        }
        setSpreadsheet(info);
        onSetDefaultSpreadsheetId(info.spreadsheetId);
        const regularTabs = info.sheets.filter((s) => !isSystemSheetTab(s.title));
        const firstTab = regularTabs[0] || info.sheets[0];
        setActiveSheet(firstTab);
        setSection('records');
        setSearchQuery('');
        setSearchColumn('ALL');
        setIssueFilter('all');
        setSort(null);
        setHiddenColumns(new Set());
        setPage(1);
        // Keep unsynced local pending logs (e.g., Screen 1 USER_LOGIN) so loadSystemSheetsData auto-saves them
        setAuditLogs((prev) => {
          const next = prev.filter((entry) => !entry.syncedToSheet);
          auditLogsRef.current = next;
          return next;
        });
        upsertRecentSheet(info);

        const [, isStillAuthenticated] = await Promise.all([
          loadTabRecords(info.spreadsheetId, firstTab),
          loadSystemSheetsData(info, activeUser),
        ]);

        if (isStillAuthenticated) {
          const aTab = info.sheets.find(
            (s) => s.title.toLowerCase() === AUDIT_LOGS_SHEET_TITLE.toLowerCase()
          );
          pushLocalPendingAudit(
            'SPREADSHEET',
            'SPREADSHEET_CONNECTED',
            info.title,
            `Connected spreadsheet (${info.spreadsheetId}), tab "${firstTab.title}".`,
            'SUCCESS',
            undefined,
            aTab ? { spreadsheetId: info.spreadsheetId, auditTabTitle: aTab.title } : undefined
          );
        }
      } catch (err) {
        handleApiError(err, 'connect');
      }
    },
    [
      googleToken,
      activeUser,
      onSetDefaultSpreadsheetId,
      upsertRecentSheet,
      loadTabRecords,
      loadSystemSheetsData,
      pushLocalPendingAudit,
      handleApiError,
    ]
  );

  // Automatically open default, recent, or shared People_Data spreadsheet straight into Records Form
  useEffect(() => {
    if (!googleToken || spreadsheet || skipAutoOpenRef.current) return;
    const knownId = defaultSpreadsheetId || recentSheets[0]?.spreadsheetId || null;

    const attemptKey = `${googleToken}:${knownId || 'discover-people-data'}`;
    if (autoOpenAttemptedKeyRef.current === attemptKey) return;
    autoOpenAttemptedKeyRef.current = attemptKey;

    let cancelled = false;
    setIsAutoOpeningSheet(true);

    (async () => {
      let targetId = knownId;
      if (!targetId) {
        try {
          targetId = await findPeopleDataSpreadsheetId(googleToken);
        } catch (err) {
          handleApiError(err, 'connect');
          return;
        }
      }
      if (!targetId || cancelled) return;
      await handleConnectSpreadsheet(targetId);
    })().finally(() => {
      if (!cancelled) {
        setIsAutoOpeningSheet(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    googleToken,
    spreadsheet,
    defaultSpreadsheetId,
    recentSheets,
    handleConnectSpreadsheet,
    handleApiError,
  ]);

  const handleCreateSpreadsheet = useCallback(
    async (title: string) => {
      if (!googleToken) return;
      if (!permissions.canCreateSpreadsheet) {
        pushLocalPendingAudit(
          'SPREADSHEET',
          'SPREADSHEET_CREATE_DENIED',
          title,
          'Permission denied: View & Search User cannot create spreadsheets.',
          'DENIED'
        );
        showToast('Permission denied. Only Edit User or Admin User can create spreadsheets.', 'error');
        return;
      }

      setConfirmDialog({
        isOpen: true,
        title: `Create "${title}" spreadsheet in Google Sheets?`,
        description: `Creates a new Google Spreadsheet with 3 tabs: ${DEFAULT_DATA_SHEET_TITLE}, ${USER_ACCOUNTS_SHEET_TITLE} (initialized with your Admin account @${activeUser.username}), and ${AUDIT_LOGS_SHEET_TITLE}.`,
        details: [
          { label: 'Spreadsheet Title', value: title },
          {
            label: 'Data Sheet',
            value: `${DEFAULT_DATA_SHEET_TITLE} (${DEFAULT_BASE_COLUMNS.length} base columns incl. NRC & Passport)`,
          },
          { label: 'Users Sheet', value: `${USER_ACCOUNTS_SHEET_TITLE} (@${activeUser.username})` },
          { label: 'Audit Sheet', value: AUDIT_LOGS_SHEET_TITLE },
        ],
        confirmLabel: 'Create Spreadsheet',
        cancelLabel: 'Cancel',
        variant: 'primary',
        onConfirm: async () => {
          setConnectError(null);
          try {
            const info = await createSpreadsheet(googleToken, title, DEFAULT_BASE_COLUMNS);
            const persistedAdmin: AppUser = {
              ...activeUser,
              email: activeUser.email || googleUser?.email?.toLowerCase() || '',
              createdBy: activeUser.createdBy === 'bootstrap' ? 'system' : activeUser.createdBy,
              lastLoginAt: new Date().toISOString(),
              isPrimaryOwner: true,
            };

            await appendUserAccountRow(
              googleToken,
              info.spreadsheetId,
              persistedAdmin,
              USER_ACCOUNTS_SHEET_TITLE
            );

            const initEntry = createAuditEntry({
              actorUsername: persistedAdmin.username,
              actorName: persistedAdmin.fullName,
              actorRole: persistedAdmin.role,
              category: 'SPREADSHEET',
              action: 'SPREADSHEET_CREATED',
              target: info.title,
              details: `Created ${info.title} with ${DEFAULT_DATA_SHEET_TITLE}, ${USER_ACCOUNTS_SHEET_TITLE}, and ${AUDIT_LOGS_SHEET_TITLE} sheets. Saved Admin User @${persistedAdmin.username}.`,
              status: 'SUCCESS',
              syncedToSheet: true,
            });
            const pendingLogs = auditLogs.filter((l) => !l.syncedToSheet);
            await appendAuditLogRows(
              googleToken,
              info.spreadsheetId,
              [...pendingLogs, initEntry],
              AUDIT_LOGS_SHEET_TITLE
            );
            setAuditLogs((prev) => prev.map((l) => ({ ...l, syncedToSheet: true })));

            setSpreadsheet(info);
            onSetDefaultSpreadsheetId(info.spreadsheetId);
            const firstTab =
              info.sheets.find((s) => !isSystemSheetTab(s.title)) || info.sheets[0];
            setActiveSheet(firstTab);
            setSection('records');
            setSearchQuery('');
            setSearchColumn('ALL');
            setIssueFilter('all');
            setSort(null);
            setHiddenColumns(new Set());
            setPage(1);
            upsertRecentSheet(info);

            await Promise.all([
              loadTabRecords(info.spreadsheetId, firstTab),
              loadSystemSheetsData(info, persistedAdmin),
            ]);

            showToast(
              `Created "${info.title}" with ${USER_ACCOUNTS_SHEET_TITLE} and ${AUDIT_LOGS_SHEET_TITLE} sheets.`
            );
          } catch (err) {
            handleApiError(err, 'connect');
          }
        },
      });
    },
    [
      googleToken,
      permissions.canCreateSpreadsheet,
      pushLocalPendingAudit,
      showToast,
      activeUser,
      googleUser?.email,
      auditLogs,
      onSetDefaultSpreadsheetId,
      upsertRecentSheet,
      loadTabRecords,
      loadSystemSheetsData,
      handleApiError,
    ]
  );

  const handleRequestInitSystemSheets = useCallback(() => {
    if (!spreadsheet || !googleToken) return;
    setConfirmDialog({
      isOpen: true,
      title: `Initialize ${USER_ACCOUNTS_SHEET_TITLE} & ${AUDIT_LOGS_SHEET_TITLE} in "${spreadsheet.title}"?`,
      description: `Adds the ${USER_ACCOUNTS_SHEET_TITLE} and ${AUDIT_LOGS_SHEET_TITLE} tabs to "${spreadsheet.title}", registers your Admin account (@${activeUser.username}), and saves any pending audit logs.`,
      details: [
        { label: 'Spreadsheet', value: spreadsheet.title },
        { label: 'New Tabs', value: `${USER_ACCOUNTS_SHEET_TITLE}, ${AUDIT_LOGS_SHEET_TITLE}` },
        { label: 'Admin Account', value: `@${activeUser.username} (${activeUser.fullName})` },
      ],
      confirmLabel: 'Initialize Sheets',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const { spreadsheet: updatedMeta } = await ensureSystemSheets(
            googleToken,
            spreadsheet.spreadsheetId,
            spreadsheet.sheets
          );
          setSpreadsheet(updatedMeta);

          const existingUsers = await readUserAccountsSheet(
            googleToken,
            updatedMeta.spreadsheetId,
            USER_ACCOUNTS_SHEET_TITLE
          );

          let resolvedAdmin = activeUser;
          if (existingUsers.length === 0) {
            const persistedAdmin: AppUser = {
              ...activeUser,
              email: activeUser.email || googleUser?.email?.toLowerCase() || '',
              createdBy: activeUser.createdBy === 'bootstrap' ? 'system' : activeUser.createdBy,
              lastLoginAt: new Date().toISOString(),
              isPrimaryOwner: true,
            };
            await appendUserAccountRow(
              googleToken,
              updatedMeta.spreadsheetId,
              persistedAdmin,
              USER_ACCOUNTS_SHEET_TITLE
            );
            resolvedAdmin = persistedAdmin;
          }

          const initLog = buildEntry(
            'SPREADSHEET',
            'SYSTEM_SHEETS_INITIALIZED',
            updatedMeta.title,
            `Initialized ${USER_ACCOUNTS_SHEET_TITLE} and ${AUDIT_LOGS_SHEET_TITLE} sheets inside ${updatedMeta.title}.`,
            'SUCCESS',
            true,
            {
              username: resolvedAdmin.username,
              fullName: resolvedAdmin.fullName,
              role: resolvedAdmin.role,
            }
          );

          const pendingLogs = auditLogs.filter((l) => !l.syncedToSheet);
          await appendAuditLogRows(
            googleToken,
            updatedMeta.spreadsheetId,
            [...pendingLogs, initLog],
            AUDIT_LOGS_SHEET_TITLE
          );

          setAuditLogs((prev) => prev.map((l) => ({ ...l, syncedToSheet: true })));
          await loadSystemSheetsData(updatedMeta, resolvedAdmin);
          showToast(
            `${USER_ACCOUNTS_SHEET_TITLE} and ${AUDIT_LOGS_SHEET_TITLE} initialized in ${updatedMeta.title}.`
          );
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  }, [
    spreadsheet,
    googleToken,
    googleUser?.email,
    activeUser,
    buildEntry,
    auditLogs,
    loadSystemSheetsData,
    showToast,
    handleApiError,
  ]);

  const handleSelectTab = async (tab: SheetTabInfo) => {
    if (!spreadsheet || !googleToken) return;
    setActiveSheet(tab);
    setSection('records');
    setSearchQuery('');
    setSearchColumn('ALL');
    setIssueFilter('all');
    setSort(null);
    setHiddenColumns(new Set());
    setPage(1);
    setSidebarOpen(false);
    pushLocalPendingAudit(
      'SPREADSHEET',
      'SHEET_TAB_SWITCHED',
      `${spreadsheet.title} / ${tab.title}`,
      `Switched active sheet tab to "${tab.title}".`
    );
    await loadTabRecords(spreadsheet.spreadsheetId, tab);
  };

  const handleRefreshAll = async () => {
    if (!spreadsheet || !googleToken) return;
    try {
      const updatedMeta = await getSpreadsheetMetadata(googleToken, spreadsheet.spreadsheetId);
      setSpreadsheet(updatedMeta);
      const regularTabs = updatedMeta.sheets.filter((s) => !isSystemSheetTab(s.title));
      const matchingTab =
        (activeSheet &&
          updatedMeta.sheets.find((s) => s.sheetId === activeSheet.sheetId)) ||
        regularTabs[0] ||
        updatedMeta.sheets[0];

      const tasks: Promise<unknown>[] = [
        loadSystemSheetsData(updatedMeta, activeUser),
      ];
      if (matchingTab) {
        setActiveSheet(matchingTab);
        tasks.push(loadTabRecords(updatedMeta.spreadsheetId, matchingTab));
      }
      await Promise.all(tasks);
    } catch (err) {
      handleApiError(err, 'sheet');
    }
  };

  const handleRemoveRecent = (spreadsheetId: string) => {
    setRecentSheets((prev) => {
      const next = prev.filter((item) => item.spreadsheetId !== spreadsheetId);
      saveRecentSheets(next);
      return next;
    });
  };

  // Audit all loaded records for validation issues
  const validationMap = useMemo(
    () => auditAllRecords(headers, records),
    [headers, records]
  );

  // Filtered + Sorted records
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = records;

    if (issueFilter === 'issues') {
      list = list.filter((rec) => validationMap.has(rec.rowIndex));
    }

    if (q) {
      list = list.filter((rec) => {
        if (searchColumn !== 'ALL') {
          const val = (rec.values[searchColumn] ?? '').toLowerCase();
          return val.includes(q);
        }
        return headers.some((h) => (rec.values[h] ?? '').toLowerCase().includes(q));
      });
    }

    if (sort) {
      const { column, direction } = sort;
      const mult = direction === 'asc' ? 1 : -1;
      const isSrCol = column.trim().toLowerCase() === 'sr no';
      list = [...list].sort((a, b) => {
        const av = (a.values[column] ?? '').trim();
        const bv = (b.values[column] ?? '').trim();
        if (isSrCol) {
          const an = Number.parseFloat(av);
          const bn = Number.parseFloat(bv);
          if (!Number.isNaN(an) && !Number.isNaN(bn)) {
            return (an - bn) * mult;
          }
        }
        return av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      });
    }

    return list;
  }, [records, headers, searchQuery, searchColumn, issueFilter, validationMap, sort]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, searchColumn, issueFilter, pageSize]);

  const paginatedRecords = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, page, pageSize]);

  const visibleHeaders = useMemo(
    () => headers.filter((h) => !hiddenColumns.has(h)),
    [headers, hiddenColumns]
  );

  const visibleAuditLogs = useMemo(() => {
    if (permissions.canViewAllAuditLogs || !activeUser) {
      return auditLogs;
    }
    return auditLogs.filter(
      (entry) => entry.actorUsername.toLowerCase() === activeUser.username.toLowerCase()
    );
  }, [auditLogs, permissions.canViewAllAuditLogs, activeUser]);

  const pendingAuditCount = useMemo(
    () => auditLogs.filter((l) => !l.syncedToSheet).length,
    [auditLogs]
  );

  // --- Confirmed Record & Column Mutations (each logs directly to Audit_Logs sheet) ---

  const requestInitializeHeaders = () => {
    if (!spreadsheet || !activeSheet || !googleToken) return;
    if (!permissions.canAddColumn) {
      pushLocalPendingAudit(
        'COLUMN',
        'HEADERS_INIT_DENIED',
        `${spreadsheet.title} / ${activeSheet.title}`,
        'Permission denied: View & Search User cannot initialize sheet headers.',
        'DENIED'
      );
      showToast('Permission denied. Only Edit User or Admin User can modify headers.', 'error');
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: `Initialize ${DEFAULT_BASE_COLUMNS.length} base columns in Row 1?`,
      description: `Writes Sr No through Remark2 plus NRC Front, NRC Back, and Passport into Row 1 and records this action in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: [
        { label: 'Spreadsheet', value: spreadsheet.title },
        { label: 'Sheet Tab', value: activeSheet.title },
        { label: 'Columns', value: DEFAULT_BASE_COLUMNS.join(', ') },
      ],
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await initializeHeaders(
            googleToken,
            spreadsheet.spreadsheetId,
            activeSheet.title,
            activeSheet.sheetId,
            DEFAULT_BASE_COLUMNS
          );
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'COLUMN',
            'HEADERS_INITIALIZED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            `Initialized base columns: ${DEFAULT_BASE_COLUMNS.join(', ')}.`
          );
          showToast('Base columns initialized in Row 1.');
          await loadTabRecords(spreadsheet.spreadsheetId, activeSheet);
        } catch (err) {
          pushLocalPendingAudit(
            'COLUMN',
            'HEADERS_INIT_FAILED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            err instanceof Error ? err.message : 'Failed to initialize headers.',
            'FAILED'
          );
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleViewDocument = useCallback(
    (record: SheetRecord, initialDocType: AttachmentColumnKey) => {
      const documents: PreviewDocumentItem[] = [];
      headers.forEach((h) => {
        const docType = matchAttachmentColumnKey(h);
        if (!docType) return;
        const val = (record.values[h] ?? '').trim();
        if (val && isHttpUrl(val)) {
          documents.push({ docType, url: val });
        }
      });
      if (documents.length === 0) return;

      const nameHeader = headers.find((h) => h.trim().toLowerCase() === 'name');
      const srHeader = headers.find((h) => h.trim().toLowerCase() === 'sr no');
      const nameVal = nameHeader ? (record.values[nameHeader] ?? '').trim() : '';
      const srVal = srHeader ? (record.values[srHeader] ?? '').trim() : '';
      const recordLabel = nameVal
        ? srVal
          ? `${nameVal} (Sr #${srVal})`
          : nameVal
        : srVal
        ? `Sr #${srVal}`
        : `Row ${record.rowIndex}`;

      setDocPreview({
        isOpen: true,
        recordLabel,
        documents,
        initialDocType,
      });
    },
    [headers]
  );

  const handleRequestSaveRecord = (
    values: Record<string, string>,
    summaryDetails: Array<{ label: string; value: string }>,
    pendingAttachments: PendingAttachmentsMap = {}
  ) => {
    if (!spreadsheet || !activeSheet || !googleToken) return;
    const isEdit = recordModal.mode === 'edit' && recordModal.record != null;
    const targetRow = recordModal.record?.rowIndex;

    if ((isEdit && !permissions.canEditRecord) || (!isEdit && !permissions.canCreateRecord)) {
      pushLocalPendingAudit(
        'RECORD',
        isEdit ? 'RECORD_EDIT_DENIED' : 'RECORD_ADD_DENIED',
        `${spreadsheet.title} / ${activeSheet.title}`,
        'Permission denied for current user role.',
        'DENIED'
      );
      showToast('Permission denied for your account role.', 'error');
      return;
    }

    const uploadsToRun = ATTACHMENT_COLUMNS.filter((docType) =>
      Boolean(pendingAttachments[docType]?.file)
    );
    const missingAttachmentCols =
      uploadsToRun.length > 0
        ? ATTACHMENT_COLUMNS.filter(
            (docType) =>
              !headers.some((h) => h.trim().toLowerCase() === docType.toLowerCase())
          )
        : [];

    const confirmDetails = [
      { label: 'Sheet Tab', value: `${spreadsheet.title} / ${activeSheet.title}` },
      ...(isEdit && targetRow ? [{ label: 'Row', value: String(targetRow) }] : []),
      ...(missingAttachmentCols.length > 0
        ? [
            {
              label: 'New Sheet Columns',
              value: missingAttachmentCols.join(', '),
            },
          ]
        : []),
      ...summaryDetails,
    ];

    setConfirmDialog({
      isOpen: true,
      title: isEdit ? 'Update existing row in Google Sheets?' : 'Add new record to Google Sheets?',
      description:
        uploadsToRun.length > 0
          ? isEdit
            ? `Uploads ${uploadsToRun.length} document file(s) to Google Drive ("People_Data" folder), updates Row ${targetRow} in "${activeSheet.title}", and logs this action in ${AUDIT_LOGS_SHEET_TITLE}.`
            : `Uploads ${uploadsToRun.length} document file(s) to Google Drive ("People_Data" folder), appends a new row to "${activeSheet.title}", and logs this action in ${AUDIT_LOGS_SHEET_TITLE}.`
          : isEdit
          ? `Overwrites Row ${targetRow} in "${activeSheet.title}" and logs this edit in ${AUDIT_LOGS_SHEET_TITLE}.`
          : `Appends a new row to "${activeSheet.title}" and logs this action in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: confirmDetails,
      confirmLabel:
        uploadsToRun.length > 0
          ? isEdit
            ? 'Upload & Save Changes'
            : 'Upload & Add to Sheet'
          : isEdit
          ? 'Save Changes'
          : 'Add to Sheet',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        const changeText = summaryDetails
          .slice(0, 8)
          .map((d) => `${d.label}: ${d.value}`)
          .join(' | ');
        try {
          let workingHeaders = [...headers];
          let currentGridCols = activeSheet.columnCount;

          // Auto-add NRC Front, NRC Back, and Passport columns if missing on an existing 8-column sheet
          if (missingAttachmentCols.length > 0) {
            for (const colName of missingAttachmentCols) {
              await addColumn(
                googleToken,
                spreadsheet.spreadsheetId,
                activeSheet.title,
                activeSheet.sheetId,
                workingHeaders.length,
                currentGridCols,
                colName
              );
              workingHeaders.push(colName);
              if (workingHeaders.length > currentGridCols) {
                currentGridCols += 5;
              }
            }
            const refreshedMeta = await getSpreadsheetMetadata(
              googleToken,
              spreadsheet.spreadsheetId
            );
            setSpreadsheet(refreshedMeta);
            const refreshedTab = refreshedMeta.sheets.find(
              (s) => s.sheetId === activeSheet.sheetId
            );
            if (refreshedTab) {
              setActiveSheet(refreshedTab);
            }
          }

          const finalValues: Record<string, string> = { ...values };

          // Upload any newly attached NRC Front / NRC Back / Passport files to Google Drive
          if (uploadsToRun.length > 0) {
            const folderId = await ensureAttachmentsFolder(
              googleToken,
              spreadsheet.spreadsheetId,
              spreadsheet.title
            );
            const srHeader = workingHeaders.find(
              (h) => h.trim().toLowerCase() === 'sr no'
            );
            const nameHeader = workingHeaders.find(
              (h) => h.trim().toLowerCase() === 'name'
            );
            const recordSrNo = srHeader ? finalValues[srHeader] : '';
            const recordName = nameHeader ? finalValues[nameHeader] : '';

            const activeShareRecipients = appUsers
              .filter((u) => u.status === 'active' && u.email.trim())
              .map((u) => ({ email: u.email.trim(), role: u.role }));

            for (const docType of uploadsToRun) {
              const file = pendingAttachments[docType]?.file;
              if (!file) continue;
              const uploaded = await uploadRecordAttachment(googleToken, {
                spreadsheetId: spreadsheet.spreadsheetId,
                spreadsheetTitle: spreadsheet.title,
                folderId,
                docType,
                file,
                recordSrNo,
                recordName,
                shareRecipients: activeShareRecipients,
              });
              const targetCol =
                workingHeaders.find(
                  (h) => h.trim().toLowerCase() === docType.toLowerCase()
                ) || docType;
              finalValues[targetCol] = uploaded.webViewLink;
            }
          }

          // Clear any explicitly removed attachments in Edit mode
          ATTACHMENT_COLUMNS.forEach((docType) => {
            if (pendingAttachments[docType]?.removed && !pendingAttachments[docType]?.file) {
              const targetCol = workingHeaders.find(
                (h) => h.trim().toLowerCase() === docType.toLowerCase()
              );
              if (targetCol) {
                finalValues[targetCol] = '';
              }
            }
          });

          if (isEdit && targetRow) {
            await updateRow(
              googleToken,
              spreadsheet.spreadsheetId,
              activeSheet.title,
              targetRow,
              workingHeaders,
              finalValues
            );
            await appendConfirmedAuditToSheet(
              spreadsheet.spreadsheetId,
              auditSheetTab?.title ?? null,
              'RECORD',
              'RECORD_EDITED',
              `${spreadsheet.title} / ${activeSheet.title} (Row ${targetRow})`,
              changeText || 'Updated record values.'
            );
            showToast(
              uploadsToRun.length > 0
                ? 'Documents uploaded, record updated, and logged to Audit_Logs.'
                : 'Record updated and logged to Audit_Logs.'
            );
          } else {
            await appendRow(
              googleToken,
              spreadsheet.spreadsheetId,
              activeSheet.title,
              workingHeaders,
              finalValues
            );
            await appendConfirmedAuditToSheet(
              spreadsheet.spreadsheetId,
              auditSheetTab?.title ?? null,
              'RECORD',
              'RECORD_ADDED',
              `${spreadsheet.title} / ${activeSheet.title}`,
              changeText || 'Appended new record.'
            );
            showToast(
              uploadsToRun.length > 0
                ? 'Documents uploaded, record added, and logged to Audit_Logs.'
                : 'Record added and logged to Audit_Logs.'
            );
          }
          setRecordModal({ isOpen: false, mode: 'add', record: null });
          await loadTabRecords(spreadsheet.spreadsheetId, activeSheet);
        } catch (err) {
          pushLocalPendingAudit(
            'RECORD',
            isEdit ? 'RECORD_EDIT_FAILED' : 'RECORD_ADD_FAILED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            err instanceof Error ? err.message : 'Google Sheets / Drive write error.',
            'FAILED'
          );
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleRequestDeleteRecord = (record: SheetRecord) => {
    if (!spreadsheet || !activeSheet || !googleToken) return;
    if (!permissions.canDeleteRecord) {
      pushLocalPendingAudit(
        'RECORD',
        'RECORD_DELETE_DENIED',
        `${spreadsheet.title} / ${activeSheet.title} (Row ${record.rowIndex})`,
        'Permission denied: View & Search User cannot delete records.',
        'DENIED'
      );
      showToast('Permission denied. Only Edit User or Admin User can delete records.', 'error');
      return;
    }

    const nameHeader = headers.find((h) => h.trim().toLowerCase() === 'name');
    const phoneHeader = headers.find((h) => h.trim().toLowerCase() === 'phone no');
    const nrcHeader = headers.find((h) => isNrcOrPassportColumn(h));
    const srHeader = headers.find((h) => h.trim().toLowerCase() === 'sr no');

    const details: Array<{ label: string; value: string }> = [
      { label: 'Sheet Tab', value: activeSheet.title },
      { label: 'Row', value: String(record.rowIndex) },
    ];
    if (srHeader && record.values[srHeader]) {
      details.push({ label: srHeader, value: record.values[srHeader] });
    }
    if (nameHeader && record.values[nameHeader]) {
      details.push({ label: nameHeader, value: record.values[nameHeader] });
    }
    if (phoneHeader && record.values[phoneHeader]) {
      details.push({ label: phoneHeader, value: record.values[phoneHeader] });
    }
    if (nrcHeader && record.values[nrcHeader]) {
      details.push({
        label: getColumnDisplayLabel(nrcHeader),
        value: record.values[nrcHeader],
      });
    }

    setConfirmDialog({
      isOpen: true,
      title: 'Permanently delete this row from Google Sheets?',
      description: `Removes Row ${record.rowIndex} from "${activeSheet.title}" and logs the deletion in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        const summary = details.map((d) => `${d.label}: ${d.value}`).join(' | ');
        try {
          await deleteRows(
            googleToken,
            spreadsheet.spreadsheetId,
            activeSheet.sheetId,
            [record.rowIndex]
          );
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'RECORD',
            'RECORD_DELETED',
            `${spreadsheet.title} / ${activeSheet.title} (Row ${record.rowIndex})`,
            summary
          );
          showToast('Record deleted and logged to Audit_Logs.');
          await loadTabRecords(spreadsheet.spreadsheetId, activeSheet);
        } catch (err) {
          pushLocalPendingAudit(
            'RECORD',
            'RECORD_DELETE_FAILED',
            `${spreadsheet.title} / ${activeSheet.title} (Row ${record.rowIndex})`,
            err instanceof Error ? err.message : 'Delete failed.',
            'FAILED'
          );
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleRequestBulkDelete = () => {
    if (!spreadsheet || !activeSheet || !googleToken || selectedRows.size === 0) return;
    if (!permissions.canDeleteRecord) {
      pushLocalPendingAudit(
        'RECORD',
        'BULK_DELETE_DENIED',
        `${spreadsheet.title} / ${activeSheet.title}`,
        `Attempted to delete ${selectedRows.size} rows without permission.`,
        'DENIED'
      );
      showToast('Permission denied. Only Edit User or Admin User can delete records.', 'error');
      return;
    }

    const rowIndices = Array.from(selectedRows).sort((a, b) => a - b);
    const nameHeader = headers.find((h) => h.trim().toLowerCase() === 'name');

    const previewItems = rowIndices.slice(0, 8).map((rowIdx) => {
      const rec = records.find((r) => r.rowIndex === rowIdx);
      const label = nameHeader && rec?.values[nameHeader] ? rec.values[nameHeader] : `Row ${rowIdx}`;
      return {
        label: `Row ${rowIdx}`,
        value: label,
      };
    });
    if (rowIndices.length > 8) {
      previewItems.push({
        label: '...',
        value: `+${rowIndices.length - 8} more`,
      });
    }

    setConfirmDialog({
      isOpen: true,
      title: `Permanently delete ${rowIndices.length} selected rows?`,
      description: `Removes all selected rows from "${activeSheet.title}" and records this deletion in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: previewItems,
      confirmLabel: `Delete (${rowIndices.length})`,
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteRows(
            googleToken,
            spreadsheet.spreadsheetId,
            activeSheet.sheetId,
            rowIndices
          );
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'RECORD',
            'RECORDS_BULK_DELETED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            `Deleted ${rowIndices.length} rows (${rowIndices.join(', ')}).`
          );
          showToast(`${rowIndices.length} records deleted and logged to Audit_Logs.`);
          await loadTabRecords(spreadsheet.spreadsheetId, activeSheet);
        } catch (err) {
          pushLocalPendingAudit(
            'RECORD',
            'BULK_DELETE_FAILED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            err instanceof Error ? err.message : 'Bulk delete failed.',
            'FAILED'
          );
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleRequestAddColumn = (columnName: string) => {
    if (!spreadsheet || !activeSheet || !googleToken) return;
    if (!permissions.canAddColumn) {
      pushLocalPendingAudit(
        'COLUMN',
        'COLUMN_ADD_DENIED',
        `${spreadsheet.title} / ${activeSheet.title}`,
        `Attempted to add column "${columnName}" without permission.`,
        'DENIED'
      );
      showToast('Permission denied. Only Edit User or Admin User can add columns.', 'error');
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: 'Add new column to Google Sheets?',
      description: `Writes "${columnName}" into Row 1 of "${activeSheet.title}" and logs the change in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: [
        { label: 'Spreadsheet', value: spreadsheet.title },
        { label: 'Sheet Tab', value: activeSheet.title },
        { label: 'Column Name', value: columnName },
      ],
      confirmLabel: 'Add Column',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await addColumn(
            googleToken,
            spreadsheet.spreadsheetId,
            activeSheet.title,
            activeSheet.sheetId,
            headers.length,
            activeSheet.columnCount,
            columnName
          );
          setAddColumnOpen(false);
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'COLUMN',
            'COLUMN_ADDED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            `Added new column header "${columnName}".`
          );
          showToast(`Column "${columnName}" added and logged to Audit_Logs.`);
          await handleRefreshAll();
        } catch (err) {
          pushLocalPendingAudit(
            'COLUMN',
            'COLUMN_ADD_FAILED',
            `${spreadsheet.title} / ${activeSheet.title}`,
            err instanceof Error ? err.message : 'Failed to add column.',
            'FAILED'
          );
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  // --- Confirmed User_Accounts Sheet Mutations (Admin Only) ---

  const collectAttachedDriveFileIds = useCallback((): string[] => {
    const fileIds = new Set<string>();
    const attachmentHeaders = headers.filter((h) => Boolean(matchAttachmentColumnKey(h)));
    records.forEach((rec) => {
      attachmentHeaders.forEach((h) => {
        const fileId = extractDriveFileId(rec.values[h] ?? '');
        if (fileId) fileIds.add(fileId);
      });
    });
    return Array.from(fileIds);
  }, [headers, records]);

  const executeShareSheetAndSendGmail = useCallback(
    async (params: {
      targetUser: AppUser;
      recipientEmail: string;
      customNote?: string;
    }) => {
      if (!spreadsheet || !googleToken) return;
      const appShareUrl = buildDirectAppShareLink(spreadsheet.spreadsheetId);
      const driveRoleLabel =
        getDriveRoleForAppRole(params.targetUser.role) === 'reader'
          ? 'Viewer (Read-Only)'
          : 'Editor';

      await shareSpreadsheetWithEmail(
        googleToken,
        spreadsheet.spreadsheetId,
        params.recipientEmail,
        params.targetUser.role
      );

      // Also share the People_Data Drive folder and all existing attached NRC/Passport files
      await shareAttachmentsFolderIfExists(
        googleToken,
        spreadsheet.spreadsheetId,
        spreadsheet.title,
        params.recipientEmail,
        params.targetUser.role,
        collectAttachedDriveFileIds()
      );

      await sendShareInviteEmail(googleToken, {
        toEmail: params.recipientEmail,
        recipientName: params.targetUser.fullName,
        userId: params.targetUser.username,
        appRole: params.targetUser.role,
        spreadsheetTitle: spreadsheet.title,
        spreadsheetUrl: spreadsheet.spreadsheetUrl,
        appShareUrl,
        customNote: params.customNote,
      });

      await appendConfirmedAuditToSheet(
        spreadsheet.spreadsheetId,
        auditSheetTab?.title ?? null,
        'USER',
        'USER_SHEET_SHARED',
        `@${params.targetUser.username} (${params.recipientEmail})`,
        `Shared "${spreadsheet.title}" as ${driveRoleLabel} in Google Drive and emailed direct link (${appShareUrl}) via Gmail.`
      );
    },
    [
      spreadsheet,
      googleToken,
      auditSheetTab?.title,
      appendConfirmedAuditToSheet,
      collectAttachedDriveFileIds,
    ]
  );

  const handleRequestSyncPhotoAccess = useCallback(() => {
    if (!permissions.canManageUsers || !spreadsheet || !googleToken) return;

    const activeEmailUsers = appUsers
      .filter((u) => u.status === 'active' && u.email.trim())
      .map((u) => ({ email: u.email.trim(), role: u.role }));
    const existingFileIds = collectAttachedDriveFileIds();

    setConfirmDialog({
      isOpen: true,
      title: 'Sync Google Drive photo access for all active users?',
      description: `Shares the "People_Data" Drive folder and ${existingFileIds.length} attached NRC/Passport photo file(s) with all active User_Accounts emails and spreadsheet collaborators so View & Edit Users can preview existing photos.`,
      details: [
        { label: 'Spreadsheet', value: spreadsheet.title },
        { label: 'Drive Folder', value: 'People_Data' },
        { label: 'Attached Files Found', value: String(existingFileIds.length) },
        {
          label: 'Active User Emails',
          value:
            activeEmailUsers.length > 0
              ? activeEmailUsers.map((u) => u.email).join(', ')
              : 'Spreadsheet collaborators only',
        },
      ],
      confirmLabel: 'Sync Photo Access',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const result = await syncAllAttachmentsPermissions(googleToken, {
            spreadsheetId: spreadsheet.spreadsheetId,
            spreadsheetTitle: spreadsheet.title,
            recipients: activeEmailUsers,
            existingFileIds,
          });
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'USER',
            'PHOTO_ACCESS_SYNCED',
            `${spreadsheet.title} / People_Data`,
            `Synced Drive permissions across ${result.sharedTargets} folder/file target(s) for ${result.recipientsCount} user email(s).`
          );
          if (result.sharedTargets === 0) {
            showToast(
              'No People_Data folder or attached photo files found to share yet.',
              'error'
            );
          } else {
            showToast(
              `Synced Drive photo access across ${result.sharedTargets} folder/file(s) for ${result.recipientsCount} user(s).`
            );
          }
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  }, [
    permissions.canManageUsers,
    spreadsheet,
    googleToken,
    appUsers,
    collectAttachedDriveFileIds,
    appendConfirmedAuditToSheet,
    auditSheetTab?.title,
    showToast,
    handleApiError,
  ]);

  const handleRequestShareUserSheet = (
    input: {
      user: AppUser;
      recipientEmail: string;
      customNote: string;
    },
    onComplete: () => void
  ) => {
    if (!permissions.canManageUsers || !spreadsheet || !googleToken) return;

    const drivePermissionLabel =
      input.user.role === 'viewer' ? 'Viewer (Read-Only)' : 'Editor';
    const directUrl = buildDirectAppShareLink(spreadsheet.spreadsheetId);

    setConfirmDialog({
      isOpen: true,
      title: `Share "${spreadsheet.title}" and send Gmail link to ${input.recipientEmail}?`,
      description: `Grants ${drivePermissionLabel} permission on "${spreadsheet.title}" in Google Drive, emails the direct SheetLedger link via Gmail, and logs this action in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: [
        { label: 'User Account', value: `${input.user.fullName} (@${input.user.username})` },
        { label: 'Access Right', value: ROLE_LABELS[input.user.role] },
        { label: 'Recipient Gmail', value: input.recipientEmail },
        { label: 'Google Drive Access', value: drivePermissionLabel },
        { label: 'Direct App Link', value: directUrl },
      ],
      confirmLabel: 'Share & Send Gmail',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await executeShareSheetAndSendGmail({
            targetUser: input.user,
            recipientEmail: input.recipientEmail,
            customNote: input.customNote,
          });
          onComplete();
          showToast(`Shared "${spreadsheet.title}" and sent Gmail link to ${input.recipientEmail}.`);
        } catch (err) {
          if (err instanceof ShareApiError && err.code === 'AUTH') {
            onGoogleSessionExpired();
            return;
          }
          const msg =
            err instanceof Error
              ? err.message
              : 'Could not share Google Sheet or send Gmail invitation.';
          showToast(msg, 'error');
        }
      },
    });
  };

  const handleRequestCreateUser = (
    input: {
      username: string;
      fullName: string;
      email: string;
      password: string;
      role: UserRole;
      status: UserStatus;
      shareViaGmail: boolean;
    },
    onComplete: () => void
  ) => {
    if (!permissions.canManageUsers || !spreadsheet || !usersSheetTab || !googleToken) return;

    const trimmedEmail = input.email.trim().toLowerCase();
    const shouldShare = Boolean(input.shareViaGmail && trimmedEmail);
    const drivePermissionLabel = input.role === 'viewer' ? 'Viewer (Read-Only)' : 'Editor';

    setConfirmDialog({
      isOpen: true,
      title: shouldShare
        ? `Create "@${input.username.trim()}" & share "${spreadsheet.title}" via Gmail?`
        : `Create login user "@${input.username.trim()}" in ${USER_ACCOUNTS_SHEET_TITLE}?`,
      description: shouldShare
        ? `Appends this login account to "${spreadsheet.title} / ${usersSheetTab.title}", grants ${drivePermissionLabel} access in Google Drive, sends the direct SheetLedger link via Gmail, and logs both actions in ${AUDIT_LOGS_SHEET_TITLE}.`
        : `Appends this login account to "${spreadsheet.title} / ${usersSheetTab.title}" and records the creation in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: [
        { label: 'Full Name', value: input.fullName.trim() },
        { label: 'User ID', value: `@${input.username.trim()}` },
        { label: 'Email', value: trimmedEmail || '—' },
        { label: 'Access Right', value: ROLE_LABELS[input.role] },
        { label: 'Status', value: input.status },
        ...(shouldShare
          ? [
              {
                label: 'Google Drive & Gmail',
                value: `Share as ${drivePermissionLabel} & send invite link`,
              },
            ]
          : []),
      ],
      confirmLabel: shouldShare ? 'Create & Share via Gmail' : 'Create User',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const newUser = await buildNewAppUser(input, activeUser.username);
          await appendUserAccountRow(
            googleToken,
            spreadsheet.spreadsheetId,
            newUser,
            usersSheetTab.title
          );
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'USER',
            'USER_CREATED',
            `@${newUser.username}`,
            `Created ${ROLE_LABELS[newUser.role]} account for ${newUser.fullName} (Status: ${newUser.status}) in ${USER_ACCOUNTS_SHEET_TITLE}.`
          );

          let shareErrorMsg: string | null = null;
          if (shouldShare) {
            try {
              await executeShareSheetAndSendGmail({
                targetUser: newUser,
                recipientEmail: trimmedEmail,
              });
            } catch (shareErr) {
              if (shareErr instanceof ShareApiError && shareErr.code === 'AUTH') {
                onGoogleSessionExpired();
                return;
              }
              shareErrorMsg =
                shareErr instanceof Error
                  ? shareErr.message
                  : 'Failed to share sheet or send Gmail invite.';
            }
          }

          onComplete();
          await loadSystemSheetsData(spreadsheet, activeUser);
          if (shareErrorMsg) {
            showToast(
              `User @${newUser.username} saved, but sharing failed: ${shareErrorMsg}`,
              'error'
            );
          } else if (shouldShare) {
            showToast(
              `Created @${newUser.username}, shared "${spreadsheet.title}", and emailed link to ${trimmedEmail}.`
            );
          } else {
            showToast(`Login user @${newUser.username} saved to ${USER_ACCOUNTS_SHEET_TITLE}.`);
          }
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleRequestUpdateUser = (
    input: {
      id: string;
      username: string;
      fullName: string;
      email: string;
      password?: string;
      role: UserRole;
      status: UserStatus;
      shareViaGmail: boolean;
    },
    onComplete: () => void
  ) => {
    if (!permissions.canManageUsers || !spreadsheet || !usersSheetTab || !googleToken) return;
    const previous = appUsers.find((u) => u.id === input.id);
    if (!previous || !previous.rowIndex) return;

    const trimmedEmail = input.email.trim().toLowerCase();
    const shouldShare = Boolean(input.shareViaGmail && trimmedEmail);
    const drivePermissionLabel = input.role === 'viewer' ? 'Viewer (Read-Only)' : 'Editor';

    const changes: Array<{ label: string; value: string }> = [];
    if (previous.fullName !== input.fullName.trim()) {
      changes.push({ label: 'Full Name', value: `${previous.fullName} → ${input.fullName.trim()}` });
    }
    if (previous.username !== input.username.trim()) {
      changes.push({ label: 'User ID', value: `@${previous.username} → @${input.username.trim()}` });
    }
    if (previous.email !== trimmedEmail) {
      changes.push({
        label: 'Email',
        value: `${previous.email || '—'} → ${trimmedEmail || '—'}`,
      });
    }
    if (previous.role !== input.role) {
      changes.push({
        label: 'Access Right',
        value: `${ROLE_LABELS[previous.role]} → ${ROLE_LABELS[input.role]}`,
      });
    }
    if (previous.status !== input.status) {
      changes.push({ label: 'Status', value: `${previous.status} → ${input.status}` });
    }
    if (input.password) {
      changes.push({ label: 'Password', value: 'Updated' });
    }
    if (shouldShare) {
      changes.push({
        label: 'Google Drive & Gmail',
        value: `Share as ${drivePermissionLabel} & send invite link to ${trimmedEmail}`,
      });
    }

    setConfirmDialog({
      isOpen: true,
      title: `Update "@${previous.username}" in ${USER_ACCOUNTS_SHEET_TITLE}?`,
      description: shouldShare
        ? `Updates Row ${previous.rowIndex} in "${spreadsheet.title} / ${usersSheetTab.title}", shares "${spreadsheet.title}" via Google Drive & Gmail, and logs all changes in ${AUDIT_LOGS_SHEET_TITLE}.`
        : `Updates Row ${previous.rowIndex} in "${spreadsheet.title} / ${usersSheetTab.title}" and records this change in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details:
        changes.length > 0
          ? changes
          : [{ label: 'Account', value: `@${previous.username} (No field changes)` }],
      confirmLabel: shouldShare ? 'Save & Share via Gmail' : 'Save User Changes',
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const updated = await buildUpdatedAppUser(previous, input);
          await updateUserAccountRow(
            googleToken,
            spreadsheet.spreadsheetId,
            previous.rowIndex!,
            updated,
            usersSheetTab.title
          );
          const changeSummary =
            changes.length > 0
              ? changes.map((c) => `${c.label}: ${c.value}`).join(' | ')
              : 'Updated user account.';
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'USER',
            previous.role !== updated.role ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
            `@${updated.username}`,
            changeSummary
          );

          let shareErrorMsg: string | null = null;
          if (shouldShare) {
            try {
              await executeShareSheetAndSendGmail({
                targetUser: updated,
                recipientEmail: trimmedEmail,
              });
            } catch (shareErr) {
              if (shareErr instanceof ShareApiError && shareErr.code === 'AUTH') {
                onGoogleSessionExpired();
                return;
              }
              shareErrorMsg =
                shareErr instanceof Error
                  ? shareErr.message
                  : 'Failed to share sheet or send Gmail invite.';
            }
          }

          onComplete();
          await loadSystemSheetsData(spreadsheet, activeUser);
          if (shareErrorMsg) {
            showToast(
              `Updated @${updated.username}, but sharing failed: ${shareErrorMsg}`,
              'error'
            );
          } else if (shouldShare) {
            showToast(
              `Updated @${updated.username} and emailed "${spreadsheet.title}" link to ${trimmedEmail}.`
            );
          } else {
            showToast(`Updated @${updated.username} in ${USER_ACCOUNTS_SHEET_TITLE}.`);
          }
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleRequestDeleteUser = (targetUser: AppUser) => {
    if (
      !permissions.canManageUsers ||
      !spreadsheet ||
      !usersSheetTab ||
      !targetUser.rowIndex ||
      !googleToken
    ) {
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: `Delete "@${targetUser.username}" from ${USER_ACCOUNTS_SHEET_TITLE}?`,
      description: `Permanently deletes Row ${targetUser.rowIndex} from "${spreadsheet.title} / ${usersSheetTab.title}" and logs this action in ${AUDIT_LOGS_SHEET_TITLE}.`,
      details: [
        { label: 'Full Name', value: targetUser.fullName },
        { label: 'User ID', value: `@${targetUser.username}` },
        { label: 'Access Right', value: ROLE_LABELS[targetUser.role] },
        { label: 'Sheet Row', value: String(targetUser.rowIndex) },
      ],
      confirmLabel: 'Delete User',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteUserAccountRow(
            googleToken,
            spreadsheet.spreadsheetId,
            usersSheetTab.sheetId,
            targetUser.rowIndex!
          );
          await appendConfirmedAuditToSheet(
            spreadsheet.spreadsheetId,
            auditSheetTab?.title ?? null,
            'USER',
            'USER_DELETED',
            `@${targetUser.username}`,
            `Deleted ${ROLE_LABELS[targetUser.role]} account (${targetUser.fullName}) from ${USER_ACCOUNTS_SHEET_TITLE}.`
          );
          await loadSystemSheetsData(spreadsheet, activeUser);
          showToast(`Deleted @${targetUser.username} from ${USER_ACCOUNTS_SHEET_TITLE}.`);
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  // --- CSV Export ---

  const handleExportCsv = (scope: 'all' | 'filtered') => {
    if (!spreadsheet || !activeSheet) return;
    const rowsToExport = scope === 'filtered' ? filteredRecords : records;
    downloadCsvFile(headers, rowsToExport, spreadsheet.title, activeSheet.title);
    setCsvMenuOpen(false);
    pushLocalPendingAudit(
      'EXPORT',
      'CSV_EXPORTED',
      `${spreadsheet.title} / ${activeSheet.title}`,
      `Exported ${rowsToExport.length} ${scope === 'filtered' ? 'filtered' : 'total'} records to CSV.`
    );
    showToast('CSV file downloaded successfully.');
  };

  const handleExportAuditCsv = (filteredLogs: AuditLogEntry[]) => {
    exportAuditLogsCsv(filteredLogs, spreadsheet?.title || 'People_Data');
    pushLocalPendingAudit(
      'EXPORT',
      'AUDIT_LOG_EXPORTED',
      `${spreadsheet?.title || 'People_Data'} / ${AUDIT_LOGS_SHEET_TITLE}`,
      `Exported ${filteredLogs.length} audit log entries to CSV.`
    );
    showToast('Audit logs exported to CSV.');
  };

  const handleRequestSyncPendingLogs = () => {
    if (!spreadsheet || !auditSheetTab || !googleToken) return;
    const pending = auditLogs.filter((l) => !l.syncedToSheet);
    if (pending.length === 0) return;

    setConfirmDialog({
      isOpen: true,
      title: `Save ${pending.length} pending log(s) to ${AUDIT_LOGS_SHEET_TITLE}?`,
      description: `Appends all unsynced session and export events into "${spreadsheet.title} / ${auditSheetTab.title}".`,
      details: pending.slice(0, 6).map((p) => ({
        label: p.action,
        value: `@${p.actorUsername} · ${p.target}`,
      })),
      confirmLabel: `Save (${pending.length}) to Sheet`,
      cancelLabel: 'Cancel',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await appendAuditLogRows(
            googleToken,
            spreadsheet.spreadsheetId,
            pending,
            auditSheetTab.title
          );
          setAuditLogs((prev) => prev.map((l) => ({ ...l, syncedToSheet: true })));
          showToast(`Saved ${pending.length} log entries to ${AUDIT_LOGS_SHEET_TITLE}.`);
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  const handleRequestClearLogs = () => {
    if (activeUser.role !== 'admin' || !permissions.canViewAllAuditLogs) {
      showToast('Permission denied. Only Admin Users can clear audit logs.', 'error');
      return;
    }
    if (auditLogs.length === 0) return;

    const totalCount = auditLogs.length;
    const savedCount = auditLogs.filter((l) => l.syncedToSheet).length;

    setConfirmDialog({
      isOpen: true,
      title: `Permanently clear all ${totalCount} audit log(s)?`,
      description:
        spreadsheet && auditSheetTab
          ? `Clears all rows below Row 1 in "${spreadsheet.title} / ${auditSheetTab.title}" and clears the current session log list. Column headers will remain intact.`
          : 'Clears all local audit log entries from this session.',
      details: [
        ...(spreadsheet
          ? [
              {
                label: 'Target Sheet',
                value: `${spreadsheet.title} / ${auditSheetTab?.title || AUDIT_LOGS_SHEET_TITLE}`,
              },
            ]
          : []),
        { label: 'Total Events to Clear', value: String(totalCount) },
        { label: 'Saved Sheet Rows', value: String(savedCount) },
      ],
      confirmLabel: 'Clear All Logs',
      cancelLabel: 'Cancel',
      variant: 'danger',
      onConfirm: async () => {
        try {
          if (spreadsheet && auditSheetTab && googleToken) {
            await clearAuditLogsSheet(
              googleToken,
              spreadsheet.spreadsheetId,
              auditSheetTab.title
            );
          }
          setAuditLogs([]);
          auditLogsRef.current = [];
          showToast(
            spreadsheet && auditSheetTab
              ? `Cleared all audit logs from ${auditSheetTab.title}.`
              : 'Audit logs cleared.'
          );
        } catch (err) {
          handleApiError(err, 'sheet');
        }
      },
    });
  };

  // --- Switch Login User ---

  const handleUserLoginSuccess = (loggedInUser: AppUser) => {
    const previousUsername = activeUser.username;
    onSetActiveUser(loggedInUser);
    setSwitchUserOpen(false);
    if (!getRolePermissions(loggedInUser.role).canManageUsers && section === 'users') {
      setSection('records');
    }
    pushLocalPendingAudit(
      'AUTH',
      'USER_SWITCHED',
      `@${loggedInUser.username}`,
      previousUsername !== loggedInUser.username
        ? `Switched session from @${previousUsername} to @${loggedInUser.username} (${ROLE_LABELS[loggedInUser.role]}).`
        : `Re-authenticated as @${loggedInUser.username} (${ROLE_LABELS[loggedInUser.role]}).`,
      'SUCCESS',
      {
        username: loggedInUser.username,
        fullName: loggedInUser.fullName,
        role: loggedInUser.role,
      }
    );
    showToast(`Signed in as ${loggedInUser.fullName} (${ROLE_LABELS[loggedInUser.role]}).`);
  };

  const handleUserLoginFailure = (attemptedUsername: string, reason: string) => {
    pushLocalPendingAudit(
      'AUTH',
      'USER_LOGIN_FAILED',
      attemptedUsername,
      `Login failed for "${attemptedUsername}": ${reason}.`,
      'FAILED'
    );
  };

  const handleToggleSort = (column: string) => {
    setSort((prev) => {
      if (!prev || prev.column !== column) return { column, direction: 'asc' };
      if (prev.direction === 'asc') return { column, direction: 'desc' };
      return null;
    });
  };

  const handleToggleSelectRow = (rowIndex: number) => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleToggleSelectAllPage = (pageRowIndices: number[]) => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      const allSelected = pageRowIndices.every((idx) => next.has(idx));
      if (allSelected) {
        pageRowIndices.forEach((idx) => next.delete(idx));
      } else {
        pageRowIndices.forEach((idx) => next.add(idx));
      }
      return next;
    });
  };

  const toggleColumnVisibility = (header: string) => {
    setHiddenColumns((prev) => {
      const next = new Set(prev);
      if (next.has(header)) {
        next.delete(header);
      } else if (headers.length - next.size > 1) {
        next.add(header);
      }
      return next;
    });
  };

  const hasActiveSearch = Boolean(searchQuery.trim()) || issueFilter === 'issues';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (264px desktop, drawer on mobile) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-[264px] bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Wordmark */}
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 truncate">
              SheetLedger
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sidebar Scroll Content */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
          {/* Primary Workspace Navigation */}
          <div>
            <p className="px-2 text-xs font-semibold text-slate-500 mb-2">
              Workspace
            </p>
            <nav className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setSection('records');
                  setSidebarOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-lg text-left text-sm flex items-center gap-2.5 transition-colors ${
                  section === 'records'
                    ? 'bg-emerald-50 text-emerald-900 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Table2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Records</span>
              </button>

              {permissions.canManageUsers && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('users');
                    setSidebarOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-left text-sm flex items-center justify-between gap-2 transition-colors ${
                    section === 'users'
                      ? 'bg-emerald-50 text-emerald-900 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">Users &amp; Rights</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {appUsers.length}
                  </span>
                </button>
              )}

              {activeUser.role !== 'viewer' && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('audit');
                    setSidebarOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-left text-sm flex items-center justify-between gap-2 transition-colors ${
                    section === 'audit'
                      ? 'bg-emerald-50 text-emerald-900 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">Audit Logs</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {visibleAuditLogs.length}
                  </span>
                </button>
              )}
            </nav>
          </div>

          {/* Connected Spreadsheet Controls (hidden for View & Search User role) */}
          {activeUser.role !== 'viewer' &&
            (spreadsheet ? (
              <>
                <div className="pt-4 border-t border-slate-200">
                  <p className="px-2 text-xs font-semibold text-slate-500 mb-2">
                    Google Spreadsheet
                  </p>
                  <div className="px-2">
                    <p className="text-sm font-semibold text-slate-900 break-words">
                      {spreadsheet.title}
                    </p>
                    <div className="mt-3 flex flex-col gap-1.5">
                      <a
                        href={spreadsheet.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 hover:text-emerald-800 py-1"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Open in Google Sheets</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          skipAutoOpenRef.current = true;
                          setSpreadsheet(null);
                          setActiveSheet(null);
                          setHeaders([]);
                          setRecords([]);
                          setAuditLogs((prev) => prev.filter((l) => !l.syncedToSheet));
                          setSheetError(null);
                          setSection('records');
                          setSidebarOpen(false);
                        }}
                        className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 hover:text-slate-900 py-1 text-left"
                      >
                        <FolderSync className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Switch Sheet</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Data Sheet Tabs (System sheets User_Accounts & Audit_Logs managed in dedicated sections) */}
                <div className="pt-4 border-t border-slate-200">
                  <p className="px-2 text-xs font-semibold text-slate-500 mb-2">
                    Data Sheet Tabs
                  </p>
                  <nav className="space-y-1">
                    {dataSheetTabs.map((tab) => {
                      const isActive = section === 'records' && activeSheet?.sheetId === tab.sheetId;
                      return (
                        <button
                          key={tab.sheetId}
                          type="button"
                          onClick={() => handleSelectTab(tab)}
                          className={`w-full px-2.5 py-2 rounded-lg text-left text-sm transition-colors truncate ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-900 font-semibold'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {tab.title}
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {/* Active Columns List */}
                <div className="pt-4 border-t border-slate-200">
                  <div className="px-2 flex items-center justify-between gap-2 mb-2">
                    <p className="text-xs font-semibold text-slate-500">
                      Columns ({headers.length})
                    </p>
                    {headers.length > 0 && permissions.canAddColumn && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddColumnOpen(true);
                          setSidebarOpen(false);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                  {headers.length > 0 ? (
                    <ul className="px-2 space-y-1 max-h-44 overflow-y-auto">
                      {headers.map((h, i) => (
                        <li
                          key={h}
                          className="flex items-center justify-between gap-2 py-1 text-xs text-slate-700"
                        >
                          <span className="truncate">{getColumnDisplayLabel(h)}</span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">
                            {String(i + 1).padStart(2, '0')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-2 text-xs text-slate-400">—</p>
                  )}
                </div>
              </>
            ) : (
              <div className="pt-4 border-t border-slate-200">
                <p className="px-2 text-xs font-semibold text-slate-500 mb-2">
                  Recent Spreadsheets
                </p>
                {!googleToken ? (
                  <p className="px-2 text-xs text-slate-500 leading-relaxed">
                    Connect Google Sheets to open recent spreadsheets.
                  </p>
                ) : recentSheets.length === 0 ? (
                  <p className="px-2 text-xs text-slate-500 leading-relaxed">
                    No spreadsheets opened in this browser yet.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {recentSheets.map((item) => (
                      <button
                        key={item.spreadsheetId}
                        type="button"
                        onClick={() => {
                          setSidebarOpen(false);
                          handleConnectSpreadsheet(item.spreadsheetId);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 hover:bg-slate-100 truncate transition-colors"
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
        </div>

        {/* Bottom Active App User & Google Connection Controls */}
        <div className="p-4 border-t border-slate-200 space-y-3 shrink-0 bg-slate-50/70">
          <div className="space-y-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {activeUser.fullName}
              </p>
              <p className="text-[11px] text-slate-500 truncate flex items-center gap-1 mt-0.5">
                <Shield className="h-3 w-3 text-emerald-700 shrink-0" aria-hidden="true" />
                <span className="truncate">{ROLE_LABELS[activeUser.role]}</span>
              </p>
              <p className="text-[11px] font-mono text-slate-400 truncate">
                @{activeUser.username}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  setSwitchUserOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Switch</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  setSidebarOpen(false);
                  if (spreadsheet && auditSheetTab && googleToken) {
                    const logoutEntry = buildEntry(
                      'AUTH',
                      'USER_LOGOUT',
                      `@${activeUser.username}`,
                      `Signed out of workspace (@${activeUser.username}).`,
                      'SUCCESS',
                      true
                    );
                    try {
                      await appendAuditLogRows(
                        googleToken,
                        spreadsheet.spreadsheetId,
                        [logoutEntry],
                        auditSheetTab.title
                      );
                      onLogoutAppUser(undefined, { skipLog: true });
                      return;
                    } catch {
                      // Fall back to queueing logout event if direct write fails
                    }
                  }
                  onLogoutAppUser();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-300 rounded-md hover:bg-red-50 hover:border-red-200 transition-colors whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
            {googleUser && googleToken ? (
              <>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500 truncate">
                    Google: {googleUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onDisconnectGoogle}
                  className="text-[11px] font-medium text-slate-500 hover:text-red-600 whitespace-nowrap shrink-0"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onConnectGoogle}
                disabled={isConnectingGoogle}
                className="w-full py-1.5 px-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {isConnectingGoogle ? 'Connecting Google...' : 'Connect Google Sheets'}
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1-2 primary actions on right */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() => setSection('records')}
                className="font-display font-semibold text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                SheetLedger
              </button>

              {spreadsheet && (
                <>
                  <span className="text-slate-300 shrink-0" aria-hidden="true">/</span>
                  <span className="font-medium text-slate-900 truncate max-w-[160px] sm:max-w-[240px]">
                    {spreadsheet.title}
                  </span>
                </>
              )}

              {section === 'users' && (
                <>
                  <span className="text-slate-300 shrink-0" aria-hidden="true">/</span>
                  <span className="text-slate-600 truncate">{USER_ACCOUNTS_SHEET_TITLE}</span>
                </>
              )}

              {section === 'audit' && (
                <>
                  <span className="text-slate-300 shrink-0" aria-hidden="true">/</span>
                  <span className="text-slate-600 truncate">{AUDIT_LOGS_SHEET_TITLE}</span>
                </>
              )}

              {section === 'records' && activeSheet && (
                <>
                  <span className="text-slate-300 shrink-0 hidden sm:inline" aria-hidden="true">
                    /
                  </span>
                  <span className="text-slate-500 truncate max-w-[120px] hidden sm:inline">
                    {activeSheet.title}
                  </span>
                </>
              )}
            </nav>
          </div>

          {section === 'records' && spreadsheet && activeSheet && headers.length > 0 && (
            <div className="flex items-center gap-2.5 shrink-0">
              {/* CSV Export dropdown */}
              <div className="relative" ref={csvMenuRef}>
                <button
                  type="button"
                  onClick={() => setCsvMenuOpen((prev) => !prev)}
                  disabled={records.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Download className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Export CSV</span>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>

                {csvMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30">
                    <button
                      type="button"
                      onClick={() => handleExportCsv('all')}
                      className="w-full px-3.5 py-2.5 text-left text-xs text-slate-800 hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <span>Export All Records (CSV)</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {records.length}
                      </span>
                    </button>
                    {hasActiveSearch && (
                      <button
                        type="button"
                        onClick={() => handleExportCsv('filtered')}
                        disabled={filteredRecords.length === 0}
                        className="w-full px-3.5 py-2.5 text-left text-xs text-slate-800 hover:bg-slate-50 flex items-center justify-between gap-2 disabled:opacity-50"
                      >
                        <span>Export Filtered Results (CSV)</span>
                        <span className="font-mono tabular-nums text-emerald-700">
                          {filteredRecords.length}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Primary CTA: Add Record (Edit & Admin Users only) */}
              {permissions.canCreateRecord && (
                <button
                  type="button"
                  onClick={() =>
                    setRecordModal({ isOpen: true, mode: 'add', record: null })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Add Record</span>
                </button>
              )}
            </div>
          )}
        </header>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0">
          {section === 'users' && permissions.canManageUsers && activeUser ? (
            <UserManagementView
              spreadsheetId={spreadsheet?.spreadsheetId ?? null}
              spreadsheetTitle={spreadsheet?.title ?? null}
              spreadsheetUrl={spreadsheet?.spreadsheetUrl ?? null}
              hasSystemSheets={hasSystemSheets}
              users={appUsers}
              activeUser={activeUser}
              isLoading={isLoadingSystemData}
              onRefresh={handleRefreshAll}
              onRequestInitSystemSheets={handleRequestInitSystemSheets}
              onRequestCreateUser={handleRequestCreateUser}
              onRequestUpdateUser={handleRequestUpdateUser}
              onRequestDeleteUser={handleRequestDeleteUser}
              onRequestShareUserSheet={handleRequestShareUserSheet}
              onRequestSyncPhotoAccess={handleRequestSyncPhotoAccess}
            />
          ) : section === 'audit' && activeUser.role !== 'viewer' ? (
            <AuditLogView
              spreadsheetTitle={spreadsheet?.title ?? null}
              hasSystemSheets={hasSystemSheets}
              logs={visibleAuditLogs}
              pendingCount={pendingAuditCount}
              isAdmin={permissions.canViewAllAuditLogs}
              isLoading={isLoadingSystemData}
              onRefresh={handleRefreshAll}
              onRequestInitSystemSheets={handleRequestInitSystemSheets}
              onExportCsv={handleExportAuditCsv}
              onRequestSyncPendingLogs={handleRequestSyncPendingLogs}
              onRequestClearLogs={handleRequestClearLogs}
            />
          ) : !googleToken || !googleUser ? (
            activeUser.role === 'viewer' ? (
              <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums text-slate-700 font-medium">
                      People_Data · Records
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600">
                      {ROLE_LABELS[activeUser.role]} (Read-Only)
                    </span>
                  </div>
                </div>

                {/* Search bar preview in Records Form */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 opacity-60 pointer-events-none select-none">
                  <div className="relative flex-1 min-w-0">
                    <Search
                      className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      disabled
                      placeholder="Search by name, phone, NRC/Passport, father name, address..."
                      className="w-full h-10 pl-10 pr-4 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
                    />
                  </div>
                </div>

                {/* Records Form table shell with single-click Google load action */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto border-b border-slate-200 bg-slate-50">
                    <div className="px-4 py-3 flex items-center gap-8 text-xs font-semibold text-slate-500 whitespace-nowrap">
                      {DEFAULT_BASE_COLUMNS.slice(0, 8).map((col) => (
                        <span key={col}>{getColumnDisplayLabel(col)}</span>
                      ))}
                    </div>
                  </div>
                  <div className="px-6 py-12 text-center space-y-4">
                    <p className="font-display text-base font-semibold text-slate-900">
                      Load Live Records from People_Data
                    </p>
                    <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                      Signed in as <span className="font-semibold text-slate-900">{activeUser.fullName}</span>. Click below to authorize your shared Google account and display live records.
                    </p>
                    {googleAuthNotice && (
                      <div
                        role="alert"
                        className="max-w-lg mx-auto flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 text-left"
                      >
                        <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{googleAuthNotice}</span>
                      </div>
                    )}
                    <div className="flex justify-center pt-1">
                      <GoogleSignInButton
                        onClick={onConnectGoogle}
                        isLoading={isConnectingGoogle}
                        label="Load People_Data Records"
                        loadingLabel="Loading People_Data..."
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14">
                <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                      <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Connect Google Sheets</span>
                    </div>
                    <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900">
                      Connect Google to Open Main Form
                    </h1>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      Signed in as <span className="font-semibold text-slate-900">{activeUser.fullName}</span> ({ROLE_LABELS[activeUser.role]}).{' '}
                      {defaultSpreadsheetId
                        ? 'Authorize your shared Google account once to open People_Data directly into the Main Form.'
                        : `Authorize Google Sheets to open or create your People_Data spreadsheet (${USER_ACCOUNTS_SHEET_TITLE} & ${AUDIT_LOGS_SHEET_TITLE}).`}
                    </p>
                  </div>

                  {googleAuthNotice && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
                    >
                      <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{googleAuthNotice}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-4">
                    <GoogleSignInButton
                      onClick={onConnectGoogle}
                      isLoading={isConnectingGoogle}
                      label={defaultSpreadsheetId ? 'Connect Google & Open Form' : 'Connect with Google'}
                      loadingLabel="Connecting to Google..."
                    />
                  </div>

                  <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
                    Google OAuth tokens are kept strictly in browser memory for this session. Every spreadsheet edit, share, or deletion requires your explicit confirmation.
                  </div>
                </div>
              </div>
            )
          ) : isAutoOpeningSheet && !spreadsheet ? (
            <div className="max-w-xl mx-auto px-4 sm:px-6 py-20 text-center space-y-3">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-700 mx-auto" aria-hidden="true" />
              <p className="font-display text-base font-semibold text-slate-900">
                Opening People_Data Main Form...
              </p>
              <p className="text-xs text-slate-500">
                Loading records and verifying your account permissions from Google Sheets.
              </p>
            </div>
          ) : !spreadsheet ? (
            <SpreadsheetConnectView
              canCreateSpreadsheet={permissions.canCreateSpreadsheet}
              recentSheets={recentSheets}
              onCreateSpreadsheet={handleCreateSpreadsheet}
              onConnectSpreadsheet={handleConnectSpreadsheet}
              onRemoveRecent={handleRemoveRecent}
              error={connectError}
              onClearError={() => setConnectError(null)}
            />
          ) : (
            <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 space-y-4">
              {/* System Sheets Setup Banner when opening an existing spreadsheet without User_Accounts / Audit_Logs */}
              {!hasSystemSheets && permissions.canManageUsers && (
                <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-semibold text-slate-900">
                      Setup required for {spreadsheet.title}:
                    </span>{' '}
                    Add <span className="font-mono">{USER_ACCOUNTS_SHEET_TITLE}</span> and{' '}
                    <span className="font-mono">{AUDIT_LOGS_SHEET_TITLE}</span> sheets to store login users, roles, and action logs inside this spreadsheet.
                  </div>
                  <button
                    type="button"
                    onClick={handleRequestInitSystemSheets}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Initialize User &amp; Audit Sheets</span>
                  </button>
                </div>
              )}

              {/* Quiet unboxed metadata line */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono tabular-nums text-slate-700 font-medium">
                    {records.length} records
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {headers.length} columns
                  </span>
                  {activeUser && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600">
                        {ROLE_LABELS[activeUser.role]}
                        {!permissions.canEditRecord ? ' (Read-Only)' : ''}
                      </span>
                    </>
                  )}
                  {validationMap.size > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 font-medium font-mono tabular-nums">
                        {validationMap.size} Needs Review
                      </span>
                    </>
                  )}
                  {lastSyncedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {lastSyncedAt.toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {permissions.canDeleteRecord && selectedRows.size > 0 && (
                    <button
                      type="button"
                      onClick={handleRequestBulkDelete}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Delete Selected ({selectedRows.size})</span>
                    </button>
                  )}

                  {headers.length > 0 && permissions.canAddColumn && (
                    <button
                      type="button"
                      onClick={() => setAddColumnOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Columns3 className="h-3.5 w-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                      <span>Add Column</span>
                    </button>
                  )}

                  {headers.length > 0 && (
                    <div className="relative" ref={colMenuRef}>
                      <button
                        type="button"
                        onClick={() => setColumnMenuOpen((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                        <span>
                          {visibleHeaders.length}/{headers.length}
                        </span>
                      </button>

                      {columnMenuOpen && (
                        <div className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-30">
                          <div className="px-2 py-1.5 flex items-center justify-between border-b border-slate-100 mb-1">
                            <span className="text-xs font-semibold text-slate-700">
                              Visible Columns
                            </span>
                            {hiddenColumns.size > 0 && (
                              <button
                                type="button"
                                onClick={() => setHiddenColumns(new Set())}
                                className="text-[11px] font-medium text-emerald-700 hover:underline"
                              >
                                Show All
                              </button>
                            )}
                          </div>
                          <div className="max-h-60 overflow-y-auto space-y-0.5">
                            {headers.map((h) => {
                              const checked = !hiddenColumns.has(h);
                              return (
                                <label
                                  key={h}
                                  className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 rounded-md cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleColumnVisibility(h)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
                                  />
                                  <span className="truncate">{getColumnDisplayLabel(h)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleRefreshAll}
                    disabled={isLoadingData}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-slate-500 shrink-0 ${
                        isLoadingData ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>
                </div>
              </div>

              {/* Search & Filter Bar */}
              {headers.length > 0 && (
                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
                  <div className="relative flex-1 min-w-0">
                    <Search
                      className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by name, phone, NRC/Passport, father name, address..."
                      className="w-full h-10 pl-10 pr-9 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                        aria-label="Clear search"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={searchColumn}
                      onChange={(e) => setSearchColumn(e.target.value)}
                      aria-label="Search column scope"
                      className="h-10 px-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg text-slate-700 focus:border-emerald-700 focus:outline-none"
                    >
                      <option value="ALL">All Columns</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {getColumnDisplayLabel(h)}
                        </option>
                      ))}
                    </select>

                    <div
                      className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg"
                      role="group"
                      aria-label="Validation filter"
                    >
                      <button
                        type="button"
                        onClick={() => setIssueFilter('all')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          issueFilter === 'all'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        All Records
                      </button>
                      <button
                        type="button"
                        onClick={() => setIssueFilter('issues')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          issueFilter === 'issues'
                            ? 'bg-white text-amber-800 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Needs Review
                        {validationMap.size > 0 && (
                          <span className="ml-1.5 font-mono tabular-nums">
                            ({validationMap.size})
                          </span>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* API Error Banner with Retry */}
              {sheetError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
                    <span>{sheetError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRefreshAll}
                    className="px-3 py-1.5 text-xs font-semibold text-red-800 bg-white border border-red-200 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* Main Data Table */}
              <RecordTable
                headers={headers}
                visibleHeaders={visibleHeaders}
                records={paginatedRecords}
                totalFilteredCount={filteredRecords.length}
                totalSheetCount={records.length}
                page={page}
                pageSize={pageSize}
                sort={sort}
                selectedRows={selectedRows}
                validationMap={validationMap}
                permissions={permissions}
                isLoading={isLoadingData}
                hasActiveSearch={hasActiveSearch}
                onToggleSort={handleToggleSort}
                onToggleSelectRow={handleToggleSelectRow}
                onToggleSelectAllPage={handleToggleSelectAllPage}
                onEditRecord={(rec) =>
                  setRecordModal({ isOpen: true, mode: 'edit', record: rec })
                }
                onDeleteRecord={handleRequestDeleteRecord}
                onViewDocument={handleViewDocument}
                onAddFirstRecord={() =>
                  setRecordModal({ isOpen: true, mode: 'add', record: null })
                }
                onInitializeHeaders={requestInitializeHeaders}
                onClearSearch={() => {
                  setSearchQuery('');
                  setSearchColumn('ALL');
                  setIssueFilter('all');
                }}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          )}
        </main>
      </div>

      {/* Add / Edit Record Drawer */}
      <RecordFormModal
        isOpen={recordModal.isOpen}
        mode={recordModal.mode}
        headers={headers}
        records={records}
        editingRecord={recordModal.record}
        googleToken={googleToken}
        onClose={() => setRecordModal({ isOpen: false, mode: 'add', record: null })}
        onRequestSave={handleRequestSaveRecord}
      />

      {/* Identity Document Preview Lightbox (NRC Front, NRC Back, Passport) */}
      <DocumentPreviewModal
        isOpen={docPreview.isOpen}
        recordLabel={docPreview.recordLabel}
        documents={docPreview.documents}
        initialDocType={docPreview.initialDocType}
        googleToken={googleToken}
        onClose={() =>
          setDocPreview((prev) => ({
            ...prev,
            isOpen: false,
          }))
        }
      />

      {/* Add Dynamic Column Modal */}
      <AddColumnModal
        isOpen={addColumnOpen}
        existingHeaders={headers}
        onClose={() => setAddColumnOpen(false)}
        onRequestAddColumn={handleRequestAddColumn}
      />

      {/* Switch Login User Modal */}
      <UserLoginModal
        isOpen={switchUserOpen}
        isLockScreen={false}
        users={appUsers}
        activeUser={activeUser}
        onClose={() => setSwitchUserOpen(false)}
        onLoginSuccess={handleUserLoginSuccess}
        onLoginFailure={handleUserLoginFailure}
      />

      {/* Mandatory Explicit User Confirmation Modal */}
      <ConfirmDialog
        dialog={confirmDialog}
        onClose={() => setConfirmDialog(null)}
        processingLabel="Working..."
      />

      {/* Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-slate-900 border-slate-800 text-white'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 opacity-70 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
