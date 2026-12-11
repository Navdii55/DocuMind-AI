import React, { useState, useRef, useEffect } from 'react';
import {
  Bell,
  ChevronDown,
  Command,
  Loader2,
  Menu,
  Moon,
  PanelRight,
  Pencil,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import type { NotificationItem, Workspace } from '../types/documind';

interface TopBarProps {
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  onSelectWorkspace: (id: string) => void;
  onRenameWorkspace: (id: string, newName: string) => void;
  onDeleteWorkspace: (id: string) => void;
  globalSearchQuery: string;
  onGlobalSearchSubmit: (q: string) => void;
  onOpenCommandPalette: () => void;
  notifications: NotificationItem[];
  onMarkNotificationsRead: () => void;
  processingCount: number;
  readyDocCount: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenMobileMenu: () => void;
  geminiConfigured: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  globalSearchQuery,
  onGlobalSearchSubmit,
  onOpenCommandPalette,
  notifications,
  onMarkNotificationsRead,
  processingCount,
  readyDocCount,
  theme,
  onToggleTheme,
  inspectorOpen,
  onToggleInspector,
  onOpenMobileMenu,
  geminiConfigured,
}) => {
  const [searchDraft, setSearchDraft] = useState(globalSearchQuery);
  const [wsOpen, setWsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [renamingWsId, setRenamingWsId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchDraft(globalSearchQuery);
  }, [globalSearchQuery]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setWsOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const toolButton = 'grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white';
  const popover = 'index-enter z-50 rounded-lg border border-slate-200 bg-white shadow-lg dark:border-white/15 dark:bg-[#111a2b]';
  const utilityPopover = `${popover} fixed inset-x-4 top-14 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80`;

  return (
    <header
      ref={dropdownRef}
      className="index-toolbar z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:gap-4 sm:px-4 lg:px-6 dark:border-white/10 dark:bg-[#0b111e]"
    >
      {/* Left: Mobile trigger + Workspace switcher */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className={toolButton + ' lg:hidden'}
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="relative min-w-0 max-w-60">
          <button
            type="button"
            onClick={() => {
              setWsOpen((v) => !v);
              setNotifOpen(false);
              setProfileOpen(false);
            }}
            aria-expanded={wsOpen}
            className="flex min-h-8 max-w-full cursor-pointer items-center gap-1 rounded-md px-2 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/10"
          >
            <span className="truncate">{activeWorkspace.name}</span>
            <ChevronDown className={`size-4 shrink-0 text-slate-500 transition-transform dark:text-slate-400 ${wsOpen ? 'rotate-180' : ''}`} />
          </button>

          {wsOpen && (
            <div className={popover + ' fixed inset-x-4 top-14 py-1 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-72'}>
              <div className="px-3 py-1.5 text-[11px] font-medium text-zinc-400">
                Workspaces
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-200 dark:divide-white/10">
                {workspaces.map((ws) => (
                  <div
                    key={ws.id}
                    className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      ws.id === activeWorkspace.id
                        ? 'bg-sky-50 text-sky-900 dark:bg-sky-400/15 dark:text-sky-100'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-white/45 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    {renamingWsId === ws.id ? (
                      <form
                        className="flex-1 flex items-center gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (renameText.trim()) {
                            onRenameWorkspace(ws.id, renameText.trim());
                          }
                          setRenamingWsId(null);
                        }}
                      >
                        <input
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          autoFocus
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-white/15 dark:bg-[#0b111e] dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          className="min-h-8 cursor-pointer rounded-md bg-[#132038] px-2 text-xs font-medium text-white hover:bg-slate-700 dark:bg-sky-400 dark:text-slate-950 dark:hover:bg-sky-300"
                        >
                          Save
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectWorkspace(ws.id);
                            setWsOpen(false);
                          }}
                          className="min-h-8 flex-1 cursor-pointer truncate rounded-sm text-left font-medium"
                        >
                          {ws.name}
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingWsId(ws.id);
                              setRenameText(ws.name);
                            }}
                            className={toolButton}
                            aria-label="Rename workspace"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          {workspaces.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteWorkspace(ws.id)}
                              className={toolButton + ' hover:text-rose-700 dark:hover:text-rose-300'}
                              aria-label="Delete workspace"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center: Search + Command Shortcut */}
      <div className="hidden md:flex flex-1 max-w-md items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onGlobalSearchSubmit(searchDraft.trim());
          }}
          className="flex-1 relative"
        >
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search workspace..."
            aria-label="Search workspace"
            className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-3 text-sm text-slate-900 placeholder:text-slate-500 dark:border-white/10 dark:bg-[#111a2b] dark:text-slate-100 dark:placeholder:text-slate-400"
          />
        </form>
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 font-mono text-xs text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10"
          title="Command Palette (Ctrl+K / Cmd+K)"
        >
          <Command className="w-3 h-3" />
          <span>K</span>
        </button>
      </div>

      {/* Right: Workspace utilities */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap mr-1">
          {processingCount > 0 ? (
            <>
              <Loader2 className="w-3 h-3 text-zinc-700 dark:text-zinc-300 animate-spin" />
              <span className="text-zinc-800 dark:text-zinc-200">
                Indexing {processingCount}
              </span>
            </>
          ) : (
            <span>{readyDocCount} indexed</span>
          )}
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              const next = !notifOpen;
              setNotifOpen(next);
              setWsOpen(false);
              setProfileOpen(false);
              if (next) onMarkNotificationsRead();
            }}
            className={toolButton + ' relative'}
            aria-expanded={notifOpen}
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100" />
            )}
          </button>

          {notifOpen && (
            <div className={utilityPopover + ' py-2'}>
              <div className="px-3.5 py-1.5 flex items-center justify-between border-b border-slate-200 dark:border-white/10">
                <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  Notifications
                </span>
                <span className="text-[11px] text-zinc-400 tabular-nums">{notifications.length}</span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-white/10">
                {notifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-zinc-400">
                    No events recorded yet.
                  </div>
                ) : (
                  notifications.slice(0, 12).map((n) => (
                    <div key={n.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-medium ${
                            n.kind === 'error'
                              ? 'text-rose-500'
                              : n.kind === 'warning'
                                ? 'text-amber-500'
                                : n.kind === 'success'
                                  ? 'text-emerald-500'
                                  : 'text-zinc-800 dark:text-zinc-200'
                          }`}
                        >
                          {n.title}
                        </span>
                        <span className="text-[11px] text-zinc-400 tabular-nums">
                          {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="mt-0.5 text-zinc-500 dark:text-zinc-400 leading-snug">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Theme Switch */}
        <button
          type="button"
          onClick={onToggleTheme}
          className={toolButton}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* Inspector Toggle */}
        <button
          type="button"
          onClick={onToggleInspector}
          aria-pressed={inspectorOpen}
          className={`flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium ${inspectorOpen ? 'bg-sky-100 text-sky-900 dark:bg-sky-400/20 dark:text-sky-200' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10'}`}
          aria-label="Toggle document inspector panel"
          title="Toggle inspector"
        >
          <PanelRight className="w-4 h-4" />
          <span className="hidden xl:inline">Inspector</span>
        </button>

        {/* Profile & Security Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setProfileOpen((v) => !v);
              setWsOpen(false);
              setNotifOpen(false);
            }}
            className={toolButton}
            aria-expanded={profileOpen}
            aria-label="Account and data privacy menu"
          >
            <img
              src="/src/assets/images/avatar_executive_user_1796892886910.jpg"
              alt="Research Analyst"
              referrerPolicy="no-referrer"
              className="size-6 rounded-md object-cover"
            />
          </button>

          {profileOpen && (
            <div className={utilityPopover + ' space-y-3 p-4 text-xs'}>
              <div className="flex items-center gap-3 pb-3 border-b border-slate-200 dark:border-white/10">
                <img
                  src="/src/assets/images/avatar_executive_user_1796892886910.jpg"
                  alt="Workspace Analyst"
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover"
                />
                <div>
                  <div className="font-medium text-zinc-900 dark:text-zinc-100">Workspace Analyst</div>
                  <div className="text-zinc-500 dark:text-zinc-400">Local IndexedDB Persistence</div>
                </div>
              </div>
              <div className="space-y-1.5 text-zinc-600 dark:text-zinc-400">
                <div className="flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Privacy &amp; Storage</span>
                </div>
                <p className="leading-relaxed">
                  Documents and vector chunks remain in your browser IndexedDB. Only relevant query excerpts are sent
                  through this server to the Gemini API ({geminiConfigured ? 'Server key active' : 'API key missing'}).
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
