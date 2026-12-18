async function checkChatGPT(signIn) {
  try {
    const { accountKey, model, efforts } = await signIn.modelPreference()
    if (!model) return { ok: false, message: 'Select a ChatGPT model in a new chat first.' }

    const result = await signIn.requestText({
      accountKey, model, effort: efforts?.[model],
      prompt: 'Reply with exactly "Hello, Redstein!"',
    })
    if (result.error === 'usage-limit') return { ok: false, message: 'ChatGPT usage limit reached.' }
    if (result.error === 'plan-ineligible') return { ok: false, message: 'This ChatGPT account is not eligible for plan access.' }
    if (result.error === 'model-unavailable') return { ok: false, message: 'Select an available ChatGPT model in a new chat.' }
    if (result.error === 'effort-unavailable') return { ok: false, message: 'Select an available ChatGPT intelligence level in a new chat.' }
    if (result.error === 'catalog-unavailable') return { ok: false, message: 'Could not load ChatGPT models. Try again.' }
    if (result.error === 'rate-limit') return { ok: false, message: 'Too many ChatGPT requests. Try again later.' }
    if (result.error === 'usage-unavailable' || result.error === 'service-unavailable') {
      return { ok: false, message: 'ChatGPT is temporarily unavailable. Try again later.' }
    }
    if (result.error === 'timeout') return { ok: false, message: 'The ChatGPT request timed out.' }
    if (result.error === 'unauthorized') return { ok: false, message: 'Check your ChatGPT sign-in and plan access.' }
    if (result.error === 'unavailable') return { ok: false, message: 'Check your connection and saved ChatGPT model and level.' }
    if (result.error) return { ok: false, message: 'The ChatGPT request did not complete successfully.' }
    if (result.text.trim() !== 'Hello, Redstein!') {
      return { ok: false, message: 'ChatGPT completed the request but returned unexpected text.' }
    }
    return { ok: true, message: 'ChatGPT check passed. Received the expected reply.' }
  } catch {
    return { ok: false, message: 'Check your ChatGPT sign-in and plan access in AI connections.' }
  }
}

module.exports = { checkChatGPT }
