import { ATTACHMENT_COLUMNS, AttachmentColumnKey, UserRole } from '../types';
import { getDriveRoleForAppRole } from './shareApi';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export class DriveFileError extends Error {
  status: number;
  code: 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'UNKNOWN';

  constructor(
    message: string,
    status: number,
    code: 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'UNKNOWN' = 'UNKNOWN'
  ) {
    super(message);
    this.name = 'DriveFileError';
    this.status = status;
    this.code = code;
  }
}

async function parseDriveError(res: Response): Promise<DriveFileError> {
  let msg = `Google Drive request failed (${res.status})`;
  try {
    const body = await res.json();
    if (body?.error?.message) {
      msg = body.error.message;
    }
  } catch {
    // Ignore parse error
  }

  if (res.status === 401) {
    return new DriveFileError(msg, 401, 'AUTH');
  }
  if (res.status === 403) {
    return new DriveFileError(
      `${msg} (Disconnect and reconnect Google Sheets once to approve Google Drive file permissions.)`,
      403,
      'PERMISSION'
    );
  }
  if (res.status === 404) {
    return new DriveFileError(msg, 404, 'NOT_FOUND');
  }
  return new DriveFileError(msg, res.status, 'UNKNOWN');
}

export function isAttachmentColumn(header: string): boolean {
  const normalized = header.trim().toLowerCase();
  return ATTACHMENT_COLUMNS.some((col) => col.toLowerCase() === normalized);
}

export function matchAttachmentColumnKey(header: string): AttachmentColumnKey | null {
  const normalized = header.trim().toLowerCase();
  for (const col of ATTACHMENT_COLUMNS) {
    if (col.toLowerCase() === normalized) {
      return col;
    }
  }
  return null;
}

/**
 * Extracts a Google Drive file ID from common Drive URL formats:
 * - https://drive.google.com/file/d/<FILE_ID>/view
 * - https://drive.google.com/open?id=<FILE_ID>
 * - https://drive.google.com/uc?id=<FILE_ID>
 */
export function extractDriveFileId(value: string): string | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;

  const filePathMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (filePathMatch?.[1]) return filePathMatch[1];

  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (queryIdMatch?.[1]) return queryIdMatch[1];

  return null;
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test((value || '').trim());
}

export const ATTACHMENTS_FOLDER_NAME = 'People_Data';

export function getAttachmentFolderName(_spreadsheetTitle?: string): string {
  return ATTACHMENTS_FOLDER_NAME;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Finds the "People_Data" Google Spreadsheet in the user's Google Drive
 * (including spreadsheets shared with the user by an Admin).
 */
export async function findPeopleDataSpreadsheetId(
  accessToken: string,
  spreadsheetTitle: string = ATTACHMENTS_FOLDER_NAME
): Promise<string | null> {
  const query = `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and name='${escapeDriveQueryValue(
    spreadsheetTitle
  )}'`;

  const res = await fetch(
    `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
      query
    )}&orderBy=modifiedTime%20desc&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw await parseDriveError(res);
    }
    return null;
  }

  const data = (await res.json()) as { files?: Array<{ id: string; name?: string }> };
  return data.files?.[0]?.id ?? null;
}

const folderIdCache = new Map<string, string>();
const syncedFolderPermsCache = new Set<string>();

/**
 * Finds the existing "People_Data" folder in Google Drive.
 */
export async function findAttachmentsFolder(
  accessToken: string,
  spreadsheetId: string,
  spreadsheetTitle?: string
): Promise<string | null> {
  const folderName = getAttachmentFolderName(spreadsheetTitle);
  const cacheKey = `${spreadsheetId}:${folderName}`;
  const cached = folderIdCache.get(cacheKey);
  if (cached) return cached;

  const byNameQuery = `mimeType='application/vnd.google-apps.folder' and trashed=false and name='${escapeDriveQueryValue(
    folderName
  )}'`;

  const nameRes = await fetch(
    `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
      byNameQuery
    )}&orderBy=createdTime%20asc&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!nameRes.ok) {
    throw await parseDriveError(nameRes);
  }

  const nameData = (await nameRes.json()) as { files?: Array<{ id: string }> };
  if (nameData.files?.[0]?.id) {
    folderIdCache.set(cacheKey, nameData.files[0].id);
    return nameData.files[0].id;
  }

  return null;
}

async function grantDrivePermission(
  accessToken: string,
  fileId: string,
  emailAddress: string,
  role: 'reader' | 'writer'
): Promise<boolean> {
  const cleanEmail = emailAddress.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return false;

  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(
      fileId
    )}/permissions?sendNotificationEmail=false&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'user',
        role,
        emailAddress: cleanEmail,
      }),
    }
  );
  return res.ok;
}

async function getSpreadsheetSharedRecipients(
  accessToken: string,
  spreadsheetId: string
): Promise<Array<{ email: string; role: 'reader' | 'writer' }>> {
  try {
    const permRes = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(
        spreadsheetId
      )}/permissions?fields=permissions(type,role,emailAddress)&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!permRes.ok) return [];

    const data = (await permRes.json()) as {
      permissions?: Array<{
        type?: string;
        role?: string;
        emailAddress?: string;
      }>;
    };

    return (data.permissions || [])
      .filter(
        (p) =>
          p.type === 'user' &&
          p.emailAddress &&
          p.role &&
          p.role !== 'owner'
      )
      .map((p) => ({
        email: p.emailAddress!.trim().toLowerCase(),
        role: p.role === 'writer' ? ('writer' as const) : ('reader' as const),
      }));
  } catch {
    return [];
  }
}

function mergeRecipients(
  ...lists: Array<Array<{ email: string; role: 'reader' | 'writer' }> | undefined>
): Array<{ email: string; role: 'reader' | 'writer' }> {
  const byEmail = new Map<string, 'reader' | 'writer'>();
  lists.forEach((list) => {
    (list || []).forEach(({ email, role }) => {
      const clean = email.trim().toLowerCase();
      if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return;
      const existing = byEmail.get(clean);
      if (!existing || role === 'writer') {
        byEmail.set(clean, role);
      }
    });
  });
  return Array.from(byEmail.entries()).map(([email, role]) => ({ email, role }));
}

/**
 * Mirrors user permissions from the People_Data spreadsheet onto a Drive folder or file
 * so View Users & Edit Users who have access to People_Data can also view attached NRC/Passport photos.
 */
async function syncSpreadsheetPermissionsToFolder(
  accessToken: string,
  spreadsheetId: string,
  targetFileOrFolderId: string,
  extraRecipients?: Array<{ email: string; role: 'reader' | 'writer' }>
): Promise<void> {
  try {
    const sheetRecipients = await getSpreadsheetSharedRecipients(
      accessToken,
      spreadsheetId
    );
    const merged = mergeRecipients(sheetRecipients, extraRecipients);
    if (merged.length === 0) return;

    await Promise.allSettled(
      merged.map((recipient) =>
        grantDrivePermission(
          accessToken,
          targetFileOrFolderId,
          recipient.email,
          recipient.role
        )
      )
    );
  } catch {
    // Non-fatal: uploading still succeeds for the current user
  }
}

/**
 * Finds or creates the "People_Data" folder in Google Drive for saving record attachments.
 */
export async function ensureAttachmentsFolder(
  accessToken: string,
  spreadsheetId: string,
  spreadsheetTitle?: string
): Promise<string> {
  const folderName = getAttachmentFolderName(spreadsheetTitle);
  const cacheKey = `${spreadsheetId}:${folderName}`;
  const existingId = await findAttachmentsFolder(
    accessToken,
    spreadsheetId,
    spreadsheetTitle
  );
  if (existingId) {
    if (!syncedFolderPermsCache.has(existingId)) {
      syncedFolderPermsCache.add(existingId);
      await syncSpreadsheetPermissionsToFolder(accessToken, spreadsheetId, existingId);
    }
    return existingId;
  }

  const createRes = await fetch(
    `${DRIVE_API_BASE}/files?fields=id,name&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: {
          sheetledgerSpreadsheetId: spreadsheetId,
        },
      }),
    }
  );

  if (!createRes.ok) {
    throw await parseDriveError(createRes);
  }

  const created = (await createRes.json()) as { id: string };
  folderIdCache.set(cacheKey, created.id);
  syncedFolderPermsCache.add(created.id);

  // Mirror existing People_Data share permissions onto the new "People_Data" folder
  await syncSpreadsheetPermissionsToFolder(accessToken, spreadsheetId, created.id);
  return created.id;
}

/**
 * Shares the "People_Data" Drive folder and any existing attached Drive files
 * with a user whenever People_Data is shared.
 */
export async function shareAttachmentsFolderIfExists(
  accessToken: string,
  spreadsheetId: string,
  spreadsheetTitle: string,
  recipientEmail: string,
  appRole: UserRole,
  existingFileIds: string[] = []
): Promise<void> {
  const driveRole = getDriveRoleForAppRole(appRole);
  const targets = new Set<string>(existingFileIds.filter(Boolean));

  try {
    const folderId = await findAttachmentsFolder(
      accessToken,
      spreadsheetId,
      spreadsheetTitle
    );
    if (folderId) {
      targets.add(folderId);
    }
  } catch {
    // Ignore folder lookup failure and still attempt sharing known file IDs
  }

  if (targets.size === 0) return;

  await Promise.allSettled(
    Array.from(targets).map((id) =>
      grantDrivePermission(accessToken, id, recipientEmail, driveRole)
    )
  );
}

/**
 * Bulk-syncs Google Drive viewer/editor permissions on the "People_Data" folder
 * and all existing attached NRC/Passport files for every active user email.
 */
export async function syncAllAttachmentsPermissions(
  accessToken: string,
  params: {
    spreadsheetId: string;
    spreadsheetTitle: string;
    recipients: Array<{ email: string; role: UserRole }>;
    existingFileIds: string[];
  }
): Promise<{ sharedTargets: number; recipientsCount: number }> {
  const normalizedRecipients = mergeRecipients(
    await getSpreadsheetSharedRecipients(accessToken, params.spreadsheetId),
    params.recipients.map((r) => ({
      email: r.email,
      role: getDriveRoleForAppRole(r.role),
    }))
  );

  const targets = new Set<string>(params.existingFileIds.filter(Boolean));
  try {
    const folderId = await findAttachmentsFolder(
      accessToken,
      params.spreadsheetId,
      params.spreadsheetTitle
    );
    if (folderId) targets.add(folderId);
  } catch {
    // Non-fatal
  }

  if (targets.size === 0 || normalizedRecipients.length === 0) {
    return { sharedTargets: 0, recipientsCount: normalizedRecipients.length };
  }

  const tasks: Array<Promise<boolean>> = [];
  targets.forEach((fileId) => {
    normalizedRecipients.forEach((recipient) => {
      tasks.push(
        grantDrivePermission(accessToken, fileId, recipient.email, recipient.role)
      );
    });
  });

  await Promise.allSettled(tasks);
  return {
    sharedTargets: targets.size,
    recipientsCount: normalizedRecipients.length,
  };
}

function sanitizeFileSegment(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

function getFileExtension(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) {
    return fromName;
  }
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  if (file.type === 'application/pdf') return 'pdf';
  return 'jpg';
}

export interface UploadedDriveAttachment {
  fileId: string;
  name: string;
  webViewLink: string;
}

/**
 * Uploads an NRC Front, NRC Back, or Passport file to Google Drive inside the
 * spreadsheet's attachments folder using a single multipart/related request.
 */
export async function uploadRecordAttachment(
  accessToken: string,
  params: {
    spreadsheetId: string;
    spreadsheetTitle: string;
    folderId?: string;
    docType: AttachmentColumnKey;
    file: File;
    recordSrNo?: string;
    recordName?: string;
    shareRecipients?: Array<{ email: string; role: UserRole }>;
  }
): Promise<UploadedDriveAttachment> {
  const folderId =
    params.folderId ||
    (await ensureAttachmentsFolder(
      accessToken,
      params.spreadsheetId,
      params.spreadsheetTitle
    ));

  const srPart = sanitizeFileSegment(params.recordSrNo || '');
  const namePart = sanitizeFileSegment(params.recordName || 'Record');
  const docPart = sanitizeFileSegment(params.docType);
  const ext = getFileExtension(params.file);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const uploadFileName = [
    srPart ? `Sr${srPart}` : null,
    namePart || 'Record',
    docPart,
    stamp,
  ]
    .filter(Boolean)
    .join('_') + `.${ext}`;

  const metadata = {
    name: uploadFileName,
    parents: [folderId],
    mimeType: params.file.type || 'application/octet-stream',
  };

  const boundary = `sheetledger_boundary_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;

  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.file.type || 'application/octet-stream'}\r\n\r\n`;
  const closingPart = `\r\n--${boundary}--`;

  const bodyBlob = new Blob([metadataPart, params.file, closingPart], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    }
  );

  if (!res.ok) {
    throw await parseDriveError(res);
  }

  const data = (await res.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
  };

  // Ensure every People_Data & User_Accounts member has direct Drive permission on this uploaded photo
  const extraRecipients = (params.shareRecipients || []).map((r) => ({
    email: r.email,
    role: getDriveRoleForAppRole(r.role),
  }));
  await syncSpreadsheetPermissionsToFolder(
    accessToken,
    params.spreadsheetId,
    data.id,
    extraRecipients
  );

  const webViewLink =
    data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`;

  return {
    fileId: data.id,
    name: data.name || uploadFileName,
    webViewLink,
  };
}

export interface DrivePreviewBlob {
  objectUrl: string;
  mimeType: string;
  fileName: string;
}

const previewBlobCache = new Map<string, DrivePreviewBlob>();

/**
 * Fetches an authenticated Google Drive file blob using the in-memory OAuth token
 * so private NRC / Passport photos render reliably inside SheetLedger without making them public.
 */
export async function fetchDriveFilePreview(
  accessToken: string,
  fileId: string
): Promise<DrivePreviewBlob> {
  const cached = previewBlobCache.get(fileId);
  if (cached) return cached;

  const [metaRes, mediaRes] = await Promise.all([
    fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(
        fileId
      )}?fields=name,mimeType&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    ),
    fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(
        fileId
      )}?alt=media&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    ),
  ]);

  if (!mediaRes.ok) {
    throw await parseDriveError(mediaRes);
  }

  let fileName = `document_${fileId}`;
  let mimeType = mediaRes.headers.get('content-type') || 'image/jpeg';

  if (metaRes.ok) {
    try {
      const meta = (await metaRes.json()) as { name?: string; mimeType?: string };
      if (meta.name) fileName = meta.name;
      if (meta.mimeType) mimeType = meta.mimeType;
    } catch {
      // Ignore metadata parse failure
    }
  }

  const blob = await mediaRes.blob();
  const typedBlob = blob.type ? blob : new Blob([blob], { type: mimeType });
  const objectUrl = URL.createObjectURL(typedBlob);

  const result: DrivePreviewBlob = {
    objectUrl,
    mimeType: typedBlob.type || mimeType,
    fileName,
  };
  previewBlobCache.set(fileId, result);
  return result;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
