const issuer = 'https://auth.openai.com'

function displayText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function validSession(record, hostId) {
  return record?.version === 1 && record.issuer === issuer && record.hostId === hostId &&
    record.clientId !== 'dynamic_agent_client' &&
    [record.clientId, record.subject, record.idToken, record.accessToken].every(displayText) &&
    (record.refreshToken === null || !!displayText(record.refreshToken)) &&
    [record.email, record.name].every(value => value === null || typeof value === 'string') &&
    Array.isArray(record.scopes) && record.scopes.every(scope => typeof scope === 'string') &&
    Number.isSafeInteger(record.expiresAt) && record.expiresAt > 0
}

function requestTokens(fields, fetchImpl, signal) {
  return fetchImpl(issuer + '/api/accounts/oauth/token', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, resource: 'https://api.openai.com/v1' }),
  })
}

async function verifyIdToken(idToken, clientId, fetchImpl, signal) {
  signal.throwIfAborted()
  const keys = await fetchImpl(issuer + '/.well-known/jwks.json', { redirect: 'error', signal })
  if (!keys.ok) throw new Error('Signing keys unavailable')
  const jwks = await keys.json()
  const { createLocalJWKSet, jwtVerify } = await import('jose')
  try {
    const { payload, protectedHeader } = await jwtVerify(idToken, createLocalJWKSet(jwks), {
      algorithms: ['RS256'],
      issuer,
      audience: clientId,
      requiredClaims: ['exp', 'iat', 'sub'],
    })
    if (!displayText(protectedHeader.kid) || !displayText(payload.sub)) return null
    if (payload.iat > Date.now() / 1000 + 60) return null
    if (payload.azp !== undefined && payload.azp !== clientId) return null
    if (Array.isArray(payload.aud) && payload.aud.length > 1 && !payload.azp) return null
    return payload
  } catch {
    return null
  }
}

async function verifyAccount(attempt, code, fetchImpl) {
  const { signal } = attempt.controller
  const response = await requestTokens({
    grant_type: 'authorization_code',
    code,
    client_id: attempt.clientId,
    code_verifier: attempt.verifier,
    redirect_uri: attempt.redirectUri,
  }, fetchImpl, signal)
  if (response.status === 400 || response.status === 401) return null
  if (!response.ok) throw new Error('Token request failed')
  const tokens = await response.json()
  if (!displayText(tokens?.id_token)) return null
  if (!Number.isSafeInteger(tokens.expires_in) || tokens.expires_in <= 0) return null
  const expiresAt = Date.now() + tokens.expires_in * 1000
  const payload = await verifyIdToken(tokens.id_token, attempt.clientId, fetchImpl, signal)
  if (!payload || !payload.nonce || payload.nonce !== attempt.nonce) return null
  return {
    version: 1,
    issuer,
    hostId: attempt.hostId,
    subject: payload.sub,
    clientId: attempt.clientId,
    name: displayText(payload.name),
    email: displayText(payload.email),
    scopes: typeof tokens.scope === 'string' ? tokens.scope.split(' ').filter(Boolean) : [],
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    idToken: tokens.id_token,
    expiresAt,
  }
}

const rejectedGrants = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused',
])

async function matchesIdentity(session, payload) {
  if (payload?.sub !== session.subject) return false
  const { decodeJwt } = await import('jose')
  const previous = decodeJwt(session.idToken)
  const audiences = value => [value].flat().sort()
  const expected = audiences(previous.aud)
  const actual = audiences(payload.aud)
  return actual.length === expected.length && actual.every((value, i) => value === expected[i]) &&
    (payload.nonce === undefined || payload.nonce === previous.nonce) &&
    (payload.auth_time === undefined || payload.auth_time === previous.auth_time)
}

async function refreshSession(session, fetchImpl, signal = AbortSignal.timeout(15000)) {
  if (!validSession(session, session?.hostId) || !session.refreshToken) return null
  try {
    const response = await requestTokens({
      grant_type: 'refresh_token',
      client_id: session.clientId,
      refresh_token: session.refreshToken,
    }, fetchImpl, signal)
    if (response.status === 400 || response.status === 401) {
      const { error } = await response.json()
      if (rejectedGrants.has(error?.code ?? error)) return null
    }
    if (response.status !== 200) throw new Error('Unexpected refresh status')
    const tokens = await response.json()
    if (!displayText(tokens?.access_token) || tokens.access_token === session.accessToken ||
        !displayText(tokens.refresh_token) || tokens.refresh_token === session.refreshToken ||
        !Number.isSafeInteger(tokens.expires_in) || tokens.expires_in <= 0) return null
    if (tokens.token_type !== undefined && displayText(tokens.token_type)?.toLowerCase() !== 'bearer') return null
    if (tokens.scope !== undefined && typeof tokens.scope !== 'string') return null
    const renewed = {
      ...session,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
      scopes: tokens.scope === undefined ? session.scopes : tokens.scope.split(' ').filter(Boolean),
    }
    if (tokens.id_token !== undefined) {
      if (!displayText(tokens.id_token)) return null
      const payload = await verifyIdToken(tokens.id_token, session.clientId, fetchImpl, signal)
      if (!await matchesIdentity(session, payload)) return null
      renewed.idToken = tokens.id_token
    }
    signal.throwIfAborted()
    return validSession(renewed, session.hostId) && renewed.expiresAt > Date.now() ? renewed : null
  } catch {
    throw new Error('Token refresh failed')
  }
}

module.exports = { verifyAccount, validSession, refreshSession }
