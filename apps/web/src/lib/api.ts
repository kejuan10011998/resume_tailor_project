/**
 * Get the auth token from the session to send with API requests.
 * Use from client after getSession() or useSession().
 */
export function getApiHeaders(accessToken: string | undefined): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  return headers;
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
