import {
  AppUser,
  AUDIT_LOGS_HEADERS,
  AUDIT_LOGS_SHEET_TITLE,
  AuditCategory,
  AuditLogEntry,
  AuditStatus,
  DEFAULT_BASE_COLUMNS,
  DEFAULT_DATA_SHEET_TITLE,
  DEFAULT_SPREADSHEET_TITLE,
  SheetRecord,
  SheetTabInfo,
  SpreadsheetInfo,
  USER_ACCOUNTS_HEADERS,
  USER_ACCOUNTS_SHEET_TITLE,
  UserRole,
  UserStatus,
} from '../types';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export class SheetsApiError extends Error {
  status: number;
  code: 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'BAD_REQUEST' | 'UNKNOWN';

  constructor(
    message: string,
    status: number,
    code: 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'BAD_REQUEST' | 'UNKNOWN'
  ) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
    this.code = code;
  }
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    let apiMessage = `Google Sheets request failed (${response.status})`;
    try {
      const errorBody = await response.json();
      if (errorBody?.error?.message) {
        apiMessage = errorBody.error.message;
      }
    } catch {
      // Ignore JSON parsing failure
    }

    if (response.status === 401) {
      throw new SheetsApiError(apiMessage, 401, 'AUTH');
    }
    if (response.status === 403) {
      throw new SheetsApiError(apiMessage, 403, 'PERMISSION');
    }
    if (response.status === 404) {
      throw new SheetsApiError(apiMessage, 404, 'NOT_FOUND');
    }
    if (response.status === 400) {
      throw new SheetsApiError(apiMessage, 400, 'BAD_REQUEST');
    }
    throw new SheetsApiError(apiMessage, response.status, 'UNKNOWN');
  }

  return (await response.json()) as T;
}

export function isSystemSheetTab(title: string): boolean {
  const lower = title.trim().toLowerCase();
  return (
    lower === USER_ACCOUNTS_SHEET_TITLE.toLowerCase() ||
    lower === AUDIT_LOGS_SHEET_TITLE.toLowerCase()
  );
}

/**
 * Extracts a Google Spreadsheet ID from either a full Google Sheets URL
 * or a raw Spreadsheet ID string.
 */
export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{15,80}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Converts a 0-based column index to A1 notation column letters (0 -> A, 25 -> Z, 26 -> AA).
 */
export function columnIndexToLetter(index: number): string {
  let letter = '';
  let n = index;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

/**
 * Escapes a sheet title for safe use in A1 ranges (single quotes doubled).
 */
export function escapeSheetTitle(sheetTitle: string): string {
  const escaped = sheetTitle.replace(/'/g, "''");
  return `'${escaped}'`;
}

function buildHeaderStyleRequest(sheetId: number, colCount: number) {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: 0,
        endRowIndex: 1,
        startColumnIndex: 0,
        endColumnIndex: colCount,
      },
      cell: {
        userEnteredFormat: {
          backgroundColor: { red: 0.945, green: 0.961, blue: 0.976 },
          textFormat: {
            bold: true,
            foregroundColor: { red: 0.059, green: 0.09, blue: 0.165 },
          },
        },
      },
      fields: 'userEnteredFormat(backgroundColor,textFormat)',
    },
  };
}

/**
 * Creates a brand-new People_Data Google Spreadsheet pre-populated with:
 * - Records tab (8 base columns)
 * - User_Accounts tab (login accounts & RBAC roles)
 * - Audit_Logs tab (complete action history)
 */
export async function createSpreadsheet(
  accessToken: string,
  title: string = DEFAULT_SPREADSHEET_TITLE,
  headers: readonly string[] = DEFAULT_BASE_COLUMNS
): Promise<SpreadsheetInfo> {
  const cleanTitle = title.trim() || DEFAULT_SPREADSHEET_TITLE;

  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{
      properties: {
        sheetId: number;
        title: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: cleanTitle },
      sheets: [
        {
          properties: {
            title: DEFAULT_DATA_SHEET_TITLE,
            gridProperties: {
              rowCount: 1000,
              columnCount: Math.max(headers.length + 6, 16),
              frozenRowCount: 1,
            },
          },
        },
        {
          properties: {
            title: USER_ACCOUNTS_SHEET_TITLE,
            gridProperties: {
              rowCount: 500,
              columnCount: USER_ACCOUNTS_HEADERS.length + 2,
              frozenRowCount: 1,
            },
          },
        },
        {
          properties: {
            title: AUDIT_LOGS_SHEET_TITLE,
            gridProperties: {
              rowCount: 2000,
              columnCount: AUDIT_LOGS_HEADERS.length + 2,
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  const dataSheet = created.sheets[0].properties;
  const usersSheet = created.sheets[1].properties;
  const logsSheet = created.sheets[2].properties;

  // Write Row 1 headers across all 3 sheets in a single batchUpdate values call
  await sheetsFetch(
    `${SHEETS_API_BASE}/${created.spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          {
            range: `${escapeSheetTitle(dataSheet.title)}!A1:${columnIndexToLetter(
              headers.length - 1
            )}1`,
            values: [Array.from(headers)],
          },
          {
            range: `${escapeSheetTitle(usersSheet.title)}!A1:${columnIndexToLetter(
              USER_ACCOUNTS_HEADERS.length - 1
            )}1`,
            values: [Array.from(USER_ACCOUNTS_HEADERS)],
          },
          {
            range: `${escapeSheetTitle(logsSheet.title)}!A1:${columnIndexToLetter(
              AUDIT_LOGS_HEADERS.length - 1
            )}1`,
            values: [Array.from(AUDIT_LOGS_HEADERS)],
          },
        ],
      }),
    }
  );

  // Style all 3 header rows consistently
  await sheetsFetch(
    `${SHEETS_API_BASE}/${created.spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          buildHeaderStyleRequest(dataSheet.sheetId, headers.length),
          buildHeaderStyleRequest(usersSheet.sheetId, USER_ACCOUNTS_HEADERS.length),
          buildHeaderStyleRequest(logsSheet.sheetId, AUDIT_LOGS_HEADERS.length),
        ],
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties.title,
    spreadsheetUrl: created.spreadsheetUrl,
    sheets: created.sheets.map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
      rowCount: s.properties.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties.gridProperties?.columnCount ?? 26,
    })),
  };
}

/**
 * Fetches spreadsheet metadata and real sheet tab names (never hardcoding Sheet1).
 */
export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetInfo> {
  const fields = encodeURIComponent(
    'spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))'
  );

  const data = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{
      properties: {
        sheetId: number;
        title: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(`${SHEETS_API_BASE}/${spreadsheetId}?fields=${fields}`, accessToken);

  const sheets: SheetTabInfo[] = (data.sheets || []).map((s) => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
    rowCount: s.properties.gridProperties?.rowCount ?? 1000,
    columnCount: s.properties.gridProperties?.columnCount ?? 26,
  }));

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets,
  };
}

/**
 * Ensures User_Accounts and Audit_Logs sheet tabs exist in an existing spreadsheet (e.g. People_Data).
 * Returns updated spreadsheet metadata.
 */
export async function ensureSystemSheets(
  accessToken: string,
  spreadsheetId: string,
  existingSheets: SheetTabInfo[]
): Promise<{
  spreadsheet: SpreadsheetInfo;
  createdUsersSheet: boolean;
  createdAuditSheet: boolean;
}> {
  const hasUsers = existingSheets.some(
    (s) => s.title.toLowerCase() === USER_ACCOUNTS_SHEET_TITLE.toLowerCase()
  );
  const hasAudit = existingSheets.some(
    (s) => s.title.toLowerCase() === AUDIT_LOGS_SHEET_TITLE.toLowerCase()
  );

  const addSheetRequests: Array<Record<string, unknown>> = [];
  if (!hasUsers) {
    addSheetRequests.push({
      addSheet: {
        properties: {
          title: USER_ACCOUNTS_SHEET_TITLE,
          gridProperties: {
            rowCount: 500,
            columnCount: USER_ACCOUNTS_HEADERS.length + 2,
            frozenRowCount: 1,
          },
        },
      },
    });
  }
  if (!hasAudit) {
    addSheetRequests.push({
      addSheet: {
        properties: {
          title: AUDIT_LOGS_SHEET_TITLE,
          gridProperties: {
            rowCount: 2000,
            columnCount: AUDIT_LOGS_HEADERS.length + 2,
            frozenRowCount: 1,
          },
        },
      },
    });
  }

  if (addSheetRequests.length > 0) {
    await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({ requests: addSheetRequests }),
    });
  }

  const updatedMeta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const usersTab = updatedMeta.sheets.find(
    (s) => s.title.toLowerCase() === USER_ACCOUNTS_SHEET_TITLE.toLowerCase()
  );
  const auditTab = updatedMeta.sheets.find(
    (s) => s.title.toLowerCase() === AUDIT_LOGS_SHEET_TITLE.toLowerCase()
  );

  const headerWrites: Array<{ range: string; values: string[][] }> = [];
  const styleRequests: Array<Record<string, unknown>> = [];

  if (!hasUsers && usersTab) {
    headerWrites.push({
      range: `${escapeSheetTitle(usersTab.title)}!A1:${columnIndexToLetter(
        USER_ACCOUNTS_HEADERS.length - 1
      )}1`,
      values: [Array.from(USER_ACCOUNTS_HEADERS)],
    });
    styleRequests.push(
      buildHeaderStyleRequest(usersTab.sheetId, USER_ACCOUNTS_HEADERS.length)
    );
  }

  if (!hasAudit && auditTab) {
    headerWrites.push({
      range: `${escapeSheetTitle(auditTab.title)}!A1:${columnIndexToLetter(
        AUDIT_LOGS_HEADERS.length - 1
      )}1`,
      values: [Array.from(AUDIT_LOGS_HEADERS)],
    });
    styleRequests.push(
      buildHeaderStyleRequest(auditTab.sheetId, AUDIT_LOGS_HEADERS.length)
    );
  }

  if (headerWrites.length > 0) {
    await sheetsFetch(
      `${SHEETS_API_BASE}/${spreadsheetId}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: headerWrites,
        }),
      }
    );
  }

  if (styleRequests.length > 0) {
    await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({ requests: styleRequests }),
    });
  }

  return {
    spreadsheet: updatedMeta,
    createdUsersSheet: !hasUsers,
    createdAuditSheet: !hasAudit,
  };
}

/**
 * Reads all rows from a data sheet tab, returning header names and exact row-indexed records.
 */
export async function readSheetData(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<{ headers: string[]; records: SheetRecord[] }> {
  const range = encodeURIComponent(`${escapeSheetTitle(sheetTitle)}!A1:ZZ`);
  const data = await sheetsFetch<{
    values?: string[][];
  }>(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );

  const rows = data.values || [];
  if (rows.length === 0) {
    return { headers: [], records: [] };
  }

  const rawHeaders = rows[0] || [];
  const seen = new Map<string, number>();
  const headers: string[] = [];

  for (let i = 0; i < rawHeaders.length; i++) {
    const base = (rawHeaders[i] || '').trim() || `Column ${i + 1}`;
    const key = base.toLowerCase();
    const count = seen.get(key) || 0;
    seen.set(key, count + 1);
    headers.push(count === 0 ? base : `${base} (${count + 1})`);
  }

  const records: SheetRecord[] = [];
  for (let r = 1; r < rows.length; r++) {
    const rowArr = rows[r] || [];
    const hasAnyContent = rowArr.some((cell) => (cell ?? '').toString().trim() !== '');
    if (!hasAnyContent) continue;

    const values: Record<string, string> = {};
    headers.forEach((header, colIdx) => {
      values[header] = (rowArr[colIdx] ?? '').toString();
    });

    records.push({
      rowIndex: r + 1,
      values,
    });
  }

  return { headers, records };
}

/**
 * Writes the default base column headers into Row 1 of an empty sheet tab.
 */
export async function initializeHeaders(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  sheetId: number,
  headers: readonly string[] = DEFAULT_BASE_COLUMNS
): Promise<void> {
  const endCol = columnIndexToLetter(headers.length - 1);
  const range = encodeURIComponent(`${escapeSheetTitle(sheetTitle)}!A1:${endCol}1`);

  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [Array.from(headers)],
      }),
    }
  );

  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          updateSheetProperties: {
            properties: {
              sheetId,
              gridProperties: { frozenRowCount: 1 },
            },
            fields: 'gridProperties.frozenRowCount',
          },
        },
        buildHeaderStyleRequest(sheetId, headers.length),
      ],
    }),
  });
}

/**
 * Appends a new record row using RAW valueInputOption so leading zeros in phone numbers are preserved.
 */
export async function appendRow(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  headers: string[],
  valuesMap: Record<string, string>
): Promise<void> {
  const rowValues = headers.map((h) => (valuesMap[h] ?? '').trim());
  const endCol = columnIndexToLetter(Math.max(headers.length - 1, 0));
  const range = encodeURIComponent(`${escapeSheetTitle(sheetTitle)}!A:${endCol}`);

  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [rowValues],
      }),
    }
  );
}

/**
 * Updates an exact 1-based row in the active Google Sheet tab.
 */
export async function updateRow(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rowIndex: number,
  headers: string[],
  valuesMap: Record<string, string>
): Promise<void> {
  const rowValues = headers.map((h) => (valuesMap[h] ?? '').trim());
  const endCol = columnIndexToLetter(Math.max(headers.length - 1, 0));
  const range = encodeURIComponent(
    `${escapeSheetTitle(sheetTitle)}!A${rowIndex}:${endCol}${rowIndex}`
  );

  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [rowValues],
      }),
    }
  );
}

/**
 * Permanently deletes one or more 1-based rows from a sheet tab in descending order so indices remain valid.
 */
export async function deleteRows(
  accessToken: string,
  spreadsheetId: string,
  sheetId: number,
  rowIndices: number[]
): Promise<void> {
  if (rowIndices.length === 0) return;

  const sortedDesc = [...new Set(rowIndices)].sort((a, b) => b - a);
  const requests = sortedDesc.map((rowIndex) => ({
    deleteDimension: {
      range: {
        sheetId,
        dimension: 'ROWS',
        startIndex: rowIndex - 1,
        endIndex: rowIndex,
      },
    },
  }));

  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  });
}

/**
 * Adds a new column header into Row 1 at the next available column index, expanding grid columns if needed.
 */
export async function addColumn(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  sheetId: number,
  currentColCount: number,
  gridColumnCount: number,
  columnName: string
): Promise<void> {
  const nextColIndex = currentColCount;

  if (nextColIndex >= gridColumnCount) {
    await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            appendDimension: {
              sheetId,
              dimension: 'COLUMNS',
              length: 5,
            },
          },
        ],
      }),
    });
  }

  const colLetter = columnIndexToLetter(nextColIndex);
  const range = encodeURIComponent(`${escapeSheetTitle(sheetTitle)}!${colLetter}1`);

  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [[columnName.trim()]],
      }),
    }
  );

  await sheetsFetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          repeatCell: {
            range: {
              sheetId,
              startRowIndex: 0,
              endRowIndex: 1,
              startColumnIndex: nextColIndex,
              endColumnIndex: nextColIndex + 1,
            },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.945, green: 0.961, blue: 0.976 },
                textFormat: { bold: true },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        },
      ],
    }),
  });
}

// --- User_Accounts Sheet CRUD inside People_Data ---

function serializeUserRow(user: AppUser): string[] {
  return [
    user.id,
    user.username,
    user.fullName,
    user.email,
    user.role,
    user.status,
    user.passwordHash,
    user.passwordSalt,
    user.createdAt,
    user.createdBy,
    user.lastLoginAt || '',
    user.isPrimaryOwner ? 'true' : 'false',
  ];
}

function normalizeRole(raw: string): UserRole {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'admin' || lower === 'editor' || lower === 'viewer') {
    return lower;
  }
  return 'viewer';
}

function normalizeStatus(raw: string): UserStatus {
  return (raw || '').trim().toLowerCase() === 'disabled' ? 'disabled' : 'active';
}

export async function readUserAccountsSheet(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string = USER_ACCOUNTS_SHEET_TITLE
): Promise<AppUser[]> {
  const range = encodeURIComponent(`${escapeSheetTitle(tabTitle)}!A1:L`);
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );

  const rows = data.values || [];
  if (rows.length <= 1) return [];

  const users: AppUser[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const id = (row[0] || '').trim();
    const username = (row[1] || '').trim();
    if (!id && !username) continue;

    users.push({
      id: id || `usr_row_${r + 1}`,
      rowIndex: r + 1,
      username,
      fullName: (row[2] || '').trim() || username,
      email: (row[3] || '').trim().toLowerCase(),
      role: normalizeRole(row[4] || ''),
      status: normalizeStatus(row[5] || ''),
      passwordHash: (row[6] || '').trim(),
      passwordSalt: (row[7] || '').trim(),
      createdAt: (row[8] || '').trim() || new Date().toISOString(),
      createdBy: (row[9] || '').trim() || 'system',
      lastLoginAt: (row[10] || '').trim() || undefined,
      isPrimaryOwner: (row[11] || '').trim().toLowerCase() === 'true',
    });
  }

  return users;
}

export async function appendUserAccountRow(
  accessToken: string,
  spreadsheetId: string,
  user: AppUser,
  tabTitle: string = USER_ACCOUNTS_SHEET_TITLE
): Promise<void> {
  const range = encodeURIComponent(`${escapeSheetTitle(tabTitle)}!A:L`);
  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [serializeUserRow(user)],
      }),
    }
  );
}

export async function updateUserAccountRow(
  accessToken: string,
  spreadsheetId: string,
  rowIndex: number,
  user: AppUser,
  tabTitle: string = USER_ACCOUNTS_SHEET_TITLE
): Promise<void> {
  const range = encodeURIComponent(
    `${escapeSheetTitle(tabTitle)}!A${rowIndex}:L${rowIndex}`
  );
  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [serializeUserRow(user)],
      }),
    }
  );
}

export async function deleteUserAccountRow(
  accessToken: string,
  spreadsheetId: string,
  userAccountsSheetId: number,
  rowIndex: number
): Promise<void> {
  await deleteRows(accessToken, spreadsheetId, userAccountsSheetId, [rowIndex]);
}

// --- Audit_Logs Sheet Read / Append inside People_Data ---

function serializeAuditRow(entry: AuditLogEntry): string[] {
  return [
    entry.id,
    entry.timestamp,
    entry.actorUsername,
    entry.actorName,
    entry.actorRole,
    entry.category,
    entry.action,
    entry.target,
    entry.details,
    entry.status,
  ];
}

function normalizeAuditCategory(raw: string): AuditCategory {
  const upper = (raw || '').trim().toUpperCase();
  if (
    upper === 'AUTH' ||
    upper === 'SPREADSHEET' ||
    upper === 'RECORD' ||
    upper === 'COLUMN' ||
    upper === 'EXPORT' ||
    upper === 'USER'
  ) {
    return upper;
  }
  return 'RECORD';
}

function normalizeAuditStatus(raw: string): AuditStatus {
  const upper = (raw || '').trim().toUpperCase();
  if (upper === 'FAILED' || upper === 'DENIED') return upper;
  return 'SUCCESS';
}

export async function readAuditLogsSheet(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string = AUDIT_LOGS_SHEET_TITLE
): Promise<AuditLogEntry[]> {
  const range = encodeURIComponent(`${escapeSheetTitle(tabTitle)}!A1:J`);
  const data = await sheetsFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );

  const rows = data.values || [];
  if (rows.length <= 1) return [];

  const entries: AuditLogEntry[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const id = (row[0] || '').trim();
    const action = (row[6] || '').trim();
    if (!id && !action) continue;

    const rawRole = (row[4] || '').trim().toLowerCase();
    const actorRole: UserRole | 'system' =
      rawRole === 'admin' || rawRole === 'editor' || rawRole === 'viewer'
        ? rawRole
        : 'system';

    entries.push({
      id: id || `log_row_${r + 1}`,
      timestamp: (row[1] || '').trim() || new Date().toISOString(),
      actorUsername: (row[2] || '').trim() || 'unknown',
      actorName: (row[3] || '').trim() || 'Unknown User',
      actorRole,
      category: normalizeAuditCategory(row[5] || ''),
      action: action || 'EVENT',
      target: (row[7] || '').trim(),
      details: (row[8] || '').trim(),
      status: normalizeAuditStatus(row[9] || ''),
      syncedToSheet: true,
    });
  }

  // Return newest first
  return entries.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}

export async function appendAuditLogRows(
  accessToken: string,
  spreadsheetId: string,
  entries: AuditLogEntry[],
  tabTitle: string = AUDIT_LOGS_SHEET_TITLE
): Promise<void> {
  if (entries.length === 0) return;

  // Append oldest-to-newest so chronological order is preserved in the Google Sheet
  const chronological = [...entries].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  const range = encodeURIComponent(`${escapeSheetTitle(tabTitle)}!A:J`);
  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        values: chronological.map(serializeAuditRow),
      }),
    }
  );
}

/**
 * Clears all audit log data rows (A2:J) from the Audit_Logs sheet while preserving Row 1 headers.
 */
export async function clearAuditLogsSheet(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string = AUDIT_LOGS_SHEET_TITLE
): Promise<void> {
  const range = encodeURIComponent(`${escapeSheetTitle(tabTitle)}!A2:J`);
  await sheetsFetch(
    `${SHEETS_API_BASE}/${spreadsheetId}/values/${range}:clear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}
