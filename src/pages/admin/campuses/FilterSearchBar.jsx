import { useId, useState } from 'react'
import Icon from '../../../components/ui/Icon'
import { matchesSearch } from './matchesSearch'

const MAX_SUGGESTIONS = 6

/**
 * One search bar that also filters.
 *
 * Typing searches as usual (`query` / `onQueryChange`). While text is typed,
 * the `filterOptions` it matches (universities) drop down under the bar; picking
 * one puts it inside the bar as a chip (`filterValue` / `onFilterChange`) and
 * clears the text, which then searches within that pick. The chip's × (or
 * Backspace in an empty bar) removes it.
 *
 * A combobox: arrow keys move through the picks, Enter takes one, Escape
 * closes the list.
 */
export default function FilterSearchBar({
  label,
  query,
  onQueryChange,
  filterLabel,
  filterOptions,
  filterValue,
  onFilterChange,
}) {
  const id = useId()
  const listId = `${id}-list`
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const picked = filterOptions.find((option) => option.value === filterValue) || null
  const suggestions = query.trim()
    ? filterOptions
        .filter((option) => option.value !== filterValue && matchesSearch(query, option.label))
        .slice(0, MAX_SUGGESTIONS)
    : []
  const showList = open && suggestions.length > 0
  const activeIndex = Math.min(active, suggestions.length - 1)

  const pick = (option) => {
    onFilterChange(option.value)
    onQueryChange('')
    setOpen(false)
    setActive(0)
  }

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault()
      setOpen(true)
      setActive((activeIndex + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault()
      setOpen(true)
      setActive((activeIndex - 1 + suggestions.length) % suggestions.length)
    } else if (event.key === 'Enter' && showList) {
      event.preventDefault()
      pick(suggestions[activeIndex])
    } else if (event.key === 'Escape') {
      setOpen(false)
    } else if (event.key === 'Backspace' && !query && picked) {
      onFilterChange('')
    }
  }

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-xl">
      <div className="flex min-h-11 items-center gap-2 rounded-drop border border-hairline bg-surface px-3.5 transition-[border-color,box-shadow] focus-within:border-volt-edge focus-within:ring-3 focus-within:ring-volt/25">
        <Icon name="search" size={17} className="shrink-0 text-muted" />
        {picked && (
          <span className="inline-flex max-w-[60%] shrink-0 items-center gap-1 rounded-full border border-volt-edge bg-volt-tint py-1 pr-1 pl-2.5 text-[13px] font-semibold text-ink">
            <span className="truncate" title={picked.label}>
              {picked.label}
            </span>
            <button
              type="button"
              className="grid size-5 shrink-0 place-items-center rounded-full text-muted hover:text-ink"
              aria-label={`Remove ${filterLabel.toLowerCase()} ${picked.label}`}
              onClick={() => onFilterChange('')}
            >
              <Icon name="x" size={13} />
            </button>
          </span>
        )}
        <input
          type="text"
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList ? `${id}-opt-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={picked ? label : `${label} or pick a university`}
          value={query}
          onChange={(event) => {
            onQueryChange(event.target.value)
            setOpen(true)
            setActive(0)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-[15px] text-ink outline-none placeholder:text-muted"
        />
      </div>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={filterLabel}
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-64 overflow-auto rounded-drop border border-hairline bg-surface py-1 shadow-lg"
        >
          {suggestions.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-opt-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`flex cursor-pointer items-center gap-2 px-3.5 py-2 text-sm text-ink ${
                index === activeIndex ? 'bg-raised' : ''
              }`}
              // mousedown, not click: the input must keep focus.
              onMouseDown={(event) => {
                event.preventDefault()
                pick(option)
              }}
              onMouseEnter={() => setActive(index)}
            >
              <Icon name="university" size={15} className="shrink-0 text-muted" />
              <span className="min-w-0 truncate">{option.label}</span>
              <span className="ml-auto shrink-0 text-xs text-muted">{filterLabel}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
