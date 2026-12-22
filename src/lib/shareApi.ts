import { UserRole } from '../types';
import { ROLE_LABELS } from './users';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1';

export class ShareApiError extends Error {
  status: number;
  code: 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'UNKNOWN';

  constructor(
    message: string,
    status: number,
    code: 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'UNKNOWN' = 'UNKNOWN'
  ) {
    super(message);
    this.name = 'ShareApiError';
    this.status = status;
    this.code = code;
  }
}

async function parseErrorResponse(res: Response, serviceName: string): Promise<ShareApiError> {
  let msg = `${serviceName} request failed (${res.status})`;
  try {
    const body = await res.json();
    if (body?.error?.message) {
      msg = body.error.message;
    }
  } catch {
    // Ignore JSON parse failures
  }

  if (res.status === 401) {
    return new ShareApiError(msg, 401, 'AUTH');
  }
  if (res.status === 403) {
    return new ShareApiError(
      `${msg} (Reconnect Google to grant Google Drive & Gmail permissions if you recently enabled them.)`,
      403,
      'PERMISSION'
    );
  }
  if (res.status === 404) {
    return new ShareApiError(msg, 404, 'NOT_FOUND');
  }
  return new ShareApiError(msg, res.status, 'UNKNOWN');
}

export function getDriveRoleForAppRole(role: UserRole): 'reader' | 'writer' {
  return role === 'viewer' ? 'reader' : 'writer';
}

export function buildDirectAppShareLink(spreadsheetId: string): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return `?sheet=${encodeURIComponent(spreadsheetId)}`;
  }
  return `${window.location.origin}/?sheet=${encodeURIComponent(spreadsheetId)}`;
}

/**
 * Shares the Google Spreadsheet with the specified Gmail address via Google Drive Permissions API.
 * View & Search Users receive "reader" access; Edit & Admin Users receive "writer" access.
 */
export async function shareSpreadsheetWithEmail(
  accessToken: string,
  spreadsheetId: string,
  recipientEmail: string,
  appRole: UserRole
): Promise<void> {
  const driveRole = getDriveRoleForAppRole(appRole);
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(
    spreadsheetId
  )}/permissions?sendNotificationEmail=false&supportsAllDrives=true`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'user',
      role: driveRole,
      emailAddress: recipientEmail.trim().toLowerCase(),
    }),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Google Drive');
  }
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeBase64UrlUtf8(input: string): string {
  return encodeBase64Utf8(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface SendShareInviteParams {
  toEmail: string;
  recipientName: string;
  userId: string;
  appRole: UserRole;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  appShareUrl: string;
  customNote?: string;
}

/**
 * Sends a direct Gmail invite containing both the SheetLedger direct app link
 * (pre-linked to People_Data) and the shared Google Sheet URL.
 */
export async function sendShareInviteEmail(
  accessToken: string,
  params: SendShareInviteParams
): Promise<void> {
  const roleLabel = ROLE_LABELS[params.appRole];
  const driveAccessLabel =
    params.appRole === 'viewer' ? 'Viewer (Read-Only)' : 'Editor';

  const subject = `SheetLedger Access: ${params.spreadsheetTitle} (${roleLabel})`;
  const lines = [
    `Hello ${params.recipientName},`,
    '',
    `You have been granted ${roleLabel} access to "${params.spreadsheetTitle}" in SheetLedger.`,
    '',
    `Account Details:`,
    `- User ID: ${params.userId}`,
    `- Access Right: ${roleLabel}`,
    `- Google Sheet Permission: ${driveAccessLabel}`,
    '',
    `Open SheetLedger Direct Link (opens ${params.spreadsheetTitle} automatically after login):`,
    params.appShareUrl,
    '',
    `Google Spreadsheet Link:`,
    params.spreadsheetUrl,
    '',
  ];

  if (params.customNote && params.customNote.trim()) {
    lines.push(`Note from Admin:`);
    lines.push(params.customNote.trim());
    lines.push('');
  }

  lines.push(
    `How to sign in:`,
    `1. Open the SheetLedger Direct Link above.`,
    `2. Sign in with your Google account (${params.toEmail}) to sync People_Data accounts if prompted, then enter your User ID and Password.`,
    `3. The ${params.spreadsheetTitle} main form will open automatically.`
  );

  const rawMime = [
    `To: ${params.toEmail.trim()}`,
    `Subject: =?UTF-8?B?${encodeBase64Utf8(subject)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    lines.join('\r\n'),
  ].join('\r\n');

  const res = await fetch(`${GMAIL_API_BASE}/users/me/messages/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: encodeBase64UrlUtf8(rawMime),
    }),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Gmail');
  }
}
