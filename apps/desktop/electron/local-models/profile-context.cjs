const optOut = /\b(?:don'?t|do not|never|without|ignore|skip|avoid|omit|exclude|no)\b[^.!?]{0,60}\b(?:profile|(?:saved|personal) (?:info(?:rmation)?|details|data)|personali[sz]\w*|my (?:(?:full|preferred|legal) name|name|birthday|age|occupation|country|time zone|background|details|information))\b/
const replacement = /\b(?:my (?:full name|preferred name|name|age|birthday|occupation|country|time ?zone|preferred language) (?:is|was)|call me (?!by\b)[a-z])/
const literalOutput = /\b(?:translate|translation|verbatim|(?:reply|respond|output|return|print|say) (?:with )?(?:only|exactly|just)|(?:json|code|number) only)\b/
const languageRequest = /\b(?:in|using|use|speak) (?:english|tagalog|filipino|spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|hindi|welsh)\b/
const fieldName = 'full name|preferred name|name|age|birthday|occupation|country|region|time ?zone'
const fieldList = new RegExp('\\bmy (?:' + fieldName + ')(?:(?:, (?:and )?| and )(?:' + fieldName + ')\\b)+', 'g')
const programming = /\b(?:programming|coding|software|developer|salesforce|python|apex|lwc|javascript|typescript|java|react|sql)\b/
const professional = /\b(?:career|jobs?|occupation|profession|work experience|professional|skills?|resume|cv)\b/
const personalBackground = /\b(?:my (?:background|experience|skills|interests|hobbies|career)|based on (?:what you know about )?me|about me|my profile)\b/
const commonWords = new Set([
  'what', 'when', 'where', 'which', 'with', 'that', 'this', 'from', 'about', 'based', 'know', 'have',
  'would', 'could', 'should', 'please', 'explain', 'help', 'using', 'your', 'profile', 'experience',
  'background', 'interests', 'recommend', 'suggest', 'learning', 'learn', 'like', 'plan', 'make', 'give',
  'tell', 'want', 'need', 'enjoy', 'write', 'personal', 'some', 'more', 'will', 'into', 'answer',
])

function normalize(text) {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
}

function isIdentityQuestion(text) {
  const request = text
    .replace(/^(?:hi|hey|hello)[,!. ]+/, '')
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/, '')
    .replace(/(?:,? please)?[?!. ]*$/, '')
  return /^(?:who am i|do you know (?:me|who i am)|what do you know about me|describe me|tell me (?:who i am|(?:a (?:bit|little) )?about myself|what you know about me))$/.test(request)
}

function relevantExcerpts(about, question, occupation, introduction, identity) {
  const technical = programming.test(question) || (introduction && programming.test(normalize(occupation)))
  const career = professional.test(question)
  const hobbies = /\b(?:what are|list|describe) my (?:hobbies|interests)\b/.test(question)
  const topics = question.match(/[a-z]{4,}/g) ?? []
  const keywords = new Set(topics.filter(word => !commonWords.has(word)))
  const seen = new Set([normalize(occupation)])
  const excerpts = []
  for (const part of about.split(/(?<=[.!?])\s+|[\r\n;]+/)) {
    const sentence = part.trim()
    if (!sentence || sentence.length > 240) continue
    const text = normalize(sentence)
    const key = text.replace(/[.!?]+$/, '').replace(/^i(?: am|'m) (?:an? )?/, '')
    if (seen.has(key)) continue
    const topicMatch = !technical && !career && (text.match(/[a-z]{4,}/g) ?? []).some(word => keywords.has(word))
    const interest = hobbies && /\b(?:i (?:like|love|enjoy)|my hobbies|my interests)\b/.test(text)
    if (identity) {
      if (!/^(?:i (?:work|study|use|have experience|enjoy|like|love|build|play|paint|write|learn)|i(?: am|'m) (?:learning|studying|working|interested in)|my (?:hobbies|interests|skills))\b/.test(text)) continue
    } else if (!topicMatch && !interest && !(technical && programming.test(text)) && !(career && professional.test(text))) continue
    seen.add(key)
    excerpts.push(sentence)
    if (excerpts.length === 3) break
  }
  return excerpts.join(' ')
}

function selectProfileContext(question, profile) {
  if (typeof question !== 'string' || !profile) return {}
  const unquoted = question.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)/g, ' ')
  const text = normalize(unquoted).replace(fieldList, list => list.replace(/, (?:and )?| and /g, ' and my '))
  if (!text || optOut.test(text) || literalOutput.test(text) || replacement.test(text)) return {}
  if (/^(?:what(?:'s| is) |calculate )?[\d\s+*/×÷=().?-]+$/.test(text)) return {}

  const result = {}
  function field(key) {
    return typeof profile[key] === 'string' ? profile[key].trim() : ''
  }
  function include(key) {
    const value = field(key)
    if (value) result[key] = value
  }

  const introduction = /\b(?:introduce me(?! to\b)|my (?:professional )?(?:bio|resume|cv)|(?:write|draft) (?:me )?(?:a |my )?professional introduction)\b/.test(text)
    && !/\bfor (?!me\b)/.test(text)
  const identity = isIdentityQuestion(normalize(question))
  const tailored = personalBackground.test(text) || introduction
  const career = introduction || (professional.test(text) && (tailored || /\b(?:my country|for me)\b/.test(text)))
  if (identity || introduction || /\bmy (?:full|legal) name\b/.test(text)) include('fullName')
  if (identity || /^(?:hello|hi|hey|good (?:morning|afternoon|evening))[!,.? ]*$/.test(text) ||
      /\b(?:my (?:preferred )?name|what (?:should|do) you call me|greet me)\b/.test(text)) include('preferredName')
  if (/\b(?:my (?:age|birthday|birth ?date|date of birth)|how old (?:am|was|will) i|when was i born)\b/.test(text)) include('birthday')
  if (identity || career || (tailored && programming.test(text)) ||
      /\b(?:my (?:occupation|profession|job)|what do i do for (?:a living|work))\b/.test(text)) include('occupation')
  if (identity || /\b(?:my (?:country|region)|where (?:do i live|am i from)|in my area)\b/.test(text)) include('country')
  if (/\b(?:my (?:time ?zone|local time)|what time is it (?:here|for me)|schedule (?:my|me))\b/.test(text)) include('timeZone')
  if (!languageRequest.test(text) && !/\b(?:answer|respond|reply|speak) in \w+/.test(text)) include('language')
  if (identity || tailored || career) {
    const excerpts = relevantExcerpts(field('about'), text, result.occupation ?? '', introduction, identity)
    if (excerpts) result.about = excerpts
  }
  return result
}

module.exports = { selectProfileContext }
