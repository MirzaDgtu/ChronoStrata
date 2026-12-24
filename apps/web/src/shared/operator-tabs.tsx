import "./operator-tabs.css";
type Tab = { id: string; label: string; count?: number | string };
export function OperatorTabs({
  tabs,
  label,
  selected,
  select,
}: {
  tabs: Tab[];
  label: string;
  selected: Tab;
  select: (id: string) => void;
}) {
  return (
    <div role="tablist" aria-label={label}>
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          role="tab"
          id={"tab-" + tab.id}
          aria-controls={"panel-" + tab.id}
          aria-selected={tab === selected}
          tabIndex={tab === selected ? 0 : -1}
          onClick={() => select(tab.id)}
          onKeyDown={(e) => {
            const next = (
              {
                Home: 0,
                End: tabs.length - 1,
                ArrowLeft: (i + tabs.length - 1) % tabs.length,
                ArrowRight: (i + 1) % tabs.length,
              } as Record<string, number>
            )[e.key];
            if (next === undefined) return;
            e.preventDefault();
            select(tabs[next].id);
            document.getElementById("tab-" + tabs[next].id)?.focus();
          }}
        >
          {tab.label}
          {tab.count !== undefined && <span>{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
