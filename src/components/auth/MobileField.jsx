import { MOBILE_COUNTRY_CODES } from '../../utils/constants'

/**
 * Dialling code + national number, locked once the number is verified. Paired
 * with an OtpRow, which supplies the Verify button beside it. With
 * `countryFixed` the dialling code is shown as text and cannot be changed.
 */
export default function MobileField({
  countryCode,
  mobileNational,
  onChange,
  error,
  locked,
  countryFixed = false,
  label = 'Mobile number',
  id,
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        <span className="req">*</span>
      </label>
      <div className="flex gap-2">
        {countryFixed ? (
          <span
            className="input flex w-[4.5rem] shrink-0 items-center justify-center"
            aria-label="Country code"
          >
            {countryCode}
          </span>
        ) : (
          <select
            className="input w-[7.5rem] shrink-0"
            value={countryCode}
            disabled={locked}
            onChange={onChange('country_code')}
            aria-label="Country code"
          >
            {MOBILE_COUNTRY_CODES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        )}
        <input
          id={id}
          className={`input ${error ? 'input--error' : ''}`}
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="9876543210"
          value={mobileNational}
          disabled={locked}
          readOnly={locked}
          onChange={onChange('mobile_national')}
        />
      </div>
      {error && <span className="field__error">{error}</span>}
    </div>
  )
}
