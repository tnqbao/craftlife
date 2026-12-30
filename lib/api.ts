const base=(process.env.NEXT_PUBLIC_API_URL || 'https://api-craftlife.gauas.com').replace(/\/+$/,'');
export function apiFetch(path: string, init: RequestInit={}) {
  return fetch(base + path, {...init, credentials: 'include'});
}
