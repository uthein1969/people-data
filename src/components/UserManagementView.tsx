import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Mail,
  Pencil,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AppUser,
  AUDIT_LOGS_SHEET_TITLE,
  USER_ACCOUNTS_SHEET_TITLE,
  UserRole,
  UserStatus,
} from '../types';
import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  validateUserForm,
} from '../lib/users';
import { buildDirectAppShareLink } from '../lib/shareApi';

interface UserManagementViewProps {
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
  hasSystemSheets: boolean;
  users: AppUser[];
  activeUser: AppUser;
  isLoading: boolean;
  onRefresh: () => void;
  onRequestInitSystemSheets: () => void;
  onRequestCreateUser: (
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
  ) => void;
  onRequestUpdateUser: (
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
  ) => void;
  onRequestDeleteUser: (user: AppUser) => void;
  onRequestShareUserSheet: (
    input: {
      user: AppUser;
      recipientEmail: string;
      customNote: string;
    },
    onComplete: () => void
  ) => void;
  onRequestSyncPhotoAccess: () => void;
}

const ROLE_ORDER: UserRole[] = ['viewer', 'editor', 'admin'];

export const UserManagementView: React.FC<UserManagementViewProps> = ({
  spreadsheetId,
  spreadsheetTitle,
  spreadsheetUrl,
  hasSystemSheets,
  users,
  activeUser,
  isLoading,
  onRefresh,
  onRequestInitSystemSheets,
  onRequestCreateUser,
  onRequestUpdateUser,
  onRequestDeleteUser,
  onRequestShareUserSheet,
  onRequestSyncPhotoAccess,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('viewer');
  const [status, setStatus] = useState<UserStatus>('active');
  const [shareViaGmail, setShareViaGmail] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Share Sheet Link via Gmail modal state
  const [shareTargetUser, setShareTargetUser] = useState<AppUser | null>(null);
  const [shareEmail, setShareEmail] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [shareEmailError, setShareEmailError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const directAppShareUrl = useMemo(
    () => (spreadsheetId ? buildDirectAppShareLink(spreadsheetId) : ''),
    [spreadsheetId]
  );

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setPassword('');
    setRole('viewer');
    setStatus('active');
    setShareViaGmail(true);
    setShowPassword(false);
    setErrors({});
    setFormOpen(true);
  };

  const openEditModal = (user: AppUser) => {
    setEditingUser(user);
    setFullName(user.fullName);
    setUsername(user.username);
    setEmail(user.email);
    setPassword('');
    setRole(user.role);
    setStatus(user.status);
    setShareViaGmail(false);
    setShowPassword(false);
    setErrors({});
    setFormOpen(true);
  };

  const openShareModal = (user: AppUser) => {
    setShareTargetUser(user);
    setShareEmail(user.email || '');
    setShareNote('');
    setShareEmailError(null);
    setCopiedLink(false);
  };

  useEffect(() => {
    if (!formOpen && !shareTargetUser) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFormOpen(false);
        setShareTargetUser(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [formOpen, shareTargetUser]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        ROLE_LABELS[u.role].toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const activeAdminCount = useMemo(
    () => users.filter((u) => u.role === 'admin' && u.status === 'active').length,
    [users]
  );

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const formErrors = validateUserForm(
      { username, fullName, email, password, role, status },
      users,
      editingUser ? editingUser.id : null
    );
    const trimmedEmail = email.trim();
    if (shareViaGmail && !trimmedEmail) {
      formErrors.email = 'Gmail address is required to share the Google Sheet link.';
    }
    setErrors(formErrors);
    if (Object.keys(formErrors).length > 0) return;

    if (editingUser) {
      onRequestUpdateUser(
        {
          id: editingUser.id,
          username,
          fullName,
          email,
          password: password || undefined,
          role,
          status,
          shareViaGmail: Boolean(shareViaGmail && trimmedEmail),
        },
        () => setFormOpen(false)
      );
    } else {
      onRequestCreateUser(
        {
          username,
          fullName,
          email,
          password,
          role,
          status,
          shareViaGmail: Boolean(shareViaGmail && trimmedEmail),
        },
        () => setFormOpen(false)
      );
    }
  };

  const handleShareSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareTargetUser) return;
    const trimmed = shareEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setShareEmailError('Please enter a valid Gmail or Google account email address.');
      return;
    }
    setShareEmailError(null);
    onRequestShareUserSheet(
      {
        user: shareTargetUser,
        recipientEmail: trimmed,
        customNote: shareNote.trim(),
      },
      () => setShareTargetUser(null)
    );
  };

  const handleCopyDirectLink = async () => {
    if (!directAppShareUrl) return;
    try {
      await navigator.clipboard.writeText(directAppShareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  if (!spreadsheetTitle) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-emerald-700">
          <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-display text-xl font-bold text-slate-900">
          Connect People_Data to Manage Users
        </h1>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
          User accounts are stored directly in the <span className="font-mono text-slate-800">{USER_ACCOUNTS_SHEET_TITLE}</span> sheet of your spreadsheet. Open or create <span className="font-mono text-slate-800">People_Data</span> first.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Users &amp; Access Rights
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Stored in <span className="font-mono text-slate-800">{spreadsheetTitle} / {USER_ACCOUNTS_SHEET_TITLE}</span> · Assign View &amp; Search, Edit, or Admin permissions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading || !hasSystemSheets}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 text-slate-500 shrink-0 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          {hasSystemSheets && (
            <button
              type="button"
              onClick={onRequestSyncPhotoAccess}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              title="Share People_Data Drive folder and all attached NRC/Passport photos with active users"
            >
              <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sync Photo Access</span>
            </button>
          )}

          {hasSystemSheets && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Create Login User</span>
            </button>
          )}
        </div>
      </div>

      {/* Missing System Sheets Notice */}
      {!hasSystemSheets && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Initialize {USER_ACCOUNTS_SHEET_TITLE} &amp; {AUDIT_LOGS_SHEET_TITLE} Sheets
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 max-w-xl">
              This spreadsheet does not yet contain the <span className="font-mono text-slate-800">{USER_ACCOUNTS_SHEET_TITLE}</span> and <span className="font-mono text-slate-800">{AUDIT_LOGS_SHEET_TITLE}</span> tabs. Initialize them to store login accounts, access rights, and action audit history inside <span className="font-mono text-slate-800">{spreadsheetTitle}</span>.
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

      {/* Role Permissions Reference Strip */}
      <section className="bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 grid grid-cols-1 lg:grid-cols-3">
        {ROLE_ORDER.map((r) => {
          const count = users.filter((u) => u.role === r).length;
          return (
            <div key={r} className="p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-slate-900">
                  {ROLE_LABELS[r]}
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {count} {count === 1 ? 'user' : 'users'}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {ROLE_DESCRIPTIONS[r]}
              </p>
            </div>
          );
        })}
      </section>

      {/* Search & Role Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, User ID, or email..."
            className="w-full h-10 pl-10 pr-8 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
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

        <div
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg overflow-x-auto"
          role="group"
          aria-label="Filter users by role"
        >
          {(['all', 'viewer', 'editor', 'admin'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setRoleFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                roleFilter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab === 'all' ? 'All Roles' : ROLE_LABELS[tab]}
            </button>
          ))}
        </div>
      </div>

      {/* User Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3 whitespace-nowrap">Full Name</th>
                <th className="px-4 py-3 whitespace-nowrap">User ID</th>
                <th className="px-4 py-3 whitespace-nowrap">Email</th>
                <th className="px-4 py-3 whitespace-nowrap">Access Right</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
                <th className="px-4 py-3 whitespace-nowrap">Last Login</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-500">
                    No users found in {USER_ACCOUNTS_SHEET_TITLE}.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = u.id === activeUser.id;
                  const isLastActiveAdmin =
                    u.role === 'admin' && u.status === 'active' && activeAdminCount <= 1;
                  const canDelete = hasSystemSheets && Boolean(u.rowIndex) && !isSelf && !isLastActiveAdmin;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        <span>{u.fullName}</span>
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-emerald-700">
                            (Current Session)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        @{u.username}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {u.email || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Shield
                            className={`h-3.5 w-3.5 shrink-0 ${
                              u.role === 'admin'
                                ? 'text-emerald-700'
                                : u.role === 'editor'
                                ? 'text-slate-700'
                                : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{ROLE_LABELS[u.role]}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {u.status === 'active' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Active</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-red-600">
                            <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Disabled</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString([], {
                              year: 'numeric',
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Never'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openShareModal(u)}
                            disabled={!hasSystemSheets || !spreadsheetId}
                            title="Share Google Sheet access and send direct link via Gmail"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
                          >
                            <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Share via Gmail</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            disabled={!hasSystemSheets || !u.rowIndex}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-emerald-800 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onRequestDeleteUser(u)}
                            disabled={!canDelete}
                            title={
                              isSelf
                                ? 'Cannot delete the currently signed-in account'
                                : isLastActiveAdmin
                                ? 'Cannot delete the last active Admin User'
                                : 'Delete user'
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Login User Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-form-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFormOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-6 pt-5 pb-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2
                id="user-form-title"
                className="font-display text-base font-semibold text-slate-900"
              >
                {editingUser ? `Edit User · @${editingUser.username}` : 'Create Login User'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="Close user modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} noValidate>
              <div className="px-6 py-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="user-fullname"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      Full Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="user-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Kyaw Min"
                      className={`w-full h-10 px-3.5 text-sm bg-white border rounded-lg text-slate-900 focus:outline-none ${
                        errors.fullName
                          ? 'border-red-400 focus:border-red-600'
                          : 'border-slate-300 focus:border-emerald-700'
                      }`}
                    />
                    {errors.fullName && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{errors.fullName}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="user-username"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      User ID <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="user-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. kyawmin"
                      className={`w-full h-10 px-3.5 text-sm font-mono bg-white border rounded-lg text-slate-900 focus:outline-none ${
                        errors.username
                          ? 'border-red-400 focus:border-red-600'
                          : 'border-slate-300 focus:border-emerald-700'
                      }`}
                    />
                    {errors.username && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{errors.username}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="user-email"
                    className="block text-xs font-semibold text-slate-800 mb-1.5"
                  >
                    Email <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <input
                    id="user-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className={`w-full h-10 px-3.5 text-sm bg-white border rounded-lg text-slate-900 focus:outline-none ${
                      errors.email
                        ? 'border-red-400 focus:border-red-600'
                        : 'border-slate-300 focus:border-emerald-700'
                    }`}
                  />
                  {errors.email && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{errors.email}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="user-password"
                    className="block text-xs font-semibold text-slate-800 mb-1.5"
                  >
                    {editingUser ? 'New Password (leave blank to keep current)' : 'Password'}
                    {!editingUser && <span className="text-red-600 ml-1">*</span>}
                  </label>
                  <div className="relative">
                    <input
                      id="user-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingUser ? '••••••••' : 'Minimum 6 characters'}
                      className={`w-full h-10 pl-3.5 pr-10 text-sm bg-white border rounded-lg text-slate-900 focus:outline-none ${
                        errors.password
                          ? 'border-red-400 focus:border-red-600'
                          : 'border-slate-300 focus:border-emerald-700'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{errors.password}</span>
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="user-role"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      Access Right <span className="text-red-600">*</span>
                    </label>
                    <select
                      id="user-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                      className={`w-full h-10 px-3 text-sm bg-white border rounded-lg text-slate-900 focus:outline-none ${
                        errors.role
                          ? 'border-red-400 focus:border-red-600'
                          : 'border-slate-300 focus:border-emerald-700'
                      }`}
                    >
                      <option value="viewer">View &amp; Search User</option>
                      <option value="editor">Edit User</option>
                      <option value="admin">Admin User</option>
                    </select>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                      {ROLE_DESCRIPTIONS[role]}
                    </p>
                    {errors.role && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{errors.role}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="user-status"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      Account Status
                    </label>
                    <select
                      id="user-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as UserStatus)}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:border-emerald-700 focus:outline-none"
                    >
                      <option value="active">Active</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </div>
                </div>

                {/* Google Sheet Share & Gmail Direct Link option */}
                <div className="pt-2 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shareViaGmail}
                      onChange={(e) => {
                        setShareViaGmail(e.target.checked);
                        if (!e.target.checked && errors.email) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.email;
                            return next;
                          });
                        }
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-700"
                    />
                    <span className="text-xs leading-relaxed text-slate-700">
                      <span className="font-semibold text-slate-900">
                        Share Google Sheet &amp; send direct link via Gmail
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        Grants {role === 'viewer' ? 'Viewer (Read-Only)' : 'Editor'} permission on{' '}
                        <span className="font-mono text-slate-700">{spreadsheetTitle}</span> and emails the direct SheetLedger login link so this user opens the Main Form immediately.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
                >
                  {editingUser ? 'Review & Save to Sheet' : 'Review & Add to Sheet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Google Sheet & Direct Link via Gmail Modal */}
      {shareTargetUser && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-user-sheet-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareTargetUser(null);
          }}
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-6 pt-5 pb-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h2
                    id="share-user-sheet-title"
                    className="font-display text-base font-semibold text-slate-900 truncate"
                  >
                    Share Sheet Link via Gmail · @{shareTargetUser.username}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    {shareTargetUser.fullName} · {ROLE_LABELS[shareTargetUser.role]}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareTargetUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
                aria-label="Close share modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleShareSubmit} noValidate>
              <div className="px-6 py-5 space-y-4">
                <p className="text-xs leading-relaxed text-slate-600">
                  Shares <span className="font-mono text-slate-800">{spreadsheetTitle}</span> in Google Drive with{' '}
                  <span className="font-semibold text-slate-800">
                    {shareTargetUser.role === 'viewer' ? 'Viewer (Read-Only)' : 'Editor'}
                  </span>{' '}
                  access and sends a Gmail invitation containing the direct SheetLedger link.
                </p>

                <div>
                  <label
                    htmlFor="share-recipient-email"
                    className="block text-xs font-semibold text-slate-800 mb-1.5"
                  >
                    Recipient Gmail Address <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="share-recipient-email"
                    type="email"
                    autoFocus
                    value={shareEmail}
                    onChange={(e) => {
                      setShareEmail(e.target.value);
                      if (shareEmailError) setShareEmailError(null);
                    }}
                    placeholder="user@gmail.com"
                    className={`w-full h-10 px-3.5 text-sm bg-white border rounded-lg text-slate-900 focus:outline-none ${
                      shareEmailError
                        ? 'border-red-400 focus:border-red-600'
                        : 'border-slate-300 focus:border-emerald-700'
                    }`}
                  />
                  {shareEmailError && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{shareEmailError}</span>
                    </p>
                  )}
                </div>

                {directAppShareUrl && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Direct App Link (included in Gmail)
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyDirectLink}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                      >
                        {copiedLink ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="font-mono text-[11px] text-slate-700 break-all">
                      {directAppShareUrl}
                    </p>
                    {spreadsheetUrl && (
                      <p className="text-[11px] text-slate-500 truncate">
                        Google Sheet: {spreadsheetUrl}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="share-custom-note"
                    className="block text-xs font-semibold text-slate-800 mb-1.5"
                  >
                    Message Note <span className="font-normal text-slate-400">(Optional)</span>
                  </label>
                  <textarea
                    id="share-custom-note"
                    rows={2}
                    value={shareNote}
                    onChange={(e) => setShareNote(e.target.value)}
                    placeholder="e.g. Please use your assigned User ID and Password to search records."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none resize-none"
                  />
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShareTargetUser(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
                >
                  <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Review &amp; Share via Gmail</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
