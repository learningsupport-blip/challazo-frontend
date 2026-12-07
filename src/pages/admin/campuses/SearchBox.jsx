import Icon from '../../../components/ui/Icon'
import Input from '../../../components/ui/Input'

/**
 * Search field with the icon inside, as on the other admin lists.
 *
 * With `filter` ({ label, value, onChange, options: [{ value, label }] }) it
 * becomes one bar: a dropdown on the left and the search on the right, inside
 * a single border, so filtering and searching read as one control.
 */
export default function SearchBox({ label, value, onChange, filter }) {
  const icon = (
    <Icon
      name="search"
      size={17}
      className="pointer-events-none absolute top-1/2 left-3.5 z-1 -translate-y-1/2 text-muted"
    />
  )

  if (!filter) {
    return (
      <div className="relative min-w-0 flex-1 sm:max-w-md">
        {icon}
        <Input
          type="search"
          aria-label={label}
          placeholder={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="pl-10"
        />
      </div>
    )
  }

  return (
    <div
      role="search"
      className="flex min-w-0 flex-1 items-stretch overflow-hidden rounded-drop border border-hairline bg-surface focus-within:border-volt-edge sm:max-w-xl"
    >
      <select
        aria-label={filter.label}
        value={filter.value}
        onChange={(event) => filter.onChange(event.target.value)}
        className="select w-[42%] max-w-56 shrink-0 truncate rounded-none border-0 border-r border-hairline bg-transparent shadow-none focus:shadow-none"
      >
        {filter.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <div className="relative min-w-0 flex-1">
        {icon}
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="input h-full rounded-none border-0 bg-transparent pl-10 shadow-none focus:shadow-none"
        />
      </div>
    </div>
  )
}
