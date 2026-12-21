import { AppUser, RolePermissions, UserRole, UserStatus } from '../types';

const CACHED_USERS_STORAGE_KEY = 'sheetledger_cached_users_v1';

export const ROLE_LABELS: Record<UserRole, string> = {
  viewer: 'View & Search User',
  editor: 'Edit User',
  admin: 'Admin User',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  viewer:
    'Can open spreadsheets, view records, search, filter, sort, and export CSV files (read-only).',
  editor:
    'Can view, search, export CSV, add/edit/delete records, and add new columns to sheets.',
  admin:
    'Full access including user accounts, role permissions, spreadsheet creation, and complete audit logs.',
};

export function getRolePermissions(role: UserRole): RolePermissions {
  if (role === 'admin') {
    return {
      canViewRecords: true,
      canSearchRecords: true,
      canExportCsv: true,
      canCreateRecord: true,
      canEditRecord: true,
      canDeleteRecord: true,
      canAddColumn: true,
      canCreateSpreadsheet: true,
      canManageUsers: true,
      canViewAllAuditLogs: true,
      canSyncAuditToSheet: true,
    };
  }
  if (role === 'editor') {
    return {
      canViewRecords: true,
      canSearchRecords: true,
      canExportCsv: true,
      canCreateRecord: true,
      canEditRecord: true,
      canDeleteRecord: true,
      canAddColumn: true,
      canCreateSpreadsheet: true,
      canManageUsers: false,
      canViewAllAuditLogs: false,
      canSyncAuditToSheet: false,
    };
  }
  return {
    canViewRecords: true,
    canSearchRecords: true,
    canExportCsv: true,
    canCreateRecord: false,
    canEditRecord: false,
    canDeleteRecord: false,
    canAddColumn: false,
    canCreateSpreadsheet: false,
    canManageUsers: false,
    canViewAllAuditLogs: false,
    canSyncAuditToSheet: false,
  };
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function generateSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return `fb_${Math.abs(hash).toString(16)}`;
}

export function loadCachedUsers(): AppUser[] {
  try {
    const raw = localStorage.getItem(CACHED_USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppUser[]) : [];
  } catch {
    return [];
  }
}

export function syncUsersCache(users: AppUser[]): void {
  try {
    localStorage.setItem(CACHED_USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Ensures a bootstrap Admin User ("admin" / "admin123") exists locally on a fresh browser
 * before People_Data User_Accounts is connected for the first time.
 */
export async function ensureInitialLoginUsers(): Promise<AppUser[]> {
  const cached = loadCachedUsers();
  if (cached.length > 0) {
    return cached;
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword('admin123', salt);
  const bootstrapAdmin: AppUser = {
    id: generateId('usr'),
    username: 'admin',
    fullName: 'Administrator',
    email: '',
    role: 'admin',
    status: 'active',
    passwordHash,
    passwordSalt: salt,
    createdAt: new Date().toISOString(),
    createdBy: 'bootstrap',
    isPrimaryOwner: true,
  };
  const list = [bootstrapAdmin];
  syncUsersCache(list);
  return list;
}

export function isBootstrapAdminOnly(users: AppUser[]): boolean {
  return (
    users.length === 1 &&
    users[0].username === 'admin' &&
    users[0].createdBy === 'bootstrap'
  );
}

/**
 * Builds the primary Admin User record for initializing People_Data -> User_Accounts.
 */
export async function buildOwnerAdminUser(googleUser: {
  displayName: string | null;
  email: string | null;
}): Promise<AppUser> {
  const ownerEmail = (googleUser.email || '').trim().toLowerCase();
  const fallbackUsername =
    ownerEmail
      .split('@')[0]
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .slice(0, 24) || 'admin';

  const salt = generateSalt();
  const passwordHash = await hashPassword('admin123', salt);

  return {
    id: generateId('usr'),
    username: fallbackUsername,
    fullName: googleUser.displayName?.trim() || 'Workspace Admin',
    email: ownerEmail,
    role: 'admin',
    status: 'active',
    passwordHash,
    passwordSalt: salt,
    createdAt: new Date().toISOString(),
    createdBy: 'system',
    lastLoginAt: new Date().toISOString(),
    isPrimaryOwner: true,
  };
}

/**
 * Re-validates the currently logged-in AppUser against the authoritative User_Accounts sheet.
 */
export function matchUserInSheet(
  sheetUsers: AppUser[],
  currentUser: AppUser
): AppUser | null {
  if (sheetUsers.length === 0) return null;

  const byId = sheetUsers.find((u) => u.id === currentUser.id);
  if (byId) return byId;

  const byUsername = sheetUsers.find(
    (u) => u.username.toLowerCase() === currentUser.username.toLowerCase()
  );
  if (byUsername) return byUsername;

  if (currentUser.email) {
    const byEmail = sheetUsers.find(
      (u) => u.email && u.email.toLowerCase() === currentUser.email.toLowerCase()
    );
    if (byEmail) return byEmail;
  }

  return null;
}

export interface CreateUserInput {
  username: string;
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  status: UserStatus;
}

export interface UpdateUserInput {
  id: string;
  username: string;
  fullName: string;
  email: string;
  password?: string;
  role: UserRole;
  status: UserStatus;
}

export function validateUserForm(
  input: {
    username: string;
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
    status: UserStatus;
  },
  existingUsers: AppUser[],
  editingUserId: string | null
): Record<string, string> {
  const errors: Record<string, string> = {};
  const username = input.username.trim();
  const fullName = input.fullName.trim();
  const email = input.email.trim();
  const password = input.password;

  if (!fullName) {
    errors.fullName = 'Full name is required.';
  } else if (fullName.length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }

  if (!username) {
    errors.username = 'User ID is required.';
  } else if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
    errors.username = 'Use 3–30 characters (letters, numbers, dot, underscore, or dash).';
  } else {
    const duplicate = existingUsers.find(
      (u) =>
        u.id !== editingUserId &&
        u.username.toLowerCase() === username.toLowerCase()
    );
    if (duplicate) {
      errors.username = `User ID "${username}" is already taken.`;
    }
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!editingUserId) {
    if (!password) {
      errors.password = 'Password is required for new users.';
    } else if (password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }
  } else if (password && password.length < 6) {
    errors.password = 'New password must be at least 6 characters.';
  }

  if (editingUserId) {
    const target = existingUsers.find((u) => u.id === editingUserId);
    if (target && target.role === 'admin' && target.status === 'active') {
      const otherActiveAdmins = existingUsers.filter(
        (u) => u.id !== editingUserId && u.role === 'admin' && u.status === 'active'
      );
      if (
        otherActiveAdmins.length === 0 &&
        (input.role !== 'admin' || input.status !== 'active')
      ) {
        errors.role = 'At least one active Admin User must remain in the system.';
      }
    }
  }

  return errors;
}

export async function buildNewAppUser(
  input: CreateUserInput,
  actorUsername: string
): Promise<AppUser> {
  const salt = generateSalt();
  const passwordHash = await hashPassword(input.password, salt);

  return {
    id: generateId('usr'),
    username: input.username.trim(),
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    role: input.role,
    status: input.status,
    passwordHash,
    passwordSalt: salt,
    createdAt: new Date().toISOString(),
    createdBy: actorUsername,
  };
}

export async function buildUpdatedAppUser(
  existing: AppUser,
  input: UpdateUserInput
): Promise<AppUser> {
  let passwordHash = existing.passwordHash;
  let passwordSalt = existing.passwordSalt;
  if (input.password && input.password.length >= 6) {
    passwordSalt = generateSalt();
    passwordHash = await hashPassword(input.password, passwordSalt);
  }

  return {
    ...existing,
    username: input.username.trim(),
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    role: input.role,
    status: input.status,
    passwordHash,
    passwordSalt,
    createdBy: existing.createdBy === 'bootstrap' ? 'admin' : existing.createdBy,
  };
}

export async function verifyUserCredentials(
  userIdOrEmail: string,
  password: string,
  users: AppUser[]
): Promise<
  | { ok: true; user: AppUser }
  | { ok: false; reason: 'NOT_FOUND' | 'DISABLED' | 'INVALID_PASSWORD'; matchedUser?: AppUser }
> {
  const lookup = userIdOrEmail.trim().toLowerCase();
  const found = users.find(
    (u) =>
      u.username.toLowerCase() === lookup ||
      (u.email && u.email.toLowerCase() === lookup)
  );

  if (!found) {
    return { ok: false, reason: 'NOT_FOUND' };
  }
  if (found.status !== 'active') {
    return { ok: false, reason: 'DISABLED', matchedUser: found };
  }

  const candidateHash = await hashPassword(password, found.passwordSalt);
  if (candidateHash !== found.passwordHash) {
    return { ok: false, reason: 'INVALID_PASSWORD', matchedUser: found };
  }

  return {
    ok: true,
    user: {
      ...found,
      lastLoginAt: new Date().toISOString(),
    },
  };
}
