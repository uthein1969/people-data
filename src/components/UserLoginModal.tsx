import React, { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Lock, X } from 'lucide-react';
import { AppUser } from '../types';
import { ROLE_LABELS, verifyUserCredentials } from '../lib/users';

interface UserLoginModalProps {
  isOpen: boolean;
  isLockScreen: boolean;
  users: AppUser[];
  activeUser: AppUser | null;
  onClose: () => void;
  onLoginSuccess: (user: AppUser) => void;
  onLoginFailure: (attemptedUsername: string, reason: string) => void;
}

export const UserLoginModal: React.FC<UserLoginModalProps> = ({
  isOpen,
  isLockScreen,
  users,
  activeUser,
  onClose,
  onLoginSuccess,
  onLoginFailure,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setUsername('');
    setPassword('');
    setShowPassword(false);
    setError(null);

    if (isLockScreen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, isLockScreen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError('Please enter both User ID and Password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await verifyUserCredentials(trimmedUser, password, users);
      if (!result.ok) {
        if (result.reason === 'DISABLED') {
          setError('This user account is disabled. Contact an Admin User.');
          onLoginFailure(trimmedUser, 'Account disabled');
        } else if (result.reason === 'NOT_FOUND') {
          setError('Invalid User ID or Password.');
          onLoginFailure(trimmedUser, 'User not found');
        } else {
          setError('Invalid User ID or Password.');
          onLoginFailure(trimmedUser, 'Incorrect password');
        }
        return;
      }

      onLoginSuccess(result.user);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-login-title"
      onClick={(e) => {
        if (!isLockScreen && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {isLockScreen ? (
              <Lock className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
            ) : (
              <KeyRound className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
            )}
            <div>
              <h2
                id="user-login-title"
                className="font-display text-base font-semibold text-slate-900"
              >
                {isLockScreen ? 'Sign In to Workspace' : 'Switch Login User'}
              </h2>
              {activeUser && !isLockScreen && (
                <p className="text-xs text-slate-500">
                  Signed in as {activeUser.fullName} ({ROLE_LABELS[activeUser.role]})
                </p>
              )}
            </div>
          </div>

          {!isLockScreen && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              aria-label="Close login dialog"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="px-6 py-5 space-y-4">
            <p className="text-xs leading-relaxed text-slate-600">
              Enter credentials for an active View &amp; Search User, Edit User, or Admin User stored in the <span className="font-mono text-slate-800">User_Accounts</span> sheet.
            </p>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                User ID or Email
              </label>
              <input
                id="login-username"
                type="text"
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter User ID or email"
                className="w-full h-10 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter password"
                  className="w-full h-10 pl-3.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
            {!isLockScreen && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
