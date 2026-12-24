import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Columns3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AppUser, DEFAULT_BASE_COLUMNS } from '../types';
import { isBootstrapAdminOnly, verifyUserCredentials } from '../lib/users';
import { GoogleSignInButton } from './GoogleSignInButton';

interface LoginScreenProps {
  users: AppUser[];
  notice: string | null;
  defaultSpreadsheetId: string | null;
  openedViaShareLink: boolean;
  googleEmail: string | null;
  isConnectingGoogle: boolean;
  isSyncingDirectory: boolean;
  googleAuthNotice: string | null;
  onConnectGoogleAndSync: () => Promise<void>;
  onLoginSuccess: (user: AppUser) => void | Promise<void>;
  onLoginFailure: (attemptedUserId: string, reason: string) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  users,
  notice,
  defaultSpreadsheetId,
  openedViaShareLink,
  googleEmail,
  isConnectingGoogle,
  isSyncingDirectory,
  googleAuthNotice,
  onConnectGoogleAndSync,
  onLoginSuccess,
  onLoginFailure,
}) => {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showBootstrapHint = isBootstrapAdminOnly(users);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedId = userId.trim();
    if (!trimmedId || !password) {
      setError('Please enter both User ID and Password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await verifyUserCredentials(trimmedId, password, users);
      if (!result.ok) {
        if (result.reason === 'DISABLED') {
          setError('This account is disabled. Please contact an Admin User.');
          onLoginFailure(trimmedId, 'Account disabled');
        } else if (result.reason === 'NOT_FOUND') {
          setError(
            !googleEmail
              ? 'Account not found in this browser yet. Connect Google below first to sync People_Data accounts, then sign in again.'
              : 'Invalid User ID or Password.'
          );
          onLoginFailure(trimmedId, 'User not found');
        } else {
          setError('Invalid User ID or Password.');
          onLoginFailure(trimmedId, 'Incorrect password');
        }
        return;
      }

      await onLoginSuccess(result.user);
    } finally {
      setIsSubmitting(false);
    }
  };

  const capabilities = [
    {
      icon: Users,
      title: 'Role-Based Access Control',
      desc: 'View & Search User, Edit User, and Admin User permissions managed in People_Data / User_Accounts.',
    },
    {
      icon: ShieldCheck,
      title: 'Validated Record Management',
      desc: 'Insert, edit, delete, and search records with built-in phone, NRC, and duplicate validation.',
    },
    {
      icon: ClipboardList,
      title: 'Complete Action Audit Trail',
      desc: 'Tracks logins, record updates, column additions, user changes, and CSV exports directly in People_Data / Audit_Logs.',
    },
    {
      icon: Columns3,
      title: 'Dynamic Columns & CSV Export',
      desc: 'Add new columns directly into Row 1 and export filtered or complete datasets as UTF-8 CSV.',
    },
  ];

  const activeError = error || notice;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean single-row top bar */}
      <header className="w-full bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              SheetLedger
            </span>
          </div>

          <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            People_Data Workspace
          </span>
        </div>
      </header>

      {/* Main focal User Login viewport */}
      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Login Card */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-2">
                  <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>User Authentication Required</span>
                </div>

                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                  Sign in to SheetLedger
                </h1>

                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Enter your User ID and Password to open the main form according to your assigned access rights.
                </p>

                {openedViaShareLink && !googleEmail && (
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-3 text-xs text-emerald-950 leading-relaxed">
                    <p className="font-semibold">Shared People_Data Link Detected</p>
                    <p className="mt-0.5 text-emerald-900">
                      Connect your shared Gmail below first to sync your user account and open the Main Form directly after sign-in.
                    </p>
                  </div>
                )}

                {activeError && (
                  <div
                    role="alert"
                    className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800"
                  >
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{activeError}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="app-login-userid"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      User ID
                    </label>
                    <input
                      id="app-login-userid"
                      type="text"
                      autoFocus
                      autoComplete="username"
                      value={userId}
                      onChange={(e) => {
                        setUserId(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Enter your User ID or email"
                      className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="app-login-password"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="app-login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="Enter your password"
                        className="w-full h-11 pl-3.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || isSyncingDirectory}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-60 mt-2"
                  >
                    {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    <span>{isSubmitting ? 'Verifying...' : 'Sign In'}</span>
                  </button>
                </form>

                {/* Google Sheet Quick Connect so Main Form opens immediately after Sign In */}
                {(defaultSpreadsheetId || !googleEmail) && (
                  <div className="mt-6 pt-5 border-t border-slate-200 space-y-3">
                    {googleEmail ? (
                      <div className="flex items-start gap-2 text-xs text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          Google Sheets ready (<span className="font-medium">{googleEmail}</span>). Signing in will open the Main Form directly.
                        </span>
                      </div>
                    ) : (
                      <>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          First time on this browser? Connect your shared Google account to sync <span className="font-mono text-slate-800">User_Accounts</span> and open the Records Form directly.
                        </p>
                        {googleAuthNotice && (
                          <div
                            role="alert"
                            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                          >
                            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>{googleAuthNotice}</span>
                          </div>
                        )}
                        <GoogleSignInButton
                          onClick={onConnectGoogleAndSync}
                          isLoading={isConnectingGoogle || isSyncingDirectory}
                          label="Connect Google for Direct Open"
                          loadingLabel={
                            isSyncingDirectory ? 'Syncing accounts...' : 'Connecting Google...'
                          }
                        />
                      </>
                    )}
                  </div>
                )}
              </div>

              {showBootstrapHint && !openedViaShareLink && (
                <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-600 leading-relaxed">
                  <p className="font-semibold text-slate-800">Initial Admin Credentials</p>
                  <p className="mt-1 font-mono text-slate-700">
                    User ID: admin · Password: admin123
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Change this password or add accounts in Users &amp; Rights after connecting People_Data.
                  </p>
                </div>
              )}
            </div>

            {/* Right Architectural Overview Panel */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="pb-5 border-b border-slate-200">
                  <p className="text-xs font-semibold text-slate-500">
                    People_Data Spreadsheet Schema
                  </p>
                  <p className="mt-2 font-mono text-xs text-slate-700 leading-relaxed">
                    {DEFAULT_BASE_COLUMNS.join('  ·  ')}
                  </p>
                </div>

                <div className="divide-y divide-slate-100 mt-1">
                  {capabilities.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.title} className="py-4 flex items-start gap-3.5">
                        <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-emerald-700 shrink-0">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-sm font-semibold text-slate-900">
                            {item.title}
                          </h2>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                            {item.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-200 text-xs text-slate-500">
                Google Drive sharing and Gmail invite links let View &amp; Search Users jump straight into the Main Form after sign-in, while every edit or deletion requires explicit confirmation.
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
