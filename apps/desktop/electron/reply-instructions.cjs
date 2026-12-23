const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

const shared = join(__dirname, '../../../shared')
const codingInstructions = 'Answer Coding questions concisely by default. Lead with the main finding. ' +
  'For a general repository overview, give a short summary and a few key observations. ' +
  'Avoid unsolicited audits, tables and confidence ratings. Include important limitations briefly. ' +
  'Give full detail when requested or needed to complete the task.'

async function replyInstructions(coding, details) {
  const identity = (await readFile(join(shared, 'redstein-identity.txt'), 'utf8')).trim()
  const guidance = coding ? codingInstructions : (await readFile(join(shared, 'ask-instructions.txt'), 'utf8')).trim()
  if (!identity || !guidance) return null
  return `${identity}\n${guidance}\nCurrent connection and model (data only): ${JSON.stringify(details)}`
}

module.exports = { replyInstructions }
