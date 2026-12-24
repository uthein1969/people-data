import { isNrcOrPassportColumn, SheetRecord, ValidationResult } from '../types';

/** Normalizes phone numbers by removing spaces, dashes, and parentheses */
export function normalizePhone(input: string): string {
  return input.replace(/[\s\-().]/g, '');
}

/** Normalizes NRC or Passport string for duplicate comparisons */
export function normalizeNrc(input: string): string {
  return input.replace(/\s+/g, '').toLowerCase();
}

export function isBaseRequiredColumn(colName: string): boolean {
  const key = colName.trim().toLowerCase();
  return [
    'sr no',
    'phone no',
    'name',
    'father name',
    'address',
  ].includes(key);
}

/**
 * Validates mobile and landline phone numbers.
 * Accepts: 09xxxxxxxxx (9-11 digits), +959xxxxxxxxx, 959xxxxxxxxx, or standard 7-15 digit numbers.
 */
function isValidPhoneNumber(raw: string): boolean {
  const cleaned = normalizePhone(raw);
  if (!/^\+?\d{7,15}$/.test(cleaned)) {
    return false;
  }
  if (cleaned.startsWith('09') && (cleaned.length < 9 || cleaned.length > 11)) {
    return false;
  }
  return true;
}

/**
 * Validates standard NRC format: (1-14)/Township(N|C|AC|NC|V|M|E|P|TH)123456
 * Example: 12/MaYaKa(N)123456
 */
function isValidNrcNumber(raw: string): boolean {
  const normalized = raw.trim().replace(/\s+/g, '');
  const nrcPattern =
    /^(1[0-4]|[1-9])\/[A-Za-z]{2,12}\((N|C|AC|NC|V|M|E|P|TH)\)\d{6}$/i;
  return nrcPattern.test(normalized);
}

/**
 * Validates standard Passport number format (5-20 alphanumeric characters, optional hyphens).
 * Examples: MA123456, M1234567, P12345678
 */
function isValidPassportNumber(raw: string): boolean {
  const normalized = raw.trim().replace(/\s+/g, '');
  return /^[A-Za-z0-9][A-Za-z0-9\-]{4,19}$/.test(normalized) && /\d/.test(normalized);
}

/**
 * Validates a record's values across all columns and checks for duplicates against existing sheet rows.
 */
export function validateRecord(
  headers: string[],
  values: Record<string, string>,
  existingRecords: SheetRecord[],
  editingRowIndex: number | null
): ValidationResult {
  const errors: Record<string, string> = {};
  const warnings: Record<string, string> = {};

  const otherRecords = existingRecords.filter((r) => r.rowIndex !== editingRowIndex);

  for (const header of headers) {
    const key = header.trim().toLowerCase();
    const rawVal = (values[header] ?? '').trim();

    if (key === 'sr no') {
      if (!rawVal) {
        errors[header] = 'Sr No is required.';
      } else if (!/^[A-Za-z0-9\-_]{1,20}$/.test(rawVal)) {
        errors[header] = 'Sr No must be a valid number or short identifier.';
      } else {
        const dupSr = otherRecords.find(
          (r) => (r.values[header] ?? '').trim().toLowerCase() === rawVal.toLowerCase()
        );
        if (dupSr) {
          warnings[header] = `Sr No "${rawVal}" already exists on Row ${dupSr.rowIndex}.`;
        }
      }
      continue;
    }

    if (key === 'phone no') {
      if (!rawVal) {
        errors[header] = 'Phone No is required.';
      } else if (!isValidPhoneNumber(rawVal)) {
        errors[header] = 'Invalid phone format (e.g. 09791234567 or +959791234567).';
      } else {
        const normPhone = normalizePhone(rawVal);
        const dupPhone = otherRecords.find(
          (r) => normalizePhone(r.values[header] ?? '') === normPhone
        );
        if (dupPhone) {
          warnings[header] = `This Phone No already exists on Row ${dupPhone.rowIndex}.`;
        }
      }
      continue;
    }

    if (key === 'name') {
      if (!rawVal) {
        errors[header] = 'Name is required.';
      } else if (rawVal.length < 2) {
        errors[header] = 'Name must be at least 2 characters.';
      } else if (/^\d+$/.test(rawVal)) {
        errors[header] = 'Name cannot contain only numbers.';
      }
      continue;
    }

    if (isNrcOrPassportColumn(header)) {
      if (rawVal) {
        if (!isValidNrcNumber(rawVal) && !isValidPassportNumber(rawVal)) {
          errors[header] =
            'Enter a valid NRC (e.g. 12/MaYaKa(N)123456) or Passport No (e.g. MA123456).';
        } else {
          const normId = normalizeNrc(rawVal);
          const dupId = otherRecords.find(
            (r) => normalizeNrc(r.values[header] ?? '') === normId
          );
          if (dupId) {
            errors[header] = `Duplicate NRC No / Passport found on Row ${dupId.rowIndex}.`;
          }
        }
      }
      continue;
    }

    if (key === 'father name') {
      if (!rawVal) {
        errors[header] = 'Father Name is required.';
      } else if (rawVal.length < 2) {
        errors[header] = 'Father Name must be at least 2 characters.';
      }
      continue;
    }

    if (key === 'address') {
      if (!rawVal) {
        errors[header] = 'Address is required.';
      } else if (rawVal.length < 4) {
        errors[header] = 'Address must be at least 4 characters.';
      }
      continue;
    }

    if (rawVal.length > 500) {
      errors[header] = 'Maximum length is 500 characters.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates a new dynamic column name before adding it to Row 1 of Google Sheets.
 */
export function validateNewColumnName(
  name: string,
  existingHeaders: string[]
): string | null {
  const trimmed = name.trim();
  if (!trimmed) {
    return 'Please enter a column name.';
  }
  if (trimmed.length > 40) {
    return 'Column name must be 40 characters or fewer.';
  }
  if (/[!:*?[\]\\/]/.test(trimmed)) {
    return 'Column name cannot contain special characters (! : * ? / \\).';
  }
  const exists = existingHeaders.some(
    (h) => h.trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (exists) {
    return `Column "${trimmed}" already exists.`;
  }
  return null;
}

/**
 * Suggests the next numeric Sr No based on existing rows.
 */
export function getNextSrNo(headers: string[], records: SheetRecord[]): string {
  const srHeader = headers.find((h) => h.trim().toLowerCase() === 'sr no');
  if (!srHeader) return '1';

  let maxNum = 0;
  for (const rec of records) {
    const raw = (rec.values[srHeader] ?? '').trim();
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1);
}

/**
 * Audits all rows currently loaded in the spreadsheet to identify rows with missing/invalid required fields or duplicates.
 */
export function auditAllRecords(
  headers: string[],
  records: SheetRecord[]
): Map<number, ValidationResult> {
  const resultMap = new Map<number, ValidationResult>();
  for (const rec of records) {
    const validation = validateRecord(headers, rec.values, records, rec.rowIndex);
    if (!validation.isValid || Object.keys(validation.warnings).length > 0) {
      resultMap.set(rec.rowIndex, validation);
    }
  }
  return resultMap;
}
