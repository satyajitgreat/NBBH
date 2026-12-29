import React, { useEffect, useRef } from "react";

const groups = [
  [
    "Sales",
    [
      "Checkout",
      "Orders",
      "Hand over",
      "Paid pickups",
      "Return",
      "Close shift",
    ],
  ],
  [
    "Accounts",
    [
      "Finance",
      "Cash custody",
      "Supplier ledger",
      "Bank reconciliation",
      "Trade",
      "Economics",
      "Quotation simulator",
      "Approvals",
      "Pickup review",
    ],
  ],
  [
    "Warehouse",
    [
      "Live workflow",
      "Eastern Carrier replay",
      "Carton sorting",
      "Stock control",
      "Restock",
      "Receive",
      "Seal",
      "Packing bench",
      "Packing & dispatch",
    ],
  ],
  [
    "Schools",
    [
      "School setup",
      "Family bookshop",
      "Family pickup replay",
      "Study Room sources",
      "Booklists",
      "School receiving",
      "Mobile handover",
      "Delivery exceptions",
      "Return inspection",
    ],
  ],
  [
    "Management",
    ["Administration", "Staff access", "Search names", "Imports", "Import old records", "Audit"],
  ],
] as const;

export function StaffNavigation({
  tabs,
  view,
  select,
}: {
  tabs: string[];
  view: string;
  select: (name: string) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const active = nav.current?.querySelector<HTMLButtonElement>(
      "button[aria-pressed=true]",
    );
    if (!active || !nav.current) return;
    const box = nav.current.getBoundingClientRect(),
      button = active.getBoundingClientRect();
    if (button.left < box.left || button.right > box.right)
      nav.current.scrollLeft += button.left - box.left - 12;
    if (button.top < box.top || button.bottom > box.bottom)
      nav.current.scrollTop += button.top - box.top - 8;
  }, [view]);
  return (
    <nav className="deskNav" aria-label="Staff tools" ref={nav}>
      {groups.map(([title, names]) => {
        const available = names.filter((name) => tabs.includes(name));
        if (!available.length) return null;
        return (
          <div key={title}>
            <span>{title}</span>
            {available.map((name) => (
              <button
                key={name}
                aria-pressed={view === name}
                onClick={() => select(name)}
              >
                {name}
              </button>
            ))}
          </div>
        );
      })}
    </nav>
  );
}
