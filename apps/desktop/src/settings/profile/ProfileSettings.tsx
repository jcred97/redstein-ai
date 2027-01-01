import './ProfileSettings.css'

const timeZones = Intl.supportedValuesOf('timeZone')

export function ProfileSettings() {
  return (
    <section className="provider-card profile-settings" aria-labelledby="personal-information">
      <header>
        <h2 id="personal-information">Personal information</h2>
        <p>All fields are optional. Changes are temporary and clear when you leave Profile.</p>
      </header>
      <div className="profile-fields">
        <label>Full name<input autoComplete="off" /></label>
        <label>What should Redstein call you?<input autoComplete="off" /></label>
        <label>Birthday<input type="date" /></label>
        <label>Occupation<input autoComplete="off" /></label>
        <label>Country or region<input autoComplete="off" /></label>
        <label>Time zone
          <select defaultValue="">
            <option value="">Automatic</option>
            {timeZones.map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label>Preferred language<input autoComplete="off" /></label>
        <label className="profile-about">About you<textarea rows={4} /></label>
      </div>
    </section>
  )
}
