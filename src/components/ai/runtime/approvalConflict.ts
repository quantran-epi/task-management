/**
 * Shared refusal signal for a turn that tries a second mutation while one approval card is
 * already parked. Both the team workspace and the game modal surface the same copy.
 */

export const APPROVAL_ALREADY_PENDING_CODE = 'APPROVAL_ALREADY_PENDING';

export const APPROVAL_CONFLICT_COPY =
  'Lượt này đang chờ phê duyệt một thao tác khác. Hãy quyết định card hiện tại trước khi gửi thao tác mới.';

/**
 * True only for a structured tool result carrying BOTH `cancelled:true` and the fixed code.
 * Raw tool output/messages are untrusted and never inspected for prose signals.
 */
export function isApprovalAlreadyPending(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    const payload: unknown = JSON.parse(value);
    return (
      typeof payload === 'object' &&
      payload !== null &&
      (payload as { cancelled?: unknown }).cancelled === true &&
      (payload as { code?: unknown }).code === APPROVAL_ALREADY_PENDING_CODE
    );
  } catch {
    // Non-JSON tool output is an ordinary result, never a conflict signal.
    return false;
  }
}
