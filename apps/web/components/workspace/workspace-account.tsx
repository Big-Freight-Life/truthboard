'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { WorkspaceArea } from '../../lib/workspace/system-copy';

export type WorkspaceAccount = { as: string | null; workspaces: WorkspaceArea[] } | null;
type Value = { area: WorkspaceArea; account: WorkspaceAccount };

const Context = createContext<Value | null>(null);

/** The account the server-side gate described, for the top bar's switcher and account menu. Display only. */
export function WorkspaceAccountProvider({ area, account, children }: Value & { children: ReactNode }) {
  return <Context.Provider value={{ area, account }}>{children}</Context.Provider>;
}

export function useWorkspaceAccount(): Value | null {
  return useContext(Context);
}
