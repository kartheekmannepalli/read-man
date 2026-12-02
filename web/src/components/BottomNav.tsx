import { ListIcon, SlidersIcon, SunIcon } from './Icons';

export type Tab = 'today' | 'list' | 'prefs';

const TABS: { id: Tab; label: string; Icon: () => React.JSX.Element }[] = [
  { id: 'today', label: 'Today', Icon: SunIcon },
  { id: 'list', label: 'Reading list', Icon: ListIcon },
  { id: 'prefs', label: 'Preferences', Icon: SlidersIcon },
];

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      <p className="nav-brand" aria-hidden="true">
        MR
      </p>
      <ul>
        {TABS.map(({ id, label, Icon }) => (
          <li key={id}>
            <button aria-current={tab === id ? 'page' : undefined} onClick={() => onChange(id)}>
              <Icon />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
