import Icon from '../../../components/ui/Icon'
import Input from '../../../components/ui/Input'

/** Search field with the icon inside, as on the other admin lists. */
export default function SearchBox({ label, value, onChange }) {
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-md">
      <Icon
        name="search"
        size={17}
        className="pointer-events-none absolute top-1/2 left-3.5 z-1 -translate-y-1/2 text-muted"
      />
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
