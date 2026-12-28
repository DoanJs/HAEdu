import { HttpsError } from 'firebase-functions/v2/https';

// Optional for old documents/clients; explicit empty text is a deliberate clear.
export const MAX_TEACHING_METHOD_LENGTH = 8000;
export function teachingMethodPatch(value: unknown): { teachingMethod?: string } {
  if (value === undefined) return {};
  if (typeof value !== 'string' || value.trim().length > MAX_TEACHING_METHOD_LENGTH)
    throw new HttpsError('invalid-argument', 'Cách dạy phải là văn bản tối đa 8.000 ký tự.');
  return { teachingMethod: value.trim() };
}
