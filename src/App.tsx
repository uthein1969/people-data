import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { AppUser, AuditLogEntry, USER_ACCOUNTS_SHEET_TITLE } from './types';
import {
  clearAccessToken,
  formatGoogleAuthError,
  googleSignIn,
  initAuth,
  logout,
} from './lib/auth';
import {
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  readUserAccountsSheet,
} from './lib/sheetsApi';
import { findPeopleDataSpreadsheetId } from './lib/driveFilesApi';
import { ensureInitialLoginUsers, ROLE_LABELS, syncUsersCache } from './lib/users';
import { createAuditEntry } from './lib/auditLog';
import { LoginScreen } from './components/LoginScreen';
import { WorkspaceView } from './components/WorkspaceView';

const DEFAULT_SHEET_STORAGE_KEY = 'sheetledger_default_sheet_id_v1';

function readInitialDefaultSpreadsheet(): { id: string | null; fromUrl: boolean } {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawParam = params.get('sheet') || params.get('spreadsheetId') || '';
    const extracted = rawParam ? extractSpreadsheetId(rawParam) : null;
    if (extracted) {
      localStorage.setItem(DEFAULT_SHEET_STORAGE_KEY, extracted);
      return { id: extracted, fromUrl: true };
    }
    const stored = localStorage.getItem(DEFAULT_SHEET_STORAGE_KEY);
    return { id: stored || null, fromUrl: false };
  } catch {
    return { id: null, fromUrl: false };
  }
}

export default function App() {
  const [initialSheet] = useState(() => readInitialDefaultSpreadsheet());
  const [defaultSpreadsheetId, setDefaultSpreadsheetId] = useState<string | null>(initialSheet.id);

  // Primary App User Login Gate (User ID + Password)
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [appUsers, setAppUsers] = useState<AppUser[]>([]);
  const [activeAppUser, setActiveAppUser] = useState<AppUser | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [pendingAuthLogs, setPendingAuthLogs] = useState<AuditLogEntry[]>([]);

  // Google Workspace OAuth Session (strictly in-memory access token)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [isSyncingDirectory, setIsSyncingDirectory] = useState(false);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);

  const handleSetDefaultSpreadsheetId = useCallback((spreadsheetId: string | null) => {
    setDefaultSpreadsheetId(spreadsheetId);
    try {
      if (spreadsheetId) {
        localStorage.setItem(DEFAULT_SHEET_STORAGE_KEY, spreadsheetId);
      } else {
        localStorage.removeItem(DEFAULT_SHEET_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  // Load cached People_Data users or seed initial bootstrap admin
  useEffect(() => {
    let mounted = true;
    ensureInitialLoginUsers()
      .then((users) => {
        if (!mounted) return;
        setAppUsers(users);
        setIsLoadingUsers(false);
      })
      .catch(() => {
        if (!mounted) return;
        setIsLoadingUsers(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Observe Firebase Google Auth state (in-memory token only)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setGoogleToken(accessToken);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
      }
    );
    return unsubscribe;
  }, []);

  const handleSetAppUsers = useCallback((nextUsers: AppUser[]) => {
    setAppUsers(nextUsers);
    if (nextUsers.length > 0) {
      syncUsersCache(nextUsers);
    }
  }, []);

  const handleConnectGoogle = useCallback(
    async (
      loginHint?: string
    ): Promise<{
      user: User;
      accessToken: string;
    } | null> => {
      setIsConnectingGoogle(true);
      setGoogleAuthNotice(null);
      try {
        const result = await googleSignIn(loginHint);
        if (result) {
          setGoogleUser(result.user);
          setGoogleToken(result.accessToken);
          return result;
        }
        return null;
      } catch (err) {
        console.error('Google Sign-In failed:', err);
        setGoogleAuthNotice(formatGoogleAuthError(err));
        return null;
      } finally {
        setIsConnectingGoogle(false);
      }
    },
    []
  );

  const handleAppLoginSuccess = useCallback(
    async (loggedInUser: AppUser) => {
      // For View & Search Users (or when a People_Data sheet is already known),
      // connect Google right during the Sign In gesture so the Records Form opens directly.
      if (!googleToken && (loggedInUser.role === 'viewer' || defaultSpreadsheetId)) {
        await handleConnectGoogle(loggedInUser.email || undefined);
      }

      setActiveAppUser(loggedInUser);
      setLoginNotice(null);
      const loginEntry = createAuditEntry({
        actorUsername: loggedInUser.username,
        actorName: loggedInUser.fullName,
        actorRole: loggedInUser.role,
        category: 'AUTH',
        action: 'USER_LOGIN',
        target: `@${loggedInUser.username}`,
        details: `Signed in via login form as @${loggedInUser.username} (${ROLE_LABELS[loggedInUser.role]}).`,
        status: 'SUCCESS',
        syncedToSheet: false,
      });
      setPendingAuthLogs((prev) => [loginEntry, ...prev]);
    },
    [googleToken, defaultSpreadsheetId, handleConnectGoogle]
  );

  const handleAppLoginFailure = useCallback((attemptedUserId: string, reason: string) => {
    const failEntry = createAuditEntry({
      actorUsername: attemptedUserId || 'unknown',
      actorName: attemptedUserId || 'Unknown User',
      actorRole: 'system',
      category: 'AUTH',
      action: 'USER_LOGIN_FAILED',
      target: attemptedUserId || 'unknown',
      details: `Login form authentication failed for "${attemptedUserId}": ${reason}.`,
      status: 'FAILED',
      syncedToSheet: false,
    });
    setPendingAuthLogs((prev) => [failEntry, ...prev]);
  }, []);

  const handleLogoutAppUser = useCallback(
    (notice?: string, options?: { skipLog?: boolean }) => {
      if (activeAppUser && !options?.skipLog) {
        const logoutEntry = createAuditEntry({
          actorUsername: activeAppUser.username,
          actorName: activeAppUser.fullName,
          actorRole: activeAppUser.role,
          category: 'AUTH',
          action: 'USER_LOGOUT',
          target: `@${activeAppUser.username}`,
          details: notice
            ? `Session ended: ${notice}`
            : `Signed out of workspace (@${activeAppUser.username}).`,
          status: 'SUCCESS',
          syncedToSheet: false,
        });
        setPendingAuthLogs((prev) => [logoutEntry, ...prev]);
      }
      setActiveAppUser(null);
      setLoginNotice(notice ?? null);
    },
    [activeAppUser]
  );

  const handleConsumePendingAuthLogs = useCallback(() => {
    setPendingAuthLogs([]);
  }, []);

  const handleConnectGoogleAndSyncOnLogin = useCallback(async () => {
    const result = await handleConnectGoogle();
    if (!result) return;

    setIsSyncingDirectory(true);
    try {
      let targetSheetId = defaultSpreadsheetId;
      if (!targetSheetId) {
        targetSheetId = await findPeopleDataSpreadsheetId(result.accessToken);
        if (targetSheetId) {
          handleSetDefaultSpreadsheetId(targetSheetId);
        }
      }
      if (!targetSheetId) return;

      const meta = await getSpreadsheetMetadata(result.accessToken, targetSheetId);
      const uTab = meta.sheets.find(
        (s) => s.title.toLowerCase() === USER_ACCOUNTS_SHEET_TITLE.toLowerCase()
      );
      if (uTab) {
        const sheetUsers = await readUserAccountsSheet(
          result.accessToken,
          targetSheetId,
          uTab.title
        );
        if (sheetUsers.length > 0) {
          handleSetAppUsers(sheetUsers);
        }
      }
    } catch (err) {
      console.error('Could not sync User_Accounts from shared spreadsheet:', err);
      setGoogleAuthNotice(
        'Connected to Google, but could not access People_Data. Verify your Google account has been shared on People_Data.'
      );
    } finally {
      setIsSyncingDirectory(false);
    }
  }, [
    handleConnectGoogle,
    defaultSpreadsheetId,
    handleSetDefaultSpreadsheetId,
    handleSetAppUsers,
  ]);

  const handleDisconnectGoogle = useCallback(async () => {
    await logout();
    setGoogleUser(null);
    setGoogleToken(null);
    setGoogleAuthNotice(null);
  }, []);

  const handleGoogleSessionExpired = useCallback(() => {
    clearAccessToken();
    setGoogleToken(null);
    setGoogleAuthNotice('Your Google Sheets session expired. Please reconnect Google Sheets.');
  }, []);

  if (isLoadingUsers) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-700" aria-hidden="true" />
        <p className="text-sm font-medium">Loading SheetLedger...</p>
      </div>
    );
  }

  // First Gate: User ID + Password Login Form
  if (!activeAppUser) {
    return (
      <LoginScreen
        users={appUsers}
        notice={loginNotice}
        defaultSpreadsheetId={defaultSpreadsheetId}
        openedViaShareLink={initialSheet.fromUrl}
        googleEmail={googleUser && googleToken ? googleUser.email : null}
        isConnectingGoogle={isConnectingGoogle}
        isSyncingDirectory={isSyncingDirectory}
        googleAuthNotice={googleAuthNotice}
        onConnectGoogleAndSync={handleConnectGoogleAndSyncOnLogin}
        onLoginSuccess={handleAppLoginSuccess}
        onLoginFailure={handleAppLoginFailure}
      />
    );
  }

  // Main Workspace (only visible after valid User ID & Password login)
  return (
    <WorkspaceView
      activeUser={activeAppUser}
      appUsers={appUsers}
      defaultSpreadsheetId={defaultSpreadsheetId}
      onSetDefaultSpreadsheetId={handleSetDefaultSpreadsheetId}
      onSetAppUsers={handleSetAppUsers}
      onSetActiveUser={setActiveAppUser}
      onLogoutAppUser={handleLogoutAppUser}
      pendingAuthLogs={pendingAuthLogs}
      onConsumePendingAuthLogs={handleConsumePendingAuthLogs}
      googleUser={googleUser}
      googleToken={googleToken}
      isConnectingGoogle={isConnectingGoogle}
      googleAuthNotice={googleAuthNotice}
      onConnectGoogle={async () => {
        await handleConnectGoogle(activeAppUser.email || undefined);
      }}
      onDisconnectGoogle={handleDisconnectGoogle}
      onGoogleSessionExpired={handleGoogleSessionExpired}
    />
  );
}
