import { expect, test } from 'vitest'
import { selectProfileContext } from '../electron/local-models/profile-context.cjs'

const profile = Object.freeze({
  fullName: 'Alex Smith', preferredName: 'Lex', birthday: '1995-01-15',
  occupation: 'Salesforce Developer', country: 'Philippines', timeZone: 'Asia/Manila',
  language: 'English', about: 'I have experience with Apex and LWC. I enjoy gaming. I am learning Python.',
})

test.each([
  'Who am I',
  '  WHO   am I?  ',
  'Do you know me?',
  'What do you know about me?',
  'Tell me about myself.',
  'Describe me.',
  'Can you tell me who I am?',
  'Please describe me.',
])('selects a profile summary without birthday or time zone for "%s"', question => {
  expect(selectProfileContext(question, profile)).toStrictEqual({
    fullName: profile.fullName, preferredName: profile.preferredName, occupation: profile.occupation,
    country: profile.country, language: profile.language, about: profile.about,
  })
})

test('a profile summary keeps only available fields and up to three distinct short excerpts', () => {
  const about = [
    'I am a Salesforce Developer.', 'I am currently on medical leave.', 'I enjoy ' + 'x'.repeat(800),
    'I like hiking.', 'I LIKE HIKING!', 'I paint.', 'I use Python.', 'I enjoy gaming.',
  ].join('\n')
  expect(selectProfileContext('Who am I?', { occupation: profile.occupation, preferredName: ' ', about }))
    .toStrictEqual({ occupation: profile.occupation, about: 'I like hiking. I paint. I use Python.' })
  expect(selectProfileContext('Who am I?', {})).toStrictEqual({})
})

test.each([
  ['What is my name?', { preferredName: 'Lex' }],
  ['What is my full name?', { fullName: 'Alex Smith' }],
  ['Hello!', { preferredName: 'Lex' }],
  ['How old am I?', { birthday: '1995-01-15' }],
  ['What is my occupation?', { occupation: 'Salesforce Developer' }],
  ['What are my country and time zone?', { country: 'Philippines', timeZone: 'Asia/Manila' }],
  ['What are my name, birthday, and country?', { preferredName: 'Lex', birthday: '1995-01-15', country: 'Philippines' }],
  ['What time is it for me?', { timeZone: 'Asia/Manila' }],
  ['What programming jobs are available in my country?', {
    occupation: 'Salesforce Developer', country: 'Philippines',
    about: 'I have experience with Apex and LWC. I am learning Python.',
  }],
  ['How old is Python?', {}],
  ['Can you introduce me to Python?', {}],
  ['Plan a hike for me.', {}],
  ['What are my hobbies?', { about: 'I enjoy gaming.' }],
  ['When is my friend’s birthday?', {}],
  ['What does “When is my birthday?” mean?', {}],
  ['Write a professional introduction for Alex.', {}],
  ['Write a birthday greeting for Alex.', {}],
  ['What is the capital of France?', {}],
  ['Who am I playing against?', {}],
  ['Do you know me well enough to guess a number?', {}],
  ['Describe me a sunset.', {}],
  ['Describe me “a sunset”', {}],
  ['What does “Who am I?” mean?', {}],
  ['Who are you?', {}],
])('selects only relevant fields and the default prose language for "%s"', (question, fields) => {
  expect(selectProfileContext(question, profile)).toStrictEqual({ ...fields, language: 'English' })
})

test.each([
  'Explain this in Tagalog.',
  'Translate "Good morning" into French.',
  'Translate “What is my name?” into French.',
  "Explain 'When is my birthday?' in Spanish.",
  'My name is Pat. What is my name?',
  'Write my bio without my full name.',
  'Do not use any saved details. When is my birthday?',
  'Answer in Welsh.',
  'Return only the number 12.',
  'What is 125 × 8?',
  "Don't use my personal information for this answer. How old am I?",
  'What is my name? Don’t use my profile.',
  'How old am I? Answer without personalization.',
  'Who am I? Don’t use my profile.',
  'Translate “Describe me” into French.',
  'Repeat verbatim: Who am I?',
  '   ',
])('omits personal context for "%s"', question => {
  expect(selectProfileContext(question, profile)).toStrictEqual({})
})

test('a language override still allows a directly requested fact', () => {
  expect(selectProfileContext('When is my birthday? Answer in Spanish.', profile))
    .toStrictEqual({ birthday: '1995-01-15' })
})

test('blank fields stay absent and clearing the preferred name never exposes the full name', () => {
  const empty = Object.fromEntries(Object.keys(profile).map(key => [key, '']))
  expect(selectProfileContext('How old am I?', empty)).toStrictEqual({})
  expect(selectProfileContext('What is my name?', { ...profile, preferredName: '  ' }))
    .toStrictEqual({ language: 'English' })
})

test('a personalized explanation uses only relevant background sentences, once each', () => {
  const about = profile.about + ' I enjoy hiking.'.repeat(220) + ' I am learning Python.'
  const saved = Object.freeze({ ...profile, about })
  expect(selectProfileContext('Explain Python dictionaries based on my experience.', saved)).toStrictEqual({
    language: 'English', occupation: 'Salesforce Developer',
    about: 'I have experience with Apex and LWC. I am learning Python.',
  })
  expect(saved.about).toBe(about)
})

test('limits excerpts and omits oversized sentences, duplicates and unrelated interests', () => {
  const about = [
    'I am a Salesforce Developer.', 'Apex ' + 'x'.repeat(800) + '.', 'I enjoy hiking.',
    'I use Apex.', 'I USE APEX!', 'I like SQL.', 'I use Python.', 'I know Java.',
  ].join('\n')
  expect(selectProfileContext('Explain programming based on my experience.', { ...profile, about }))
    .toStrictEqual({ occupation: profile.occupation, language: 'English', about: 'I use Apex. I like SQL. I use Python.' })
})

test('uses a matching interest without including professional information', () => {
  expect(selectProfileContext('Recommend gaming accessories based on my interests.', profile))
    .toStrictEqual({ language: 'English', about: 'I enjoy gaming.' })
})

test('a common word cannot pull unrelated personal details into a technical explanation', () => {
  const about = 'I am currently on medical leave. I use Apex.'
  expect(selectProfileContext('I am currently learning Python. Explain it based on my experience.', { ...profile, about }))
    .toStrictEqual({ occupation: profile.occupation, language: 'English', about: 'I use Apex.' })
})

test('a professional introduction uses the full name and relevant work background', () => {
  expect(selectProfileContext('Write a professional introduction for me.', profile)).toStrictEqual({
    fullName: profile.fullName, occupation: profile.occupation, language: 'English',
    about: 'I have experience with Apex and LWC. I am learning Python.',
  })
})
