import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { AppUser, AuditLogEntry } from './types';
import { clearAccessToken, googleSignIn, initAuth, logout } from './lib/auth';
import { ensureInitialLoginUsers, ROLE_LABELS, syncUsersCache } from './lib/users';
import { createAuditEntry } from './lib/auditLog';
import { LoginScreen } from './components/LoginScreen';
import { WorkspaceView } from './components/WorkspaceView';

export default function App() {
  // Primary App User Login Gate (User ID + Password)
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [appUsers, setAppUsers] = useState<AppUser[]>([]);
  const [activeAppUser, setActiveAppUser] = useState<AppUser | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [pendingAuthLogs, setPendingAuthLogs] = useState<AuditLogEntry[]>([]);

  // Google Sheets OAuth Session (strictly in-memory access token)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);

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

  const handleAppLoginSuccess = useCallback((loggedInUser: AppUser) => {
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
  }, []);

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
    (notice?: string) => {
      if (activeAppUser) {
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

  const handleConnectGoogle = useCallback(async () => {
    setIsConnectingGoogle(true);
    setGoogleAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setGoogleUser(result.user);
        setGoogleToken(result.accessToken);
      }
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      setGoogleAuthNotice(
        'Google sign-in was cancelled or blocked. Allow pop-ups and ensure this domain is authorized in Firebase Authentication.'
      );
    } finally {
      setIsConnectingGoogle(false);
    }
  }, []);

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
      onSetAppUsers={handleSetAppUsers}
      onSetActiveUser={setActiveAppUser}
      onLogoutAppUser={handleLogoutAppUser}
      pendingAuthLogs={pendingAuthLogs}
      onConsumePendingAuthLogs={handleConsumePendingAuthLogs}
      googleUser={googleUser}
      googleToken={googleToken}
      isConnectingGoogle={isConnectingGoogle}
      googleAuthNotice={googleAuthNotice}
      onConnectGoogle={handleConnectGoogle}
      onDisconnectGoogle={handleDisconnectGoogle}
      onGoogleSessionExpired={handleGoogleSessionExpired}
    />
  );
}
