import { useLocalProfile } from './useLocalProfile'
import './ProfileSettings.css'

const timeZones = Intl.supportedValuesOf('timeZone')
const timeZoneOptions = timeZones.map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)

export function ProfileSettings({ onNameChange }: { onNameChange?: (name: string) => void }) {
  const { draft, edit, save, retry, saving, error, saved } = useLocalProfile(onNameChange)

  return (
    <section className="provider-card profile-settings" aria-labelledby="personal-information">
      <header>
        <h2 id="personal-information">Personal information</h2>
        <p>All fields are optional. Redstein saves your profile on this device.</p>
      </header>
      {!draft && !error && <p role="status">Loading profile…</p>}
      {draft && (
        <form autoComplete="off" onSubmit={event => { event.preventDefault(); void save() }}>
          <fieldset className="profile-fields" disabled={saving}>
            <label>Full name<input maxLength={200} value={draft.fullName}
              onChange={event => edit('fullName', event.target.value)} /></label>
            <label>What should Redstein call you?<input maxLength={200} value={draft.preferredName}
              onChange={event => edit('preferredName', event.target.value)} /></label>
            <label>Birthday<input type="date" max="9999-12-31" value={draft.birthday}
              onChange={event => edit('birthday', event.target.value)} /></label>
            <label>Occupation<input maxLength={200} value={draft.occupation}
              onChange={event => edit('occupation', event.target.value)} /></label>
            <label>Country or region<input maxLength={200} value={draft.country}
              onChange={event => edit('country', event.target.value)} /></label>
            <label>Time zone
              <select value={draft.timeZone} onChange={event => edit('timeZone', event.target.value)}>
                <option value="">Automatic</option>
                {draft.timeZone && !timeZones.includes(draft.timeZone) && <option>{draft.timeZone}</option>}
                {timeZoneOptions}
              </select>
            </label>
            <label>Preferred language<input maxLength={200} value={draft.language}
              onChange={event => edit('language', event.target.value)} /></label>
            <label className="profile-about">About you<textarea rows={4} maxLength={4000} value={draft.about}
              onChange={event => edit('about', event.target.value)} /></label>
            <div className="provider-actions">
              <button type="submit" className="provider-save" aria-describedby="profile-use">{saving ? 'Saving…' : 'Save'}</button>
              {saved && <p role="status">Profile saved.</p>}
              <p id="profile-use">
                Ask Redstein automatically uses relevant saved details in Local and Uncensored chats.
                To remove a detail from your profile, clear the field and save again.
              </p>
            </div>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!draft && error && <div className="provider-actions"><button type="button" onClick={retry}>Retry</button></div>}
    </section>
  )
}
