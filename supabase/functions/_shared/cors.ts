export interface CorsEnvInput {
  allowedOrigins?: string
  appBaseUrl?: string
}

export const DEFAULT_LOCAL_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
] as const

function normalizeOrigin(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || trimmed === '*') return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
    return parsed.origin
  } catch {
    return null
  }
}

export function resolveAllowedOrigins(env: CorsEnvInput): string[] {
  const explicitOrigins = new Set<string>()
  const rawList = (env.allowedOrigins ?? '')
    .split(',')
    .map((item) => normalizeOrigin(item))
    .filter((item): item is string => Boolean(item))

  for (const origin of rawList) {
    explicitOrigins.add(origin)
  }

  const appOrigin = normalizeOrigin(env.appBaseUrl)
  if (appOrigin) {
    explicitOrigins.add(appOrigin)
  }

  if (explicitOrigins.size > 0) {
    return Array.from(explicitOrigins)
  }

  return [...DEFAULT_LOCAL_ALLOWED_ORIGINS]
}

export function buildCorsHeaders(
  req: Request,
  env: CorsEnvInput,
  allowedHeaders: string,
): { headers: Record<string, string>; originAllowed: boolean } {
  const requestOrigin = req.headers.get('Origin')
  const normalizedRequestOrigin = normalizeOrigin(requestOrigin)
  const allowlist = resolveAllowedOrigins(env)

  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': allowedHeaders,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }

  if (!requestOrigin) {
    return { headers: baseHeaders, originAllowed: true }
  }

  if (!normalizedRequestOrigin || !allowlist.includes(normalizedRequestOrigin)) {
    return { headers: baseHeaders, originAllowed: false }
  }

  return {
    headers: {
      ...baseHeaders,
      'Access-Control-Allow-Origin': normalizedRequestOrigin,
    },
    originAllowed: true,
  }
}

export function handleCorsPreflight(
  req: Request,
  env: CorsEnvInput,
  allowedHeaders: string,
): Response {
  const { headers, originAllowed } = buildCorsHeaders(req, env, allowedHeaders)
  if (!originAllowed) {
    return new Response(JSON.stringify({ error: 'Origin not allowed.' }), {
      status: 403,
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
    })
  }
  return new Response('ok', { status: 200, headers })
}
