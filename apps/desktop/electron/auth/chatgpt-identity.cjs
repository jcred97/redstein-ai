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

async function verifyAccount(attempt, code, fetchImpl) {
  const { signal } = attempt.controller
  const response = await fetchImpl(issuer + '/api/accounts/oauth/token', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: attempt.clientId,
      code_verifier: attempt.verifier,
      redirect_uri: attempt.redirectUri,
      resource: 'https://api.openai.com/v1',
    }),
  })
  if (response.status === 400 || response.status === 401) return null
  if (!response.ok) throw new Error('Token request failed')
  const tokens = await response.json()
  if (typeof tokens?.id_token !== 'string' || !tokens.id_token) return null
  if (!Number.isSafeInteger(tokens.expires_in) || tokens.expires_in <= 0) return null
  const expiresAt = Date.now() + tokens.expires_in * 1000

  signal.throwIfAborted()
  const keys = await fetchImpl(issuer + '/.well-known/jwks.json', { redirect: 'error', signal })
  if (!keys.ok) throw new Error('Signing keys unavailable')
  const jwks = await keys.json()
  const { createLocalJWKSet, jwtVerify } = await import('jose')
  try {
    const { payload, protectedHeader } = await jwtVerify(tokens.id_token, createLocalJWKSet(jwks), {
      algorithms: ['RS256'],
      issuer,
      audience: attempt.clientId,
      requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
    })
    if (!displayText(protectedHeader.kid) || !displayText(payload.sub) || payload.nonce !== attempt.nonce) return null
    if (payload.iat > Date.now() / 1000 + 60) return null
    if (payload.azp !== undefined && payload.azp !== attempt.clientId) return null
    if (Array.isArray(payload.aud) && payload.aud.length > 1 && !payload.azp) return null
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
  } catch {
    return null
  }
}

module.exports = { verifyAccount, validSession }
