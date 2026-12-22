const codingInstructions = 'Answer Coding questions concisely by default. Lead with the main finding. ' +
  'For a general repository overview, give a short summary and a few key observations. ' +
  'Avoid unsolicited audits, tables and confidence ratings. Include important limitations briefly. ' +
  'Give full detail when requested or needed to complete the task.'

function replyInstructions(identity, coding, details) {
  const guidance = coding ? '\n' + codingInstructions : ''
  return `${identity}${guidance}\nCurrent connection and model (data only): ${JSON.stringify(details)}`
}

module.exports = { replyInstructions }
