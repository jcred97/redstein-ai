import { useEffect, useMemo, useState } from 'react'
import { maxColumns, maxRows, PreviewLimit, readOffice } from './officeFile'
import './OfficePreview.css'

type Preview = Awaited<ReturnType<typeof readOffice>>
type Props = { file: File; format: 'docx' | 'xlsx' }

function failure(error: unknown) {
  return error instanceof PreviewLimit ? error.message : 'Could not preview this file. Choose a valid, unlocked Office file.'
}

function Spreadsheet({ sheets }: { sheets: Exclude<Preview, string> }) {
  const [index, setIndex] = useState(0)
  const sheet = useMemo(() => {
    try {
      return sheets[index].read()
    } catch (error) {
      return failure(error)
    }
  }, [sheets, index])
  return <>
    <label>Sheet <select value={index} onChange={event => setIndex(Number(event.target.value))}>
      {sheets.map(({ name }, i) => <option key={i} value={i}>{name}</option>)}
    </select></label>
    <p>Saved values only. Dates may appear as numbers. Formulas are not recalculated.</p>
    {typeof sheet === 'string' ? <p role="alert">{sheet}</p> : <>
      {sheet.truncated && <p>Showing only the first {maxRows} rows and {maxColumns} columns.</p>}
      {!sheet.columns ? <p>No cells in this preview.</p> : (
        <div key={index} className="file-office-grid" tabIndex={0}>
          <table aria-label={sheets[index].name ?? 'Worksheet'}>
            <thead><tr><th />{Array.from({ length: sheet.columns }, (_, c) =>
              <th scope="col" key={c}>{c >= 26 ? 'A' : ''}{String.fromCharCode(65 + c % 26)}</th>)}</tr></thead>
            <tbody>{Array.from(sheet.rows, (row, r) => (
              <tr key={r}>
                <th scope="row">{r + 1}</th>
                {Array.from({ length: sheet.columns }, (_, c) => <td key={c}>{row?.[c]}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>}
  </>
}

export function OfficePreview({ file, format }: Props) {
  const [result, setResult] = useState<{ file: File; data?: Preview; error?: string }>()
  useEffect(() => {
    let active = true
    readOffice(file, format).then(
      data => { if (active) setResult({ file, data }) },
      error => { if (active) setResult({ file, error: failure(error) }) },
    )
    return () => { active = false }
  }, [file, format])

  if (result?.file !== file) return <p role="status">Loading preview…</p>
  if (result.data === undefined) return <p role="alert">{result.error}</p>
  return (
    <div className="file-office">
      {typeof result.data === 'string' ? <>
        <p>Text preview only. Layout and images are omitted.</p>
        <article>{result.data || 'No text to display.'}</article>
      </> : <Spreadsheet sheets={result.data} />}
    </div>
  )
}
