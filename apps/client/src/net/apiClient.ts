import type {
  AuthResponse,
  CharactersListResponse,
  CharacterSummary,
  CreateCharacterResponse,
  Gender,
  SectId,
} from '@inksnow/shared';

const TOKEN_STORAGE_KEY = 'inksnow_auth_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
  } & T;
  if (!res.ok) {
    throw new Error(data.error ?? `请求失败 (${res.status})`);
  }
  return data;
}

export async function registerAccount(
  username: string,
  password: string,
): Promise<AuthResponse> {
  const data = await requestJson<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(data.token);
  return data;
}

export async function loginAccount(
  username: string,
  password: string,
): Promise<AuthResponse> {
  const data = await requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(data.token);
  return data;
}

export async function fetchCharacters(
  token: string,
): Promise<CharacterSummary[]> {
  const data = await requestJson<CharactersListResponse>(
    '/api/characters',
    { method: 'GET' },
    token,
  );
  return data.characters;
}

export async function createCharacter(
  token: string,
  name: string,
  sect: SectId = 'blade',
  gender: Gender = 'male',
): Promise<CharacterSummary> {
  const data = await requestJson<CreateCharacterResponse>(
    '/api/characters',
    {
      method: 'POST',
      body: JSON.stringify({ name, sect, gender }),
    },
    token,
  );
  return data.character;
}

export async function deleteCharacter(
  token: string,
  characterId: string,
): Promise<void> {
  await requestJson<{ ok: boolean }>(
    `/api/characters/${encodeURIComponent(characterId)}`,
    { method: 'DELETE' },
    token,
  );
}
