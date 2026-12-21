/**
 * User-facing messages for all command error and success paths.
 * Requirements: FLOW-01, FLOW-02, FLOW-03, FLOW-04, ACL-01, ACL-02, LOG-02, LOG-03, REG-01
 */
export const USER_MESSAGES = {
  server_only: 'This command can only be used in a server, not in DMs.',
  not_authorized: 'You do not have permission to use this command.',
  rate_limited: 'You are being rate limited. Please wait before trying again.',
  invalid_amount: 'Invalid amount. Please provide a valid number, e.g. 12.50.',
  out_of_range: 'Amount is out of the allowed range. Please check the minimum and maximum values.',
  no_pending: 'No pending price found. Please use /setprice first.',
  expired: 'Your pending price has expired. Please use /setprice again.',
  mismatched_amount: 'The amount does not match the pending price. Please confirm the correct amount.',
  comerza_error: 'Payment link generation failed. Please try again shortly.',
} as const;
