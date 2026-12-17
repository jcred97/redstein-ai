import { useState } from 'react'
import { paymentMethods, type sampleGroups } from './sampleData'

export const bankMethods: string[] = paymentMethods.filter(method => method !== 'Cash' && method !== 'Pay Later')

const bankNames = [
  'BDO', 'BPI', 'Chinabank', 'CIMB Bank Philippines', 'EastWest Bank', 'GCash', 'GoTyme Bank',
  'LandBank', 'MariBank Philippines', 'Maya Bank', 'Metrobank', 'Overseas Filipino Bank', 'PNB',
  'RCBC', 'Security Bank', 'Tonik Digital Bank', 'UnionBank', 'UnionDigital Bank', 'UNObank',
]
const payLaterNames = ['Atome', 'BillEase', 'GCash', 'Home Credit', 'Lazada', 'SPayLater']
const storageKey = 'finance.sampleProviders.v1'

type Assignment = { groupId: string; name: string }
type BankAssignment = Assignment & { methods: string[] }
type Settings = { banks: BankAssignment[]; payLater: Assignment[] }

const defaults: Settings = {
  banks: [
    { groupId: 'personal', name: 'BPI', methods: ['Debit card'] },
    { groupId: 'household', name: 'BDO', methods: ['Bank payment'] },
  ],
  payLater: [
    { groupId: 'personal', name: 'SPayLater' },
    { groupId: 'household', name: 'SPayLater' },
  ],
}

function validBank(row: BankAssignment, groups: typeof sampleGroups) {
  return groups.some(group => group.id === row.groupId) && bankNames.includes(row.name) &&
    Array.isArray(row.methods) && new Set(row.methods).size === row.methods.length &&
    row.methods.every(method => bankMethods.includes(method))
}

function validPayLater(row: Assignment, groups: typeof sampleGroups) {
  return groups.some(group => group.id === row.groupId) && payLaterNames.includes(row.name)
}

function loadSettings(groups: typeof sampleGroups): Settings {
  try {
    const saved: Settings | null = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (Array.isArray(saved?.banks) && saved.banks.every(row => validBank(row, groups)) &&
      Array.isArray(saved.payLater) && saved.payLater.every(row => validPayLater(row, groups))) return saved
  } catch {
    return defaults
  }
  return defaults
}

export function useSampleProviders(groups: typeof sampleGroups) {
  const [settings, setSettings] = useState(() => loadSettings(groups))

  function prepare(next: Settings) {
    return { key: storageKey, value: JSON.stringify(next), apply: () => setSettings(next) }
  }

  function prepareCopy(groupId: string, newId: string) {
    const banks = settings.banks.filter(row => row.groupId === groupId)
      .map(row => ({ ...row, groupId: newId, methods: [...row.methods] }))
    const payLater = settings.payLater.filter(row => row.groupId === groupId)
      .map(row => ({ ...row, groupId: newId }))
    return prepare({ banks: [...settings.banks, ...banks], payLater: [...settings.payLater, ...payLater] })
  }

  function prepareDelete(groupId: string) {
    return prepare({
      banks: settings.banks.filter(row => row.groupId !== groupId),
      payLater: settings.payLater.filter(row => row.groupId !== groupId),
    })
  }

  function save(next: Settings) {
    const change = prepare(next)
    sessionStorage.setItem(change.key, change.value)
    change.apply()
  }

  function banksFor(groupId: string) {
    return bankNames.map(name => ({
      name,
      methods: settings.banks.find(row => row.groupId === groupId && row.name === name)?.methods ?? [],
    }))
  }

  function payLaterFor(groupId: string) {
    return payLaterNames.map(name => ({
      name,
      enabled: settings.payLater.some(row => row.groupId === groupId && row.name === name),
    }))
  }

  function saveBank(groupId: string, name: string, methods: string[]) {
    const assignment = { groupId, name, methods }
    if (!validBank(assignment, groups)) throw new TypeError('The bank settings are invalid.')
    const banks = settings.banks.filter(row => row.groupId !== groupId || row.name !== name)
    if (methods.length === 0 && banks.length === settings.banks.length) return
    save({ ...settings, banks: [...banks, assignment] })
  }

  function savePayLater(groupId: string, name: string, enabled: boolean) {
    const assignment = { groupId, name }
    if (!validPayLater(assignment, groups)) throw new TypeError('This Pay Later provider is unavailable.')
    const payLater = settings.payLater.filter(row => row.groupId !== groupId || row.name !== name)
    if (enabled) payLater.push(assignment)
    save({ ...settings, payLater })
  }

  function assignedBankNames(groupId: string) {
    return settings.banks.filter(row => row.groupId === groupId).map(row => row.name).sort()
  }

  function providersFor(groupId: string, method: string) {
    if (method === 'Pay Later') return payLaterFor(groupId).filter(row => row.enabled).map(row => row.name)
    return banksFor(groupId).filter(row => row.methods.includes(method)).map(row => row.name)
  }

  return { banksFor, payLaterFor, saveBank, savePayLater, assignedBankNames, providersFor, prepareCopy, prepareDelete }
}
