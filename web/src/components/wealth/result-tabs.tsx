"use client";

import { SectionTabs, type SectionTab } from "@/components/ui/section-tabs";
import { CompareTab } from "./tab-compare";
import { DataTab } from "./tab-data";
import { LedgerTab } from "./tab-ledger";
import { MoneyTab } from "./tab-money";
import { SignalsTab } from "./tab-signals";
import { StocksTab } from "./tab-stocks";

// Fixed for the life of the page: SectionTabs re-reads the #hash (and scrolls) whenever this list changes.
const TABS: SectionTab[] = [
  { id: "stocks", label: "Stocks", content: <StocksTab /> },
  { id: "ledger", label: "Ledger", content: <LedgerTab /> },
  { id: "signals", label: "Signals", content: <SignalsTab /> },
  { id: "money", label: "Money in", content: <MoneyTab /> },
  { id: "compare", label: "Compare", content: <CompareTab /> },
  { id: "data", label: "Data notes", content: <DataTab /> },
];

export function ResultTabs() {
  return <SectionTabs label="Results" tabs={TABS} />;
}
